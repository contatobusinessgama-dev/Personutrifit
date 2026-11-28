import {
  FilesetResolver,
  ImageSegmenter,
  NormalizedLandmark,
  PoseLandmarker,
} from "@mediapipe/tasks-vision";
import {
  DEFAULT_EDGE_DETECTION_CONFIG,
  detectHorizontalBodyWithEdges,
  EdgeDetectionConfig,
} from "./bodyEdgeDetection";
import {
  AiBodyMeasurementsEstimate,
  CircumferenceKey,
  CircumferenceTraceLine,
  PhotoAngle,
} from "./weeklyPhotoStorage";

export interface PoseLandmarkPoint {
  x: number; // 0..1000
  y: number; // 0..1000
  visibility: number;
}

export interface HybridBodyAnalysisResult {
  engine: "mediapipe" | "sobel-fallback";
  traces: CircumferenceTraceLine[];
  /** Closed SVG path (in 0..vbW x 0..vbH coordinates) hugging the REAL segmented body silhouette including arms & legs */
  silhouettePath: string;
  /** Real anatomical posture guides derived from MediaPipe Pose Landmarks */
  postureLine: { x: number; y1: number; y2: number };
  shoulderBar: { x1: number; y1: number; x2: number; y2: number };
  hipBar: { x1: number; y1: number; x2: number; y2: number };
  postureNodes: Array<{ x: number; y: number; label: string }>;
  sideFacing?: "left" | "right";
  /** Normalized body height (0..1000) from crown to ankles for real-time height-calibrated cm calculations */
  bodyHeightNorm: number;
  edgeConfidencePct: number;
  snappedCount: number;
  edgePreviewDataUrl?: string;
  landmarks?: PoseLandmarkPoint[];
}

interface RawMediaPipeScan {
  landmarks: NormalizedLandmark[];
  maskWidth: number;
  maskHeight: number;
  confidenceMask: Float32Array;
}

const MASK_W = 192;
const MASK_H = 256;

const POSE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
const SEGMENTER_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite";

let visionEnginePromise: Promise<{
  poseLandmarker: PoseLandmarker | null;
  imageSegmenter: ImageSegmenter | null;
} | null> | null = null;

// Serializes MediaPipe WASM inference calls so concurrent image loads never collide
let inferenceQueue: Promise<unknown> = Promise.resolve();

// LRU cache of raw neural inference results keyed by image src so threshold slider updates in <5ms
const rawScanCache = new Map<string, RawMediaPipeScan | null>();
const MAX_CACHE_ENTRIES = 16;

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function getCacheKey(img: HTMLImageElement): string {
  const s = img.currentSrc || img.src || "";
  if (s.length <= 240) return `${s}_${img.naturalWidth}x${img.naturalHeight}`;
  return `${s.slice(0, 80)}_${s.slice(-80)}_${s.length}_${img.naturalWidth}x${img.naturalHeight}`;
}

function setCachedScan(key: string, scan: RawMediaPipeScan | null): void {
  if (rawScanCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = rawScanCache.keys().next().value;
    if (firstKey !== undefined) rawScanCache.delete(firstKey);
  }
  rawScanCache.set(key, scan);
}

async function getMediaPipeEngines(): Promise<{
  poseLandmarker: PoseLandmarker | null;
  imageSegmenter: ImageSegmenter | null;
} | null> {
  if (visionEnginePromise) return visionEnginePromise;

  visionEnginePromise = (async () => {
    try {
      const vision = await FilesetResolver.forVisionTasks("/mediapipe/wasm");

      const createPose = async (delegate: "GPU" | "CPU") =>
        PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: POSE_MODEL_URL,
            delegate,
          },
          runningMode: "IMAGE",
          numPoses: 1,
          minPoseDetectionConfidence: 0.35,
          minPosePresenceConfidence: 0.35,
          outputSegmentationMasks: true,
        });

      const createSeg = async (delegate: "GPU" | "CPU") =>
        ImageSegmenter.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: SEGMENTER_MODEL_URL,
            delegate,
          },
          runningMode: "IMAGE",
          outputConfidenceMasks: true,
          outputCategoryMask: false,
        });

      let poseLandmarker: PoseLandmarker | null = null;
      let imageSegmenter: ImageSegmenter | null = null;

      try {
        poseLandmarker = await createPose("GPU");
      } catch {
        try {
          poseLandmarker = await createPose("CPU");
        } catch {
          poseLandmarker = null;
        }
      }

      try {
        imageSegmenter = await createSeg("GPU");
      } catch {
        try {
          imageSegmenter = await createSeg("CPU");
        } catch {
          imageSegmenter = null;
        }
      }

      if (!poseLandmarker && !imageSegmenter) {
        return null;
      }
      return { poseLandmarker, imageSegmenter };
    } catch {
      return null;
    }
  })();

  return visionEnginePromise;
}

/** Resamples an arbitrary-size Float32 confidence mask cleanly onto MASK_W x MASK_H via bilinear interpolation */
function resampleMaskToWorkingGrid(
  src: Float32Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Float32Array {
  const out = new Float32Array(dstW * dstH);
  if (srcW <= 0 || srcH <= 0 || src.length < srcW * srcH) return out;
  for (let y = 0; y < dstH; y++) {
    const sy = ((y + 0.5) / dstH) * srcH - 0.5;
    const y0 = clamp(Math.floor(sy), 0, srcH - 1);
    const y1 = clamp(y0 + 1, 0, srcH - 1);
    const fy = clamp(sy - y0, 0, 1);
    const row0 = y0 * srcW;
    const row1 = y1 * srcW;
    const outRow = y * dstW;
    for (let x = 0; x < dstW; x++) {
      const sx = ((x + 0.5) / dstW) * srcW - 0.5;
      const x0 = clamp(Math.floor(sx), 0, srcW - 1);
      const x1 = clamp(x0 + 1, 0, srcW - 1);
      const fx = clamp(sx - x0, 0, 1);
      const v00 = src[row0 + x0];
      const v10 = src[row0 + x1];
      const v01 = src[row1 + x0];
      const v11 = src[row1 + x1];
      const top = v00 + (v10 - v00) * fx;
      const bot = v01 + (v11 - v01) * fx;
      out[outRow + x] = top + (bot - top) * fy;
    }
  }
  return out;
}

/** Separable 5-tap Gaussian blur on confidence mask */
function blurConfidenceMask(
  src: Float32Array,
  w: number,
  h: number,
  passes: number
): Float32Array {
  if (passes <= 0) return new Float32Array(src);
  let cur = new Float32Array(src);
  const tmp = new Float32Array(w * h);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const xm2 = x >= 2 ? x - 2 : 0;
        const xm1 = x >= 1 ? x - 1 : 0;
        const xp1 = x + 1 < w ? x + 1 : w - 1;
        const xp2 = x + 2 < w ? x + 2 : w - 1;
        tmp[row + x] =
          (cur[row + xm2] +
            4 * cur[row + xm1] +
            6 * cur[row + x] +
            4 * cur[row + xp1] +
            cur[row + xp2]) *
          0.0625;
      }
    }
    for (let y = 0; y < h; y++) {
      const ym2 = (y >= 2 ? y - 2 : 0) * w;
      const ym1 = (y >= 1 ? y - 1 : 0) * w;
      const y0 = y * w;
      const yp1 = (y + 1 < h ? y + 1 : h - 1) * w;
      const yp2 = (y + 2 < h ? y + 2 : h - 1) * w;
      for (let x = 0; x < w; x++) {
        cur[y0 + x] =
          (tmp[ym2 + x] +
            4 * tmp[ym1 + x] +
            6 * tmp[y0 + x] +
            4 * tmp[yp1 + x] +
            tmp[yp2 + x]) *
          0.0625;
      }
    }
  }
  return cur;
}

/**
 * Runs MediaPipe Pose Landmarker + MediaPipe Image Segmenter on an HTMLImageElement
 * (serialized & cached so multiple photos and live threshold slider drags stay fast).
 */
async function runMediaPipeScan(
  img: HTMLImageElement
): Promise<RawMediaPipeScan | null> {
  const key = getCacheKey(img);
  if (rawScanCache.has(key)) {
    return rawScanCache.get(key) ?? null;
  }

  const task = inferenceQueue.then(async () => {
    if (rawScanCache.has(key)) {
      return rawScanCache.get(key) ?? null;
    }

    const engines = await getMediaPipeEngines();
    if (!engines) {
      setCachedScan(key, null);
      return null;
    }

    try {
      // Draw onto an offscreen canvas at crisp inference size (max 512px) to avoid huge camera images slowing WASM
      const maxDim = 512;
      const scale = Math.min(
        1,
        maxDim / Math.max(img.naturalWidth || 512, img.naturalHeight || 512)
      );
      const cw = Math.max(64, Math.round((img.naturalWidth || 512) * scale));
      const ch = Math.max(64, Math.round((img.naturalHeight || 512) * scale));
      const canvas = document.createElement("canvas");
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, cw, ch);

      let landmarks: NormalizedLandmark[] = [];
      let poseMaskResampled: Float32Array | null = null;
      let segMaskResampled: Float32Array | null = null;

      if (engines.poseLandmarker) {
        const poseRes = engines.poseLandmarker.detect(canvas);
        if (poseRes.landmarks && poseRes.landmarks.length > 0) {
          landmarks = poseRes.landmarks[0].map((pt) => ({ ...pt }));
        }
        if (poseRes.segmentationMasks && poseRes.segmentationMasks.length > 0) {
          const pm = poseRes.segmentationMasks[0];
          const copy = new Float32Array(pm.getAsFloat32Array());
          poseMaskResampled = resampleMaskToWorkingGrid(
            copy,
            pm.width,
            pm.height,
            MASK_W,
            MASK_H
          );
        }
        poseRes.close();
      }

      if (engines.imageSegmenter) {
        const segRes = engines.imageSegmenter.segment(canvas);
        if (segRes.confidenceMasks && segRes.confidenceMasks.length > 0) {
          // selfie_segmenter returns 1 mask (foreground person) OR 2 masks ([background, person])
          const sm =
            segRes.confidenceMasks.length >= 2
              ? segRes.confidenceMasks[1]
              : segRes.confidenceMasks[0];
          const copy = new Float32Array(sm.getAsFloat32Array());
          segMaskResampled = resampleMaskToWorkingGrid(
            copy,
            sm.width,
            sm.height,
            MASK_W,
            MASK_H
          );
        }
        segRes.close();
      }

      if (landmarks.length < 29 || (!segMaskResampled && !poseMaskResampled)) {
        setCachedScan(key, null);
        return null;
      }

      // Fuse ImageSegmenter (crisp person boundary) + PoseLandmarker segmentation mask (pose-aware body)
      const fused = new Float32Array(MASK_W * MASK_H);
      if (segMaskResampled && poseMaskResampled) {
        for (let i = 0; i < fused.length; i++) {
          fused[i] = segMaskResampled[i] * 0.68 + poseMaskResampled[i] * 0.32;
        }
      } else if (segMaskResampled) {
        fused.set(segMaskResampled);
      } else if (poseMaskResampled) {
        fused.set(poseMaskResampled);
      }

      const scan: RawMediaPipeScan = {
        landmarks,
        maskWidth: MASK_W,
        maskHeight: MASK_H,
        confidenceMask: fused,
      };
      setCachedScan(key, scan);
      return scan;
    } catch {
      setCachedScan(key, null);
      return null;
    }
  });

  inferenceQueue = task.catch(() => null);
  return task;
}

/**
 * Isolates ONLY the connected person component containing the detected pose torso/limb landmarks.
 * Prevents background window frames, mirrors, or floor tiles from ever joining the silhouette.
 */
function isolatePersonComponent(
  confMask: Float32Array,
  w: number,
  h: number,
  threshold: number,
  landmarks: NormalizedLandmark[]
): Uint8Array {
  const raw = new Uint8Array(w * h);
  for (let i = 0; i < raw.length; i++) {
    if (confMask[i] >= threshold) raw[i] = 1;
  }

  // Pick reliable body seed points from torso & limbs
  const seedIndices = [11, 12, 23, 24, 13, 14, 25, 26];
  const queue = new Int32Array(w * h);
  const visited = new Uint8Array(w * h);
  let head = 0;
  let tail = 0;

  const trySeed = (nx: number, ny: number) => {
    const cx = clamp(Math.round(nx * (w - 1)), 1, w - 2);
    const cy = clamp(Math.round(ny * (h - 1)), 1, h - 2);
    for (let r = 0; r <= 6; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const sx = clamp(cx + dx, 0, w - 1);
          const sy = clamp(cy + dy, 0, h - 1);
          const idx = sy * w + sx;
          if (raw[idx] && !visited[idx]) {
            visited[idx] = 1;
            queue[tail++] = idx;
            return;
          }
        }
      }
    }
  };

  // Seed torso center first
  if (landmarks.length >= 25) {
    const torsoX =
      (landmarks[11].x + landmarks[12].x + landmarks[23].x + landmarks[24].x) /
      4;
    const torsoY =
      (landmarks[11].y + landmarks[12].y + landmarks[23].y + landmarks[24].y) /
      4;
    trySeed(torsoX, torsoY);
  }
  for (const idx of seedIndices) {
    const pt = landmarks[idx];
    if (pt && (pt.visibility ?? 1) >= 0.25) {
      trySeed(pt.x, pt.y);
    }
  }

  if (tail === 0) return raw;

  while (head < tail) {
    const cur = queue[head++];
    const x = cur % w;
    const y = (cur - x) / w;

    if (x > 0) {
      const nIdx = cur - 1;
      if (raw[nIdx] && !visited[nIdx]) {
        visited[nIdx] = 1;
        queue[tail++] = nIdx;
      }
    }
    if (x + 1 < w) {
      const nIdx = cur + 1;
      if (raw[nIdx] && !visited[nIdx]) {
        visited[nIdx] = 1;
        queue[tail++] = nIdx;
      }
    }
    if (y > 0) {
      const nIdx = cur - w;
      if (raw[nIdx] && !visited[nIdx]) {
        visited[nIdx] = 1;
        queue[tail++] = nIdx;
      }
    }
    if (y + 1 < h) {
      const nIdx = cur + w;
      if (raw[nIdx] && !visited[nIdx]) {
        visited[nIdx] = 1;
        queue[tail++] = nIdx;
      }
    }
  }

  // Keep slight 1px morphological closing to fill tiny micro-pinholes inside torso/arms
  const cleaned = new Uint8Array(visited);
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x;
      if (!visited[i]) {
        const neighbors =
          visited[i - 1] + visited[i + 1] + visited[i - w] + visited[i + w];
        if (neighbors >= 3) cleaned[i] = 1;
      }
    }
  }
  return cleaned;
}

/** Douglas-Peucker polyline simplification */
function simplifyPolygon(
  pts: Array<[number, number]>,
  epsilon: number
): Array<[number, number]> {
  if (pts.length <= 4) return pts;

  const perpDist = (
    p: [number, number],
    a: [number, number],
    b: [number, number]
  ): number => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-6) return Math.hypot(p[0] - a[0], p[1] - a[1]);
    const t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq, 0, 1);
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
  };

  const dp = (
    list: Array<[number, number]>,
    start: number,
    end: number,
    out: Array<[number, number]>
  ) => {
    let maxD = 0;
    let index = start;
    for (let i = start + 1; i < end; i++) {
      const d = perpDist(list[i], list[start], list[end]);
      if (d > maxD) {
        maxD = d;
        index = i;
      }
    }
    if (maxD > epsilon && index !== start) {
      dp(list, start, index, out);
      out.pop();
      dp(list, index, end, out);
    } else {
      out.push(list[start], list[end]);
    }
  };

  const res: Array<[number, number]> = [];
  dp(pts, 0, pts.length - 1, res);
  return res;
}

/** Chaikin corner-cutting smoothing for closed organic human silhouette contours */
function smoothClosedPolygon(
  pts: Array<[number, number]>,
  iterations = 2
): Array<[number, number]> {
  let cur = pts;
  for (let it = 0; it < iterations; it++) {
    if (cur.length < 3) break;
    const next: Array<[number, number]> = [];
    const len = cur.length;
    for (let i = 0; i < len; i++) {
      const p0 = cur[i];
      const p1 = cur[(i + 1) % len];
      next.push([p0[0] * 0.75 + p1[0] * 0.25, p0[1] * 0.75 + p1[1] * 0.25]);
      next.push([p0[0] * 0.25 + p1[0] * 0.75, p0[1] * 0.25 + p1[1] * 0.75]);
    }
    cur = next;
  }
  return cur;
}

/**
 * Moore-Neighbor boundary tracer on a binary person silhouette mask.
 * Walks the exact outer perimeter of the real segmented person (including raised/lowered arms, head & legs)
 * and outputs a smooth closed SVG path in viewBox (vbW x vbH) coordinates.
 */
function traceSilhouetteSvgPath(
  mask: Uint8Array,
  w: number,
  h: number,
  vbW: number,
  vbH: number
): string {
  // Pad mask by 1px on every side so contour tracing never hits image borders
  const pw = w + 2;
  const ph = h + 2;
  const padded = new Uint8Array(pw * ph);
  let startX = -1;
  let startY = -1;

  for (let y = 0; y < h; y++) {
    const srcRow = y * w;
    const dstRow = (y + 1) * pw;
    for (let x = 0; x < w; x++) {
      const v = mask[srcRow + x];
      if (v) {
        padded[dstRow + x + 1] = 1;
        if (startY === -1) {
          startX = x + 1;
          startY = y + 1;
        }
      }
    }
  }

  if (startX === -1 || startY === -1) return "";

  // Clockwise 8-connected Moore neighborhood offsets starting from West (index 0)
  const dx = [-1, -1, 0, 1, 1, 1, 0, -1];
  const dy = [0, -1, -1, -1, 0, 1, 1, 1];

  const boundary: Array<[number, number]> = [];
  let cx = startX;
  let cy = startY;
  let backDir = 0; // Came from West (which is guaranteed 0 since startX is leftmost on topmost row)
  const maxSteps = pw * ph * 2;

  for (let step = 0; step < maxSteps; step++) {
    boundary.push([((cx - 1 + 0.5) / w) * vbW, ((cy - 1 + 0.5) / h) * vbH]);

    let foundNext = false;
    for (let i = 1; i <= 8; i++) {
      const dir = (backDir + i) % 8;
      const nx = cx + dx[dir];
      const ny = cy + dy[dir];
      if (padded[ny * pw + nx]) {
        cx = nx;
        cy = ny;
        // Opposite direction of move into (nx, ny)
        backDir = (dir + 4) % 8;
        foundNext = true;
        break;
      }
    }

    if (!foundNext) break;
    if (cx === startX && cy === startY && step > 6) break;
  }

  if (boundary.length < 12) return "";

  // Simplify pixel staircase, then Chaikin-smooth into an organic continuous body outline
  const simplified = simplifyPolygon(boundary, Math.max(4.5, vbW * 0.0055));
  const smoothed = smoothClosedPolygon(simplified, 2);

  if (smoothed.length < 4) return "";
  let d = `M ${smoothed[0][0].toFixed(1)} ${smoothed[0][1].toFixed(1)}`;
  for (let i = 1; i < smoothed.length; i++) {
    d += ` L ${smoothed[i][0].toFixed(1)} ${smoothed[i][1].toFixed(1)}`;
  }
  d += " Z";
  return d;
}

/**
 * Real-time height-calibrated circumference estimator in cm.
 * Shared by both automatic MediaPipe measurement AND live manual handle dragging!
 */
export function estimateCircumferenceCmFromSpan(params: {
  x1: number; // 0..1000
  y1: number; // 0..1000
  x2: number; // 0..1000
  y2: number; // 0..1000
  vbW: number;
  vbH: number;
  bodyHeightNorm: number; // 0..1000
  heightCm: number;
  key: CircumferenceKey;
  angle: PhotoAngle;
}): number {
  const safeHeightCm = clamp(Number(params.heightCm) || 175, 130, 225);
  const safeBodyHeightNorm = clamp(params.bodyHeightNorm || 840, 420, 990);
  const bodyHeightVb = (safeBodyHeightNorm / 1000) * params.vbH;
  const pxPerCm = Math.max(1.5, bodyHeightVb / safeHeightCm);

  const sx1 = (params.x1 / 1000) * params.vbW;
  const sy1 = (params.y1 / 1000) * params.vbH;
  const sx2 = (params.x2 / 1000) * params.vbW;
  const sy2 = (params.y2 / 1000) * params.vbH;
  const spanVb = Math.hypot(sx2 - sx1, sy2 - sy1);
  const visualDiameterCm = spanVb / pxPerCm;

  // Biomechanical cross-section circumference multiplier k = C / visible_diameter
  let k = 2.82;
  switch (params.key) {
    case "armRightCm":
    case "armLeftCm":
      k = 3.08; // Nearly circular biceps/triceps cross-section
      break;
    case "neckCm":
      k = 3.08;
      break;
    case "calfCm":
      k = 3.06;
      break;
    case "thighRightCm":
    case "thighLeftCm":
      k = params.angle === "side" ? 3.16 : 3.14;
      break;
    case "chestCm":
      k = params.angle === "side" ? 3.55 : 2.78;
      break;
    case "waistCm":
      k = params.angle === "side" ? 3.45 : 2.78;
      break;
    case "abdomenCm":
      k = params.angle === "side" ? 3.42 : 2.82;
      break;
    case "hipCm":
      k = params.angle === "side" ? 3.52 : 2.76;
      break;
  }

  const rawCm = visualDiameterCm * k;

  // Gentle anatomical range guards
  const limits: Record<CircumferenceKey, [number, number]> = {
    neckCm: [24, 65],
    chestCm: [60, 180],
    waistCm: [48, 175],
    abdomenCm: [52, 185],
    hipCm: [65, 185],
    armRightCm: [18, 65],
    armLeftCm: [18, 65],
    thighRightCm: [32, 95],
    thighLeftCm: [32, 95],
    calfCm: [22, 65],
  };
  const [minCm, maxCm] = limits[params.key] ?? [15, 200];
  return Number(clamp(rawCm, minCm, maxCm).toFixed(1));
}

/** Ray-marches horizontally inside binary cleanMask from seedX within [minX, maxX] at row yNorm */
function marchHorizontalInMask(
  mask: Uint8Array,
  w: number,
  h: number,
  yNorm: number,
  seedXNorm: number,
  minXNorm: number,
  maxXNorm: number,
  bandRows = 2
): { x1: number; x2: number; width: number } | null {
  const yCenter = clamp(Math.round((yNorm / 1000) * (h - 1)), bandRows, h - 1 - bandRows);
  const minX = clamp(Math.round((minXNorm / 1000) * (w - 1)), 1, w - 2);
  const maxX = clamp(Math.round((maxXNorm / 1000) * (w - 1)), minX + 2, w - 2);
  let seedX = clamp(Math.round((seedXNorm / 1000) * (w - 1)), minX, maxX);

  const isColSolid = (x: number): boolean => {
    let hits = 0;
    const total = bandRows * 2 + 1;
    for (let dy = -bandRows; dy <= bandRows; dy++) {
      hits += mask[(yCenter + dy) * w + x];
    }
    return hits >= Math.ceil(total / 2);
  };

  if (!isColSolid(seedX)) {
    let found = -1;
    const maxOffset = Math.max(seedX - minX, maxX - seedX);
    for (let d = 1; d <= maxOffset; d++) {
      if (seedX - d >= minX && isColSolid(seedX - d)) {
        found = seedX - d;
        break;
      }
      if (seedX + d <= maxX && isColSolid(seedX + d)) {
        found = seedX + d;
        break;
      }
    }
    if (found === -1) return null;
    seedX = found;
  }

  let lx = seedX;
  for (let x = seedX - 1; x >= minX; x--) {
    if (isColSolid(x)) {
      lx = x;
    } else {
      break;
    }
  }

  let rx = seedX;
  for (let x = seedX + 1; x <= maxX; x++) {
    if (isColSolid(x)) {
      rx = x;
    } else {
      break;
    }
  }

  if (rx - lx < 3) return null;
  const x1 = clamp(Math.round((lx / (w - 1)) * 1000), 12, 976);
  const x2 = clamp(Math.round((rx / (w - 1)) * 1000), x1 + 12, 988);
  return { x1, x2, width: x2 - x1 };
}

/**
 * Ray-marches perpendicular to an arm segment (Shoulder -> Elbow) from its midpoint
 * inside the segmentation mask to find the exact skin borders of the biceps/triceps!
 */
function measurePerpendicularArmInMask(
  mask: Uint8Array,
  w: number,
  h: number,
  shoulder: NormalizedLandmark,
  elbow: NormalizedLandmark,
  vbW: number,
  vbH: number,
  maxHalfWidthNorm: number,
  marginBias: number
): { x1: number; y1: number; x2: number; y2: number; y: number } | null {
  const sX = shoulder.x * vbW;
  const sY = shoulder.y * vbH;
  const eX = elbow.x * vbW;
  const eY = elbow.y * vbH;

  const armDx = eX - sX;
  const armDy = eY - sY;
  const armLen = Math.hypot(armDx, armDy);
  if (armLen < vbH * 0.04) return null;

  // Midpoint of upper arm (slightly biased 48% from shoulder to elbow = biceps/triceps belly)
  const midX = sX + armDx * 0.48;
  const midY = sY + armDy * 0.48;

  // Unit vector perpendicular to the arm axis in true visual pixel space
  const nx = -armDy / armLen;
  const ny = armDx / armLen;

  const maxStepVb = (maxHalfWidthNorm / 1000) * vbW;
  const sampleMask = (pxVb: number, pyVb: number): boolean => {
    const mx = Math.round((pxVb / vbW) * (w - 1));
    const my = Math.round((pyVb / vbH) * (h - 1));
    if (mx < 0 || mx >= w || my < 0 || my >= h) return false;
    return mask[my * w + mx] === 1;
  };

  // Ensure midpoint hits arm skin; if slightly off-center, nudge along normal
  let startX = midX;
  let startY = midY;
  if (!sampleMask(startX, startY)) {
    let snapped = false;
    for (let d = 2; d <= maxStepVb * 0.7; d += 2) {
      if (sampleMask(midX + nx * d, midY + ny * d)) {
        startX = midX + nx * d;
        startY = midY + ny * d;
        snapped = true;
        break;
      }
      if (sampleMask(midX - nx * d, midY - ny * d)) {
        startX = midX - nx * d;
        startY = midY - ny * d;
        snapped = true;
        break;
      }
    }
    if (!snapped) return null;
  }

  let distNeg = 0;
  for (let d = 1.5; d <= maxStepVb; d += 1.5) {
    if (sampleMask(startX - nx * d, startY - ny * d)) {
      distNeg = d;
    } else {
      break;
    }
  }

  let distPos = 0;
  for (let d = 1.5; d <= maxStepVb; d += 1.5) {
    if (sampleMask(startX + nx * d, startY + ny * d)) {
      distPos = d;
    } else {
      break;
    }
  }

  const totalVb = distNeg + distPos;
  if (totalVb < vbW * 0.032) return null;

  const biasVb = (marginBias / 1000) * vbW;
  const pAx = startX - nx * (distNeg + biasVb);
  const pAy = startY - ny * (distNeg + biasVb);
  const pBx = startX + nx * (distPos + biasVb);
  const pBy = startY + ny * (distPos + biasVb);

  // Order endpoints left-to-right (x1 <= x2) for consistent caliper rendering
  const leftFirst = pAx <= pBx;
  const x1 = clamp(Math.round(((leftFirst ? pAx : pBx) / vbW) * 1000), 12, 988);
  const y1 = clamp(Math.round(((leftFirst ? pAy : pBy) / vbH) * 1000), 12, 988);
  const x2 = clamp(Math.round(((leftFirst ? pBx : pAx) / vbW) * 1000), 12, 988);
  const y2 = clamp(Math.round(((leftFirst ? pBy : pAy) / vbH) * 1000), 12, 988);

  return {
    x1,
    y1,
    x2,
    y2,
    y: Math.round((y1 + y2) / 2),
  };
}

/** Builds optional translucent contour/mask debug preview data URL when showEdgeMap is toggled ON */
function buildSegmentationPreviewDataUrl(
  mask: Uint8Array,
  w: number,
  h: number,
  traces: CircumferenceTraceLine[]
): string | undefined {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return undefined;

  const imgData = ctx.createImageData(w, h);
  const out = imgData.data;

  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = row + x;
      if (!mask[idx]) continue;
      const isBorder =
        !mask[idx - 1] || !mask[idx + 1] || !mask[idx - w] || !mask[idx + w];
      const p = idx * 4;
      if (isBorder) {
        out[p] = 56;
        out[p + 1] = 228;
        out[p + 2] = 248;
        out[p + 3] = 240;
      } else {
        out[p] = 34;
        out[p + 1] = 197;
        out[p + 2] = 94;
        out[p + 3] = 36;
      }
    }
  }
  ctx.putImageData(imgData, 0, 0);

  // Highlight snapped trace endpoints
  ctx.strokeStyle = "rgba(255, 107, 0, 0.95)";
  ctx.lineWidth = 1.6;
  for (const t of traces) {
    const px1 = (t.x1 / 1000) * w;
    const py1 = ((t.y1 ?? t.y) / 1000) * h;
    const px2 = (t.x2 / 1000) * w;
    const py2 = ((t.y2 ?? t.y) / 1000) * h;
    ctx.beginPath();
    ctx.arc(px1, py1, 3.1, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(px2, py2, 3.1, 0, Math.PI * 2);
    ctx.stroke();
  }

  return canvas.toDataURL("image/png");
}

/**
 * Runs the full Hybrid MediaPipe (Pose Landmarker + Image Segmenter) pipeline
 * and maps all anatomical circumference lines (including bilateral arms, thighs, and calves)
 * plus the real dotted green silhouette contour directly onto the segmented person.
 */
export async function analyzeBodyWithHybridVision(params: {
  img: HTMLImageElement;
  baseTraces: CircumferenceTraceLine[];
  angle: PhotoAngle;
  heightCm: number;
  vbW: number;
  vbH: number;
  aiMeasurements?: AiBodyMeasurementsEstimate;
  edgeConfig?: Partial<EdgeDetectionConfig>;
}): Promise<HybridBodyAnalysisResult | null> {
  const { img, baseTraces, angle, heightCm, vbW, vbH, aiMeasurements } = params;
  const config: EdgeDetectionConfig = {
    sensitivity: clamp(
      Number(params.edgeConfig?.sensitivity ?? DEFAULT_EDGE_DETECTION_CONFIG.sensitivity),
      15,
      95
    ),
    smoothing: clamp(
      Math.round(
        Number(params.edgeConfig?.smoothing ?? DEFAULT_EDGE_DETECTION_CONFIG.smoothing)
      ),
      0,
      4
    ),
    marginBias: clamp(
      Math.round(
        Number(params.edgeConfig?.marginBias ?? DEFAULT_EDGE_DETECTION_CONFIG.marginBias)
      ),
      -12,
      12
    ),
    showEdgeMap: Boolean(params.edgeConfig?.showEdgeMap),
  };

  const scan = await runMediaPipeScan(img);
  if (!scan) {
    // Graceful Sobel fallback if MediaPipe WASM/models cannot initialize in an offline environment
    const fallback = detectHorizontalBodyWithEdges(
      img,
      baseTraces,
      angle,
      baseTraces.length > 0,
      config
    );
    if (!fallback) return null;
    return {
      engine: "sobel-fallback",
      traces: fallback.traces,
      silhouettePath: "",
      postureLine: { x: vbW * 0.5, y1: vbH * 0.1, y2: vbH * 0.92 },
      shoulderBar: {
        x1: vbW * 0.34,
        y1: vbH * 0.24,
        x2: vbW * 0.66,
        y2: vbH * 0.24,
      },
      hipBar: {
        x1: vbW * 0.36,
        y1: vbH * 0.54,
        x2: vbW * 0.64,
        y2: vbH * 0.54,
      },
      postureNodes: [],
      sideFacing: fallback.sideFacing,
      bodyHeightNorm: 840,
      edgeConfidencePct: fallback.edgeConfidencePct,
      snappedCount: fallback.snappedCount,
      edgePreviewDataUrl: fallback.edgePreviewDataUrl,
    };
  }

  const { landmarks, maskWidth: w, maskHeight: h, confidenceMask } = scan;

  // Threshold from user-adjustable sensitivity (15..95):
  // Higher sensitivity => lower threshold (captures softer edges); lower sensitivity => stricter mask (tighter contour)
  const sensNorm = (config.sensitivity - 15) / 80; // 0..1
  const maskThreshold = clamp(0.82 - sensNorm * 0.58, 0.24, 0.82);

  const smoothedConf = blurConfidenceMask(
    confidenceMask,
    w,
    h,
    Math.min(3, config.smoothing)
  );
  const cleanMask = isolatePersonComponent(
    smoothedConf,
    w,
    h,
    maskThreshold,
    landmarks
  );

  // 1. Extract the REAL body contour path (including raised/lowered arms, head, torso, and legs)
  const silhouettePath = traceSilhouetteSvgPath(cleanMask, w, h, vbW, vbH);

  // 2. Measure true top-of-head to bottom-of-feet height from mask + landmarks for cm calibration
  let maskTopY = h - 1;
  let maskBottomY = 0;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (cleanMask[row + x]) {
        if (y < maskTopY) maskTopY = y;
        if (y > maskBottomY) maskBottomY = y;
      }
    }
  }
  const topNorm = clamp((maskTopY / (h - 1)) * 1000, 10, 350);
  const bottomNorm = clamp((maskBottomY / (h - 1)) * 1000, 600, 995);
  const bodyHeightNorm = clamp(bottomNorm - topNorm, 480, 980);

  // Key anatomical MediaPipe landmarks (0..1000 space)
  const lNose = landmarks[0];
  const lEarL = landmarks[7];
  const lEarR = landmarks[8];
  const lShoulderL = landmarks[11];
  const lShoulderR = landmarks[12];
  const lElbowL = landmarks[13];
  const lElbowR = landmarks[14];
  const lHipL = landmarks[23];
  const lHipR = landmarks[24];
  const lKneeL = landmarks[25];
  const lKneeR = landmarks[26];
  const lAnkleL = landmarks[27];
  const lAnkleR = landmarks[28];

  const shMidX = ((lShoulderL.x + lShoulderR.x) / 2) * 1000;
  const shMidY = ((lShoulderL.y + lShoulderR.y) / 2) * 1000;
  const hipMidX = ((lHipL.x + lHipR.x) / 2) * 1000;
  const hipMidY = ((lHipL.y + lHipR.y) / 2) * 1000;
  const kneeMidY = ((lKneeL.y + lKneeR.y) / 2) * 1000;
  const ankleMidX = ((lAnkleL.x + lAnkleR.x) / 2) * 1000;
  const ankleMidY = ((lAnkleL.y + lAnkleR.y) / 2) * 1000;
  const earMidY = ((lEarL.y + lEarR.y) / 2) * 1000;

  const torsoLen = Math.max(120, hipMidY - shMidY);
  const shoulderSpanNorm = Math.max(
    80,
    Math.abs(lShoulderL.x - lShoulderR.x) * 1000
  );
  const hipSpanNorm = Math.max(60, Math.abs(lHipL.x - lHipR.x) * 1000);
  const torsoCxNorm = (shMidX + hipMidX) / 2;

  // Determine side facing direction directly from Nose vs Ear/Shoulder landmarks on Side profile
  let sideFacing: "left" | "right" | undefined;
  if (angle === "side") {
    const headRefX = ((lEarL.x + lEarR.x) / 2) * 1000;
    const noseX = lNose.x * 1000;
    if (Math.abs(noseX - headRefX) >= 8) {
      sideFacing = noseX < headRefX ? "left" : "right";
    } else {
      sideFacing = noseX < shMidX ? "left" : "right";
    }
  }

  // Posture alignment guides anchored directly on real Pose Landmarks
  const plumbX = ((shMidX + hipMidX + ankleMidX) / 3 / 1000) * vbW;
  const postureLine = {
    x: plumbX,
    y1: (clamp(earMidY - 25, topNorm, shMidY - 30) / 1000) * vbH,
    y2: (clamp(ankleMidY + 15, kneeMidY + 40, bottomNorm) / 1000) * vbH,
  };
  const shoulderBar = {
    x1: (Math.min(lShoulderL.x, lShoulderR.x)) * vbW,
    y1: (lShoulderL.x <= lShoulderR.x ? lShoulderL.y : lShoulderR.y) * vbH,
    x2: (Math.max(lShoulderL.x, lShoulderR.x)) * vbW,
    y2: (lShoulderL.x <= lShoulderR.x ? lShoulderR.y : lShoulderL.y) * vbH,
  };
  const hipBar = {
    x1: (Math.min(lHipL.x, lHipR.x)) * vbW,
    y1: (lHipL.x <= lHipR.x ? lHipL.y : lHipR.y) * vbH,
    x2: (Math.max(lHipL.x, lHipR.x)) * vbW,
    y2: (lHipL.x <= lHipR.x ? lHipR.y : lHipL.y) * vbH,
  };
  const postureNodes = [
    { x: plumbX, y: (earMidY / 1000) * vbH, label: "Cabeça" },
    { x: (shMidX / 1000) * vbW, y: (shMidY / 1000) * vbH, label: "Ombros" },
    { x: (hipMidX / 1000) * vbW, y: (hipMidY / 1000) * vbH, label: "Quadril" },
    { x: (ankleMidX / 1000) * vbW, y: (ankleMidY / 1000) * vbH, label: "Tornozelos" },
  ];

  // Build canonical list of traces to map for this angle (preserving any manual user-edited traces!)
  const existingById = new Map<string, CircumferenceTraceLine>();
  const existingByKey = new Map<CircumferenceKey, CircumferenceTraceLine>();
  for (const t of baseTraces) {
    if (t.id) existingById.set(t.id, t);
    if (!existingByKey.has(t.key)) existingByKey.set(t.key, t);
  }

  const getInitialCm = (key: CircumferenceKey, fallbackCm: number): number => {
    const ex = existingByKey.get(key);
    if (ex && ex.cm > 0) return ex.cm;
    const fromEst = aiMeasurements?.[key];
    if (typeof fromEst === "number" && fromEst > 0) return fromEst;
    return fallbackCm;
  };

  interface TraceSpec {
    id: string;
    key: CircumferenceKey;
    label: string;
    existing?: CircumferenceTraceLine;
  }

  const specs: TraceSpec[] = [];
  if (baseTraces.length > 0 || aiMeasurements) {
    if (angle === "front") {
      specs.push(
        {
          id: "armRightCm",
          key: "armRightCm",
          label: "Braço D",
          existing: existingById.get("armRightCm") || existingByKey.get("armRightCm"),
        },
        {
          id: "armLeftCm",
          key: "armLeftCm",
          label: "Braço E",
          existing: existingById.get("armLeftCm") || existingByKey.get("armLeftCm"),
        },
        {
          id: "neckCm",
          key: "neckCm",
          label: "Pescoço",
          existing: existingById.get("neckCm") || existingByKey.get("neckCm"),
        },
        {
          id: "chestCm",
          key: "chestCm",
          label: "Peito",
          existing: existingById.get("chestCm") || existingByKey.get("chestCm"),
        },
        {
          id: "waistCm",
          key: "waistCm",
          label: "Cintura",
          existing: existingById.get("waistCm") || existingByKey.get("waistCm"),
        },
        {
          id: "abdomenCm",
          key: "abdomenCm",
          label: "Abdômen",
          existing: existingById.get("abdomenCm") || existingByKey.get("abdomenCm"),
        },
        {
          id: "hipCm",
          key: "hipCm",
          label: "Quadril",
          existing: existingById.get("hipCm") || existingByKey.get("hipCm"),
        },
        {
          id: "thighRightCm",
          key: "thighRightCm",
          label: "Coxa D",
          existing: existingById.get("thighRightCm") || existingByKey.get("thighRightCm"),
        },
        {
          id: "thighLeftCm",
          key: "thighLeftCm",
          label: "Coxa E",
          existing: existingById.get("thighLeftCm") || existingByKey.get("thighLeftCm"),
        },
        {
          id: "calfRight",
          key: "calfCm",
          label: "Panturrilha D",
          existing: existingById.get("calfRight"),
        },
        {
          id: "calfLeft",
          key: "calfCm",
          label: "Panturrilha E",
          existing: existingById.get("calfLeft") || existingByKey.get("calfCm"),
        }
      );
    } else if (angle === "side") {
      specs.push(
        {
          id: "chestCm",
          key: "chestCm",
          label: "Peito",
          existing: existingById.get("chestCm") || existingByKey.get("chestCm"),
        },
        {
          id: "waistCm",
          key: "waistCm",
          label: "Cintura",
          existing: existingById.get("waistCm") || existingByKey.get("waistCm"),
        },
        {
          id: "abdomenCm",
          key: "abdomenCm",
          label: "Abdômen",
          existing: existingById.get("abdomenCm") || existingByKey.get("abdomenCm"),
        },
        {
          id: "hipCm",
          key: "hipCm",
          label: "Quadril",
          existing: existingById.get("hipCm") || existingByKey.get("hipCm"),
        },
        {
          id: "thighRightCm",
          key: "thighRightCm",
          label: "Coxa",
          existing: existingById.get("thighRightCm") || existingByKey.get("thighRightCm"),
        },
        {
          id: "calfSide",
          key: "calfCm",
          label: "Panturrilha",
          existing: existingById.get("calfSide") || existingByKey.get("calfCm"),
        }
      );
    } else {
      // 03 Costas
      specs.push(
        {
          id: "chestCm",
          key: "chestCm",
          label: "Dorsal",
          existing: existingById.get("chestCm") || existingByKey.get("chestCm"),
        },
        {
          id: "waistCm",
          key: "waistCm",
          label: "Cintura",
          existing: existingById.get("waistCm") || existingByKey.get("waistCm"),
        },
        {
          id: "hipCm",
          key: "hipCm",
          label: "Quadril",
          existing: existingById.get("hipCm") || existingByKey.get("hipCm"),
        },
        {
          id: "thighRightCm",
          key: "thighRightCm",
          label: "Coxa D",
          existing: existingById.get("thighRightCm") || existingByKey.get("thighRightCm"),
        },
        {
          id: "thighLeftCm",
          key: "thighLeftCm",
          label: "Coxa E",
          existing: existingById.get("thighLeftCm") || existingByKey.get("thighLeftCm"),
        },
        {
          id: "calfRight",
          key: "calfCm",
          label: "Panturrilha D",
          existing: existingById.get("calfRight"),
        },
        {
          id: "calfLeft",
          key: "calfCm",
          label: "Panturrilha E",
          existing: existingById.get("calfLeft") || existingByKey.get("calfCm"),
        }
      );
    }
  }

  // Exact inter-leg midline separating left & right legs so thighs/calves NEVER merge!
  const thighMidGapX = ((lHipR.x + lHipL.x + lKneeR.x + lKneeL.x) / 4) * 1000;
  const calfMidGapX = ((lKneeR.x + lKneeL.x + lAnkleR.x + lAnkleL.x) / 4) * 1000;

  // Determine which landmark pair is on screen-left vs screen-right (handles Front vs Back automatically!)
  const rightLegIsScreenLeft = lHipR.x <= lHipL.x;

  let snappedCount = 0;
  const confSamples: number[] = [];
  const mappedTraces: CircumferenceTraceLine[] = [];

  for (const spec of specs) {
    // If user manually calibrated this trace via drag handles, preserve their exact manual endpoints & cm!
    if (spec.existing?.manual) {
      mappedTraces.push({ ...spec.existing, id: spec.id, label: spec.label });
      snappedCount++;
      confSamples.push(0.98);
      continue;
    }

    const baseCm = getInitialCm(spec.key, 0);

    // A. BILATERAL ARMS (Biceps / Triceps) on 01 Frente — perpendicular to shoulder->elbow axis
    if (spec.key === "armRightCm" || spec.key === "armLeftCm") {
      const sh = spec.key === "armRightCm" ? lShoulderR : lShoulderL;
      const el = spec.key === "armRightCm" ? lElbowR : lElbowL;
      const maxArmHalf = clamp(shoulderSpanNorm * 0.28, 36, 92);
      const armSeg = measurePerpendicularArmInMask(
        cleanMask,
        w,
        h,
        sh,
        el,
        vbW,
        vbH,
        maxArmHalf,
        config.marginBias
      );
      if (armSeg) {
        const calcCm =
          baseCm > 0
            ? baseCm
            : estimateCircumferenceCmFromSpan({
                x1: armSeg.x1,
                y1: armSeg.y1,
                x2: armSeg.x2,
                y2: armSeg.y2,
                vbW,
                vbH,
                bodyHeightNorm,
                heightCm,
                key: spec.key,
                angle,
              });
        mappedTraces.push({
          id: spec.id,
          key: spec.key,
          label: spec.label,
          cm: calcCm,
          x1: armSeg.x1,
          y1: armSeg.y1,
          x2: armSeg.x2,
          y2: armSeg.y2,
          y: armSeg.y,
        });
        snappedCount++;
        confSamples.push(0.92);
      }
      continue;
    }

    // B. NECK
    if (spec.key === "neckCm") {
      const yNeck = clamp(shMidY - Math.max(26, (shMidY - earMidY) * 0.34), 60, shMidY - 12);
      const halfLimit = clamp(shoulderSpanNorm * 0.42, 45, 130);
      const seg = marchHorizontalInMask(
        cleanMask,
        w,
        h,
        yNeck,
        shMidX,
        shMidX - halfLimit,
        shMidX + halfLimit,
        2
      );
      if (seg) {
        const x1 = clamp(seg.x1 - config.marginBias, 16, 960);
        const x2 = clamp(seg.x2 + config.marginBias, x1 + 20, 984);
        mappedTraces.push({
          id: spec.id,
          key: spec.key,
          label: spec.label,
          cm:
            baseCm > 0
              ? baseCm
              : estimateCircumferenceCmFromSpan({
                  x1,
                  y1: yNeck,
                  x2,
                  y2: yNeck,
                  vbW,
                  vbH,
                  bodyHeightNorm,
                  heightCm,
                  key: spec.key,
                  angle,
                }),
          x1,
          x2,
          y: Math.round(yNeck),
        });
        snappedCount++;
        confSamples.push(0.9);
      }
      continue;
    }

    // C. CHEST / TORAX (Axillary / Nipple line, strictly torso width without merging arms)
    if (spec.key === "chestCm") {
      const yChest = clamp(shMidY + torsoLen * 0.25, shMidY + 18, hipMidY - 60);
      // On Front/Back, bound strictly within the inner shoulder/armpit envelope so arms don't widen chest
      const halfLimit =
        angle === "side"
          ? clamp(torsoLen * 0.88, 120, 320)
          : clamp(shoulderSpanNorm * 0.56, 85, 240);
      const seg = marchHorizontalInMask(
        cleanMask,
        w,
        h,
        yChest,
        shMidX,
        shMidX - halfLimit,
        shMidX + halfLimit,
        3
      );
      if (seg) {
        const x1 = clamp(seg.x1 - config.marginBias, 16, 960);
        const x2 = clamp(seg.x2 + config.marginBias, x1 + 30, 984);
        mappedTraces.push({
          id: spec.id,
          key: spec.key,
          label: spec.label,
          cm:
            baseCm > 0
              ? baseCm
              : estimateCircumferenceCmFromSpan({
                  x1,
                  y1: yChest,
                  x2,
                  y2: yChest,
                  vbW,
                  vbH,
                  bodyHeightNorm,
                  heightCm,
                  key: spec.key,
                  angle,
                }),
          x1,
          x2,
          y: Math.round(yChest),
        });
        snappedCount++;
        confSamples.push(0.93);
      }
      continue;
    }

    // D. WAIST (Narrowest point between last rib and iliac crest, above navel)
    if (spec.key === "waistCm") {
      const yStart = clamp(shMidY + torsoLen * 0.54, shMidY + 40, hipMidY - 30);
      const yEnd = clamp(shMidY + torsoLen * 0.72, yStart + 10, hipMidY - 12);
      const halfLimit =
        angle === "side"
          ? clamp(torsoLen * 0.92, 110, 330)
          : clamp(Math.max(shoulderSpanNorm * 0.56, hipSpanNorm * 0.85), 85, 250);

      let bestSeg: { x1: number; x2: number; width: number; y: number } | null = null;
      for (let y = yStart; y <= yEnd; y += 6) {
        const seg = marchHorizontalInMask(
          cleanMask,
          w,
          h,
          y,
          torsoCxNorm,
          torsoCxNorm - halfLimit,
          torsoCxNorm + halfLimit,
          2
        );
        if (seg && (!bestSeg || seg.width < bestSeg.width)) {
          bestSeg = { ...seg, y };
        }
      }
      if (bestSeg) {
        const x1 = clamp(bestSeg.x1 - config.marginBias, 16, 960);
        const x2 = clamp(bestSeg.x2 + config.marginBias, x1 + 30, 984);
        mappedTraces.push({
          id: spec.id,
          key: spec.key,
          label: spec.label,
          cm:
            baseCm > 0
              ? baseCm
              : estimateCircumferenceCmFromSpan({
                  x1,
                  y1: bestSeg.y,
                  x2,
                  y2: bestSeg.y,
                  vbW,
                  vbH,
                  bodyHeightNorm,
                  heightCm,
                  key: spec.key,
                  angle,
                }),
          x1,
          x2,
          y: Math.round(bestSeg.y),
        });
        snappedCount++;
        confSamples.push(0.92);
      }
      continue;
    }

    // E. ABDOMEN (Umbilical / peak belly projection line)
    if (spec.key === "abdomenCm") {
      const yStart = clamp(shMidY + torsoLen * 0.74, shMidY + 60, hipMidY - 6);
      const yEnd = clamp(shMidY + torsoLen * 0.9, yStart + 8, hipMidY + 18);
      const halfLimit =
        angle === "side"
          ? clamp(torsoLen * 0.96, 120, 340)
          : clamp(Math.max(shoulderSpanNorm * 0.58, hipSpanNorm * 0.92), 90, 260);

      let bestSeg: { x1: number; x2: number; width: number; y: number } | null = null;
      for (let y = yStart; y <= yEnd; y += 6) {
        const seg = marchHorizontalInMask(
          cleanMask,
          w,
          h,
          y,
          torsoCxNorm,
          torsoCxNorm - halfLimit,
          torsoCxNorm + halfLimit,
          2
        );
        if (seg && (!bestSeg || seg.width > bestSeg.width)) {
          bestSeg = { ...seg, y };
        }
      }
      if (bestSeg) {
        const x1 = clamp(bestSeg.x1 - config.marginBias, 16, 960);
        const x2 = clamp(bestSeg.x2 + config.marginBias, x1 + 30, 984);
        mappedTraces.push({
          id: spec.id,
          key: spec.key,
          label: spec.label,
          cm:
            baseCm > 0
              ? baseCm
              : estimateCircumferenceCmFromSpan({
                  x1,
                  y1: bestSeg.y,
                  x2,
                  y2: bestSeg.y,
                  vbW,
                  vbH,
                  bodyHeightNorm,
                  heightCm,
                  key: spec.key,
                  angle,
                }),
          x1,
          x2,
          y: Math.round(bestSeg.y),
        });
        snappedCount++;
        confSamples.push(0.92);
      }
      continue;
    }

    // F. HIP / QUADRIL (Widest pelvic / gluteal projection line — Front, Side, and Back)
    if (spec.key === "hipCm") {
      const yStart = clamp(hipMidY - 10, shMidY + torsoLen * 0.85, kneeMidY - 60);
      const yEnd = clamp(hipMidY + bodyHeightNorm * 0.068, yStart + 12, kneeMidY - 35);
      const halfLimit =
        angle === "side"
          ? clamp(torsoLen * 0.92, 115, 340)
          : clamp(Math.max(shoulderSpanNorm * 0.62, hipSpanNorm * 1.1), 95, 280);

      let bestSeg: { x1: number; x2: number; width: number; y: number } | null = null;
      for (let y = yStart; y <= yEnd; y += 6) {
        const seg = marchHorizontalInMask(
          cleanMask,
          w,
          h,
          y,
          hipMidX,
          hipMidX - halfLimit,
          hipMidX + halfLimit,
          2
        );
        if (seg && (!bestSeg || seg.width > bestSeg.width)) {
          bestSeg = { ...seg, y };
        }
      }
      if (bestSeg) {
        const x1 = clamp(bestSeg.x1 - config.marginBias, 16, 960);
        const x2 = clamp(bestSeg.x2 + config.marginBias, x1 + 30, 984);
        mappedTraces.push({
          id: spec.id,
          key: spec.key,
          label: spec.label,
          cm:
            baseCm > 0
              ? baseCm
              : estimateCircumferenceCmFromSpan({
                  x1,
                  y1: bestSeg.y,
                  x2,
                  y2: bestSeg.y,
                  vbW,
                  vbH,
                  bodyHeightNorm,
                  heightCm,
                  key: spec.key,
                  angle,
                }),
          x1,
          x2,
          y: Math.round(bestSeg.y),
        });
        snappedCount++;
        confSamples.push(0.93);
      }
      continue;
    }

    // G. THIGH / COXA (Midpoint between Hip and Knee — strictly separated per leg on Front/Back!)
    if (spec.key === "thighRightCm" || spec.key === "thighLeftCm") {
      const isRight = spec.key === "thighRightCm";
      const hipPt = isRight ? lHipR : lHipL;
      const kneePt = isRight ? lKneeR : lKneeL;
      const yThigh = clamp((hipPt.y * 0.54 + kneePt.y * 0.46) * 1000, hipMidY + 25, kneeMidY - 15);
      const legCx = (hipPt.x * 0.54 + kneePt.x * 0.46) * 1000;

      let minX: number;
      let maxX: number;
      if (angle === "side") {
        const halfLimit = clamp(torsoLen * 0.72, 95, 240);
        minX = legCx - halfLimit;
        maxX = legCx + halfLimit;
      } else {
        const onScreenLeft = isRight ? rightLegIsScreenLeft : !rightLegIsScreenLeft;
        const outerLimit = clamp(hipSpanNorm * 0.95, 85, 220);
        if (onScreenLeft) {
          minX = Math.max(16, thighMidGapX - outerLimit);
          maxX = Math.max(minX + 24, thighMidGapX - 4);
        } else {
          minX = Math.min(960, thighMidGapX + 4);
          maxX = Math.min(984, thighMidGapX + outerLimit);
        }
      }

      const seg = marchHorizontalInMask(cleanMask, w, h, yThigh, legCx, minX, maxX, 2);
      if (seg) {
        const x1 = clamp(seg.x1 - config.marginBias, 16, 960);
        const x2 = clamp(seg.x2 + config.marginBias, x1 + 22, 984);
        mappedTraces.push({
          id: spec.id,
          key: spec.key,
          label: spec.label,
          cm:
            baseCm > 0
              ? baseCm
              : estimateCircumferenceCmFromSpan({
                  x1,
                  y1: yThigh,
                  x2,
                  y2: yThigh,
                  vbW,
                  vbH,
                  bodyHeightNorm,
                  heightCm,
                  key: spec.key,
                  angle,
                }),
          x1,
          x2,
          y: Math.round(yThigh),
        });
        snappedCount++;
        confSamples.push(0.91);
      }
      continue;
    }

    // H. CALF / PANTURRILHA (Widest point between Knee and Ankle — individually for EACH leg!)
    if (spec.key === "calfCm") {
      const isRight = spec.id === "calfRight";
      const kneePt = isRight ? lKneeR : lKneeL;
      const anklePt = isRight ? lAnkleR : lAnkleL;
      const yStart = clamp((kneePt.y * 0.76 + anklePt.y * 0.24) * 1000, kneeMidY + 12, ankleMidY - 24);
      const yEnd = clamp((kneePt.y * 0.50 + anklePt.y * 0.50) * 1000, yStart + 10, ankleMidY - 12);

      let bestSeg: { x1: number; x2: number; width: number; y: number } | null = null;
      for (let y = yStart; y <= yEnd; y += 5) {
        const t = clamp(
          (y / 1000 - kneePt.y) / Math.max(0.05, anklePt.y - kneePt.y),
          0.2,
          0.55
        );
        const legCx = (kneePt.x * (1 - t) + anklePt.x * t) * 1000;

        let minX: number;
        let maxX: number;
        if (angle === "side") {
          const halfLimit = clamp(torsoLen * 0.55, 70, 190);
          minX = legCx - halfLimit;
          maxX = legCx + halfLimit;
        } else {
          const onScreenLeft = isRight ? rightLegIsScreenLeft : !rightLegIsScreenLeft;
          const outerLimit = clamp(hipSpanNorm * 0.85, 70, 190);
          if (onScreenLeft) {
            minX = Math.max(16, calfMidGapX - outerLimit);
            maxX = Math.max(minX + 20, calfMidGapX - 4);
          } else {
            minX = Math.min(960, calfMidGapX + 4);
            maxX = Math.min(984, calfMidGapX + outerLimit);
          }
        }

        const seg = marchHorizontalInMask(cleanMask, w, h, y, legCx, minX, maxX, 2);
        if (seg && (!bestSeg || seg.width > bestSeg.width)) {
          bestSeg = { ...seg, y };
        }
      }

      if (bestSeg) {
        const x1 = clamp(bestSeg.x1 - config.marginBias, 16, 960);
        const x2 = clamp(bestSeg.x2 + config.marginBias, x1 + 18, 984);
        mappedTraces.push({
          id: spec.id,
          key: spec.key,
          label: spec.label,
          cm:
            baseCm > 0
              ? baseCm
              : estimateCircumferenceCmFromSpan({
                  x1,
                  y1: bestSeg.y,
                  x2,
                  y2: bestSeg.y,
                  vbW,
                  vbH,
                  bodyHeightNorm,
                  heightCm,
                  key: spec.key,
                  angle,
                }),
          x1,
          x2,
          y: Math.round(bestSeg.y),
        });
        snappedCount++;
        confSamples.push(0.9);
      }
    }
  }

  const meanConf =
    confSamples.length > 0
      ? confSamples.reduce((a, b) => a + b, 0) / confSamples.length
      : 0.88;
  const edgeConfidencePct = clamp(Math.round(meanConf * 100), 25, 99);

  const edgePreviewDataUrl = config.showEdgeMap
    ? buildSegmentationPreviewDataUrl(cleanMask, w, h, mappedTraces)
    : undefined;

  return {
    engine: "mediapipe",
    traces: mappedTraces,
    silhouettePath,
    postureLine,
    shoulderBar,
    hipBar,
    postureNodes,
    sideFacing,
    bodyHeightNorm,
    edgeConfidencePct,
    snappedCount,
    edgePreviewDataUrl,
    landmarks: landmarks.map((pt) => ({
      x: Math.round(pt.x * 1000),
      y: Math.round(pt.y * 1000),
      visibility: pt.visibility ?? 1,
    })),
  };
}
