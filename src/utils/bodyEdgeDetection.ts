import {
  CircumferenceKey,
  CircumferenceTraceLine,
  PhotoAngle,
} from "./weeklyPhotoStorage";

export interface EdgeDetectionConfig {
  /** 15..95 (default 58). Higher = detects subtler body-to-background Sobel edges; lower = requires stronger contrast. */
  sensitivity: number;
  /** 0..4 (default 2). Number of separable Gaussian blur passes before Sobel gradient to suppress wall tiles & sensor noise. */
  smoothing: number;
  /** -12..12 (default 0). Fine inward/outward contour bias in normalized 0..1000 units per side. */
  marginBias: number;
  /** Whether to render the live detected Sobel edge contour preview overlay on the photo. */
  showEdgeMap: boolean;
}

export type EdgePresetId = "balanced" | "complex_bg" | "high_contrast" | "soft_contour";

export interface EdgeDetectionPreset {
  id: EdgePresetId;
  label: string;
  description: string;
  config: Omit<EdgeDetectionConfig, "showEdgeMap">;
}

export const DEFAULT_EDGE_DETECTION_CONFIG: EdgeDetectionConfig = {
  sensitivity: 58,
  smoothing: 2,
  marginBias: 0,
  showEdgeMap: false,
};

export const EDGE_DETECTION_PRESETS: EdgeDetectionPreset[] = [
  {
    id: "balanced",
    label: "Equilibrado",
    description: "Uso geral com filtro anti-ruído moderado",
    config: { sensitivity: 58, smoothing: 2, marginBias: 0 },
  },
  {
    id: "complex_bg",
    label: "Fundo complexo",
    description: "Ignora azulejos, janelas e sombras na parede",
    config: { sensitivity: 42, smoothing: 3, marginBias: -2 },
  },
  {
    id: "high_contrast",
    label: "Alto contraste",
    description: "Captura contornos precisos em fundo uniforme",
    config: { sensitivity: 74, smoothing: 1, marginBias: 0 },
  },
  {
    id: "soft_contour",
    label: "Luz baixa",
    description: "Sensibilidade elevada para pouca iluminação",
    config: { sensitivity: 82, smoothing: 3, marginBias: 1 },
  },
];

const EDGE_CONFIG_STORAGE_KEY = "personal_nutri_fit_edge_detection_v1";

export function loadEdgeDetectionConfig(): EdgeDetectionConfig {
  try {
    const raw = window.localStorage.getItem(EDGE_CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_EDGE_DETECTION_CONFIG };
    const parsed = JSON.parse(raw) as Partial<EdgeDetectionConfig>;
    return {
      sensitivity: clamp(
        Number(parsed.sensitivity ?? DEFAULT_EDGE_DETECTION_CONFIG.sensitivity),
        15,
        95
      ),
      smoothing: clamp(
        Math.round(
          Number(parsed.smoothing ?? DEFAULT_EDGE_DETECTION_CONFIG.smoothing)
        ),
        0,
        4
      ),
      marginBias: clamp(
        Math.round(
          Number(parsed.marginBias ?? DEFAULT_EDGE_DETECTION_CONFIG.marginBias)
        ),
        -12,
        12
      ),
      showEdgeMap: Boolean(parsed.showEdgeMap),
    };
  } catch {
    return { ...DEFAULT_EDGE_DETECTION_CONFIG };
  }
}

export function saveEdgeDetectionConfig(config: EdgeDetectionConfig): void {
  try {
    window.localStorage.setItem(EDGE_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export interface DetectedHorizontalBody {
  traces: CircumferenceTraceLine[];
  sideFacing?: "left" | "right";
  /** Mean Sobel + foreground transition lock confidence (0..100) across detected endpoints */
  edgeConfidencePct: number;
  /** Number of traces locked directly onto detected edges (vs. anatomical fallback) */
  snappedCount: number;
  /** Optional transparent PNG overlay of detected Sobel edges when config.showEdgeMap is true */
  edgePreviewDataUrl?: string;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function rgbDist(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function medianNum(arr: number[], fallback: number): number {
  if (!arr.length) return fallback;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[m - 1] + s[m]) / 2 : s[m];
}

/**
 * Separable 5-tap Gaussian blur [1, 4, 6, 4, 1] / 16 on a single Float32 channel.
 * Suppresses wall tile grout, camera grain, and micro-shadows before Sobel differentiation.
 */
function gaussianBlurChannel(
  src: Float32Array,
  w: number,
  h: number,
  passes: number
): Float32Array {
  if (passes <= 0) return new Float32Array(src);
  let cur = new Float32Array(src);
  const tmp = new Float32Array(w * h);

  for (let p = 0; p < passes; p++) {
    // Horizontal pass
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
    // Vertical pass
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
 * Multi-channel Gaussian + Sobel directional edge detector with foreground-probability fusion,
 * sub-pixel edge peak snapping, and vertical anatomical contour regularization.
 */
export function detectHorizontalBodyWithEdges(
  img: HTMLImageElement,
  baseTraces: CircumferenceTraceLine[],
  angle: PhotoAngle,
  measureTraces: boolean,
  rawConfig?: Partial<EdgeDetectionConfig>
): DetectedHorizontalBody | null {
  try {
    const config: EdgeDetectionConfig = {
      sensitivity: clamp(
        Number(rawConfig?.sensitivity ?? DEFAULT_EDGE_DETECTION_CONFIG.sensitivity),
        15,
        95
      ),
      smoothing: clamp(
        Math.round(
          Number(rawConfig?.smoothing ?? DEFAULT_EDGE_DETECTION_CONFIG.smoothing)
        ),
        0,
        4
      ),
      marginBias: clamp(
        Math.round(
          Number(rawConfig?.marginBias ?? DEFAULT_EDGE_DETECTION_CONFIG.marginBias)
        ),
        -12,
        12
      ),
      showEdgeMap: Boolean(rawConfig?.showEdgeMap),
    };

    const w = 180;
    const h = 240;
    const n = w * h;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;

    // 1. Extract RGB + Luminance buffers and apply configurable Gaussian anti-noise smoothing
    const rawR = new Float32Array(n);
    const rawG = new Float32Array(n);
    const rawB = new Float32Array(n);
    const rawL = new Float32Array(n);

    for (let i = 0; i < n; i++) {
      const p = i * 4;
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];
      rawR[i] = r;
      rawG[i] = g;
      rawB[i] = b;
      rawL[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    }

    const smR = gaussianBlurChannel(rawR, w, h, config.smoothing);
    const smG = gaussianBlurChannel(rawG, w, h, config.smoothing);
    const smB = gaussianBlurChannel(rawB, w, h, config.smoothing);
    const smL = gaussianBlurChannel(rawL, w, h, config.smoothing);

    // 2. Compute 3x3 Color-Sobel horizontal (vertical-contour) & vertical (horizontal-contour) gradients
    // Vertical body boundaries produce strong |Gx| and small |Gy|; horizontal wall tiles produce strong |Gy|.
    const vertEdgeRaw = new Float32Array(n);
    const edgeMagRaw = new Float32Array(n);
    const sampleEdges: number[] = [];

    for (let y = 1; y < h - 1; y++) {
      const rm1 = (y - 1) * w;
      const r0 = y * w;
      const rp1 = (y + 1) * w;

      for (let x = 1; x < w - 1; x++) {
        // Horizontal Sobel kernel [-1, 0, +1; -2, 0, +2; -1, 0, +1]
        const gxR =
          -smR[rm1 + x - 1] +
          smR[rm1 + x + 1] -
          2 * smR[r0 + x - 1] +
          2 * smR[r0 + x + 1] -
          smR[rp1 + x - 1] +
          smR[rp1 + x + 1];
        const gxG =
          -smG[rm1 + x - 1] +
          smG[rm1 + x + 1] -
          2 * smG[r0 + x - 1] +
          2 * smG[r0 + x + 1] -
          smG[rp1 + x - 1] +
          smG[rp1 + x + 1];
        const gxB =
          -smB[rm1 + x - 1] +
          smB[rm1 + x + 1] -
          2 * smB[r0 + x - 1] +
          2 * smB[r0 + x + 1] -
          smB[rp1 + x - 1] +
          smB[rp1 + x + 1];
        const gxL =
          -smL[rm1 + x - 1] +
          smL[rm1 + x + 1] -
          2 * smL[r0 + x - 1] +
          2 * smL[r0 + x + 1] -
          smL[rp1 + x - 1] +
          smL[rp1 + x + 1];

        // Vertical Sobel kernel [-1, -2, -1; 0, 0, 0; +1, +2, +1]
        const gyL =
          -smL[rm1 + x - 1] -
          2 * smL[rm1 + x] -
          smL[rm1 + x + 1] +
          smL[rp1 + x - 1] +
          2 * smL[rp1 + x] +
          smL[rp1 + x + 1];
        const gyR =
          -smR[rm1 + x - 1] -
          2 * smR[rm1 + x] -
          smR[rm1 + x + 1] +
          smR[rp1 + x - 1] +
          2 * smR[rp1 + x] +
          smR[rp1 + x + 1];
        const gyG =
          -smG[rm1 + x - 1] -
          2 * smG[rm1 + x] -
          smG[rm1 + x + 1] +
          smG[rp1 + x - 1] +
          2 * smG[rp1 + x] +
          smG[rp1 + x + 1];
        const gyB =
          -smB[rm1 + x - 1] -
          2 * smB[rm1 + x] -
          smB[rm1 + x + 1] +
          smB[rp1 + x - 1] +
          2 * smB[rp1 + x] +
          smB[rp1 + x + 1];

        // Combined luminance + chromatic gradient magnitude
        const gxColor = Math.sqrt(
          0.45 * gxL * gxL + 0.55 * ((gxR * gxR + gxG * gxG + gxB * gxB) / 3)
        );
        const gyColor = Math.sqrt(
          0.45 * gyL * gyL + 0.55 * ((gyR * gyR + gyG * gyG + gyB * gyB) / 3)
        );

        const totalMag = Math.hypot(gxColor, gyColor);
        // Suppress predominantly horizontal edges (window sills, floor tile joints)
        const vScore = Math.max(0, gxColor - 0.32 * gyColor);

        const idx = r0 + x;
        vertEdgeRaw[idx] = vScore;
        edgeMagRaw[idx] = totalMag;

        if ((x & 3) === 0 && (y & 3) === 0 && vScore > 1) {
          sampleEdges.push(vScore);
        }
      }
    }

    // Robust 92nd-percentile normalization so edge strengths stay in 0..1 regardless of exposure
    sampleEdges.sort((a, b) => a - b);
    const p92 =
      sampleEdges.length > 10
        ? sampleEdges[Math.floor(sampleEdges.length * 0.92)]
        : 120;
    const edgeNormDiv = Math.max(42, p92 * 1.15);

    const vertEdge = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      vertEdge[i] = clamp(vertEdgeRaw[i] / edgeNormDiv, 0, 1.35);
    }

    // 3. Robust per-row median Left & Right background strip colors (using smoothed RGB)
    const bgL = new Float32Array(h * 3);
    const bgR = new Float32Array(h * 3);
    const lR: number[] = [];
    const lG: number[] = [];
    const lB: number[] = [];
    const rR: number[] = [];
    const rG: number[] = [];
    const rB: number[] = [];

    for (let y = 0; y < h; y++) {
      lR.length = 0;
      lG.length = 0;
      lB.length = 0;
      rR.length = 0;
      rG.length = 0;
      rB.length = 0;

      for (let dy = -2; dy <= 2; dy++) {
        const sy = clamp(y + dy, 0, h - 1);
        const row = sy * w;
        for (let x = 2; x <= 20; x += 2) {
          lR.push(smR[row + x]);
          lG.push(smG[row + x]);
          lB.push(smB[row + x]);
        }
        for (let x = w - 21; x <= w - 3; x += 2) {
          rR.push(smR[row + x]);
          rG.push(smG[row + x]);
          rB.push(smB[row + x]);
        }
      }

      bgL[y * 3] = medianNum(lR, 200);
      bgL[y * 3 + 1] = medianNum(lG, 200);
      bgL[y * 3 + 2] = medianNum(lB, 200);
      bgR[y * 3] = medianNum(rR, 180);
      bgR[y * 3 + 1] = medianNum(rG, 180);
      bgR[y * 3 + 2] = medianNum(rB, 180);
    }

    const getBgDist = (x: number, y: number): number => {
      const idx = y * w + x;
      const r = smR[idx];
      const g = smG[idx];
      const b = smB[idx];
      const dL = rgbDist(r, g, b, bgL[y * 3], bgL[y * 3 + 1], bgL[y * 3 + 2]);
      const dR = rgbDist(r, g, b, bgR[y * 3], bgR[y * 3 + 1], bgR[y * 3 + 2]);
      // Side-aware blending reduces errors when one wall is sunlit (window) and the other is shaded
      const t = x / w;
      const localD = t < 0.4 ? Math.min(dL, dR * 1.15) : t > 0.6 ? Math.min(dR, dL * 1.15) : Math.min(dL, dR);
      return localD;
    };

    const isWindowGlare = (r: number, g: number, b: number): boolean => {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      return lum > 212 && chroma < 24;
    };

    // Sensitivity factor (0..1): 58 => ~0.54
    const sensNorm = (config.sensitivity - 15) / 80; // 0.0 (strict) .. 1.0 (sensitive)
    // Lower sensitivity raises required foreground distance; higher sensitivity lowers it
    const bgMinDist = 30 - sensNorm * 14; // 30 down to 16
    const edgeWallThreshold = 0.48 - sensNorm * 0.24; // 0.48 down to 0.24

    // 4. Locate rough torso center inside central portrait zone [22%..78%] ignoring bright window glare
    const roughCenters: number[] = [];
    for (let y = Math.floor(h * 0.28); y <= Math.floor(h * 0.66); y++) {
      let sumX = 0;
      let sumW = 0;
      for (let x = Math.floor(w * 0.22); x <= Math.floor(w * 0.78); x++) {
        const idx = y * w + x;
        const r = smR[idx];
        const g = smG[idx];
        const b = smB[idx];
        if (isWindowGlare(r, g, b)) continue;
        const dBg = getBgDist(x, y);
        if (dBg < 24) continue;
        const centerPrior = 1 - Math.abs(x / w - 0.5) * 0.72;
        const weight = dBg * centerPrior;
        sumX += x * weight;
        sumW += weight;
      }
      if (sumW > 180) {
        roughCenters.push(sumX / sumW);
      }
    }
    if (roughCenters.length < 10) return null;
    const roughCx = clamp(medianNum(roughCenters, w * 0.5), w * 0.24, w * 0.76);

    // 5. Sample person's actual upper-body (skin/shirt) and lower-body (shorts/pants) RGB core colors
    const sampleCoreColor = (
      yStartFrac: number,
      yEndFrac: number,
      halfCols: number
    ): [number, number, number] => {
      const rs: number[] = [];
      const gs: number[] = [];
      const bs: number[] = [];
      const x0 = clamp(Math.round(roughCx - halfCols), 4, w - 5);
      const x1 = clamp(Math.round(roughCx + halfCols), x0, w - 5);
      for (let y = Math.floor(h * yStartFrac); y <= Math.floor(h * yEndFrac); y++) {
        for (let x = x0; x <= x1; x++) {
          const idx = y * w + x;
          const r = smR[idx];
          const g = smG[idx];
          const b = smB[idx];
          if (isWindowGlare(r, g, b)) continue;
          rs.push(r);
          gs.push(g);
          bs.push(b);
        }
      }
      return [medianNum(rs, 120), medianNum(gs, 95), medianNum(bs, 80)];
    };

    const upperRgb = sampleCoreColor(0.3, 0.49, 9);
    const lowerRgb = sampleCoreColor(0.54, 0.65, 9);
    const upperIsBright =
      0.299 * upperRgb[0] + 0.587 * upperRgb[1] + 0.114 * upperRgb[2] > 205;

    // 6. Build continuous foreground probability map fgProb (0..1) + binary seed mask
    const fgProb = new Float32Array(n);
    const bodyMask = new Uint8Array(n);
    const bodyRatioLimit = 1.0 + sensNorm * 0.32; // 1.00 (strict) .. 1.32 (sensitive)
    const hardBgThresh = 74 - sensNorm * 22; // 74 down to 52

    for (let y = 0; y < h; y++) {
      const inUpperZone = y < h * 0.51;
      const inLowerZone = y >= h * 0.51 && y < h * 0.72;
      for (let x = 2; x < w - 2; x++) {
        const idx = y * w + x;
        const r = smR[idx];
        const g = smG[idx];
        const b = smB[idx];

        const dUp = rgbDist(r, g, b, upperRgb[0], upperRgb[1], upperRgb[2]);
        const dLow = rgbDist(r, g, b, lowerRgb[0], lowerRgb[1], lowerRgb[2]);
        const dBody = inUpperZone
          ? dUp
          : inLowerZone
          ? Math.min(dUp * 1.12, dLow)
          : Math.min(dUp, dLow);

        if (isWindowGlare(r, g, b) && !(upperIsBright && dBody < 24)) {
          fgProb[idx] = 0;
          continue;
        }

        const dBg = getBgDist(x, y);
        if (dBg < bgMinDist * 0.75) {
          fgProb[idx] = 0;
          continue;
        }

        // Smooth probability combining relative closeness to body vs background and absolute contrast
        const relScore = clamp((dBg * bodyRatioLimit - dBody + 28) / 68, 0, 1);
        const absScore = clamp((dBg - bgMinDist) / Math.max(18, hardBgThresh - bgMinDist), 0, 1);
        const coreBonus = dBody <= 56 && dBg >= bgMinDist ? 0.25 : 0;
        const prob = clamp(Math.max(relScore, absScore * 0.92) + coreBonus, 0, 1);

        fgProb[idx] = prob;
        if (prob >= 0.52) {
          bodyMask[idx] = 1;
        }
      }
    }

    // 7. Edge-guided ray-march + sub-pixel Sobel peak snapping inside a vertical band
    interface SnappedSegment {
      lx: number;
      rx: number;
      leftEdgeScore: number;
      rightEdgeScore: number;
      avgConfidence: number;
    }

    const marchAndSnapBand = (
      yNorm: number,
      searchMinX: number,
      searchMaxX: number,
      seedX: number,
      maxGapPx = 2
    ): SnappedSegment | null => {
      const yCenter = clamp(Math.round((yNorm / 1000) * h), 4, h - 5);

      // Compute vertically averaged foreground probability & vertical Sobel response per column
      const colProb = new Float32Array(w);
      const colEdge = new Float32Array(w);
      const colSolid = new Uint8Array(w);

      for (let x = searchMinX; x <= searchMaxX; x++) {
        let pSum = 0;
        let eSum = 0;
        let hits = 0;
        for (let dy = -3; dy <= 3; dy++) {
          const idx = (yCenter + dy) * w + x;
          pSum += fgProb[idx];
          eSum += vertEdge[idx];
          if (dy >= -2 && dy <= 2) hits += bodyMask[idx];
        }
        colProb[x] = pSum / 7;
        colEdge[x] = eSum / 7;
        if (hits >= 3 || colProb[x] >= 0.54) colSolid[x] = 1;
      }

      // Find nearest solid body column to seedX
      let startX = clamp(Math.round(seedX), searchMinX, searchMaxX);
      if (!colSolid[startX]) {
        let found = -1;
        const maxOffset = Math.max(startX - searchMinX, searchMaxX - startX);
        for (let d = 1; d <= maxOffset; d++) {
          if (startX - d >= searchMinX && colSolid[startX - d]) {
            found = startX - d;
            break;
          }
          if (startX + d <= searchMaxX && colSolid[startX + d]) {
            found = startX + d;
            break;
          }
        }
        if (found === -1) return null;
        startX = found;
      }

      // Ray-march left, stopping at solid body drop OR strong edge wall accompanied by fg drop
      let coarseLx = startX;
      let gap = 0;
      for (let x = startX - 1; x >= searchMinX; x--) {
        const dropOutside =
          x >= searchMinX + 2 &&
          colEdge[x] >= edgeWallThreshold &&
          colProb[x + 1] - colProb[x - 2] >= 0.24 &&
          colProb[x - 2] < 0.42;

        if (dropOutside) {
          coarseLx = x;
          break;
        }
        if (colSolid[x]) {
          coarseLx = x;
          gap = 0;
        } else {
          gap++;
          if (gap > maxGapPx) break;
        }
      }

      // Ray-march right, stopping at solid body drop OR strong edge wall accompanied by fg drop
      let coarseRx = startX;
      gap = 0;
      for (let x = startX + 1; x <= searchMaxX; x++) {
        const dropOutside =
          x <= searchMaxX - 2 &&
          colEdge[x] >= edgeWallThreshold &&
          colProb[x - 1] - colProb[x + 2] >= 0.24 &&
          colProb[x + 2] < 0.42;

        if (dropOutside) {
          coarseRx = x;
          break;
        }
        if (colSolid[x]) {
          coarseRx = x;
          gap = 0;
        } else {
          gap++;
          if (gap > maxGapPx) break;
        }
      }

      if (coarseRx - coarseLx < 6) return null;

      // Refine both boundaries by snapping to the strongest joint Sobel + directional transition peak
      const snapRadius = 7;
      const edgeWeight = 0.55 + sensNorm * 0.25; // Higher sensitivity trusts Sobel edge peaks more strongly
      const transWeight = 1.0 - edgeWeight * 0.45;

      const scoreBoundary = (x: number, side: "left" | "right", coarseX: number): number => {
        const inX = side === "left" ? Math.min(w - 2, x + 2) : Math.max(1, x - 2);
        const outX = side === "left" ? Math.max(1, x - 2) : Math.min(w - 2, x + 2);
        const transition = Math.max(0, colProb[inX] - colProb[outX]);
        const edgeStrength = colEdge[x];
        const distPenalty = Math.abs(x - coarseX) / (snapRadius + 2);
        // Require at least mild directional transition OR very clear Sobel gradient right on boundary
        return (
          edgeStrength * edgeWeight +
          transition * transWeight -
          distPenalty * 0.16
        );
      };

      const refineEdge = (
        coarseX: number,
        side: "left" | "right",
        minBound: number,
        maxBound: number
      ): { pos: number; score: number } => {
        const lo = clamp(coarseX - snapRadius, minBound, maxBound);
        const hi = clamp(coarseX + snapRadius, lo, maxBound);
        let bestX = coarseX;
        let bestScore = -Infinity;

        for (let x = lo; x <= hi; x++) {
          const s = scoreBoundary(x, side, coarseX);
          if (s > bestScore) {
            bestScore = s;
            bestX = x;
          }
        }

        // Parabolic sub-pixel interpolation around the peak
        let subPos = bestX;
        if (bestX > lo && bestX < hi) {
          const sPrev = scoreBoundary(bestX - 1, side, coarseX);
          const sMid = bestScore;
          const sNext = scoreBoundary(bestX + 1, side, coarseX);
          const denom = sPrev - 2 * sMid + sNext;
          if (Math.abs(denom) > 1e-4) {
            const offset = clamp((0.5 * (sPrev - sNext)) / denom, -0.5, 0.5);
            subPos = bestX + offset;
          }
        }

        // Confidence normalized to 0..1 from actual Sobel + transition evidence
        const inX = side === "left" ? Math.min(w - 2, bestX + 2) : Math.max(1, bestX - 2);
        const outX = side === "left" ? Math.max(1, bestX - 2) : Math.min(w - 2, bestX + 2);
        const trans = Math.max(0, colProb[inX] - colProb[outX]);
        const conf = clamp(colEdge[bestX] * 0.65 + trans * 0.55, 0, 1);

        return { pos: subPos, score: conf };
      };

      const midRough = Math.round((coarseLx + coarseRx) / 2);
      const leftSnap = refineEdge(
        coarseLx,
        "left",
        searchMinX,
        Math.max(searchMinX, midRough - 3)
      );
      const rightSnap = refineEdge(
        coarseRx,
        "right",
        Math.min(searchMaxX, midRough + 3),
        searchMaxX
      );

      if (rightSnap.pos - leftSnap.pos < 5) return null;

      return {
        lx: leftSnap.pos,
        rx: rightSnap.pos,
        leftEdgeScore: leftSnap.score,
        rightEdgeScore: rightSnap.score,
        avgConfidence: (leftSnap.score + rightSnap.score) / 2,
      };
    };

    // 8. Compute clean torso centerline & half-width across torso rows
    const cleanCenters: number[] = [];
    const cleanHalfs: number[] = [];
    const searchSpan = Math.round(w * 0.36);

    for (let yPct = 340; yPct <= 600; yPct += 20) {
      const seg = marchAndSnapBand(
        yPct,
        clamp(Math.round(roughCx - searchSpan), 5, w - 6),
        clamp(Math.round(roughCx + searchSpan), 5, w - 6),
        roughCx,
        2
      );
      if (seg) {
        const half = (seg.rx - seg.lx) / 2;
        if (half >= w * 0.06 && half <= w * 0.3) {
          cleanCenters.push((seg.lx + seg.rx) / 2);
          cleanHalfs.push(half);
        }
      }
    }

    const bodyCxPx = clamp(
      medianNum(cleanCenters, roughCx),
      w * 0.22,
      w * 0.78
    );
    const bodyHalfWPx = clamp(
      medianNum(cleanHalfs, angle === "side" ? w * 0.125 : w * 0.175),
      angle === "side" ? w * 0.085 : w * 0.12,
      angle === "side" ? w * 0.22 : w * 0.26
    );

    // 9. Auto-detect side-profile facing direction ("left" vs "right")
    let sideFacing: "left" | "right" | undefined;
    if (angle === "side") {
      const topSeg = marchAndSnapBand(
        240,
        clamp(Math.round(bodyCxPx - bodyHalfWPx * 1.4), 5, w - 6),
        clamp(Math.round(bodyCxPx + bodyHalfWPx * 1.4), 5, w - 6),
        bodyCxPx,
        2
      );
      const lowSeg = marchAndSnapBand(
        760,
        clamp(Math.round(bodyCxPx - bodyHalfWPx * 1.4), 5, w - 6),
        clamp(Math.round(bodyCxPx + bodyHalfWPx * 1.4), 5, w - 6),
        bodyCxPx,
        2
      );
      const bellySeg = marchAndSnapBand(
        480,
        clamp(Math.round(bodyCxPx - bodyHalfWPx * 1.6), 5, w - 6),
        clamp(Math.round(bodyCxPx + bodyHalfWPx * 1.6), 5, w - 6),
        bodyCxPx,
        2
      );
      if (bellySeg) {
        const refCx =
          topSeg && lowSeg
            ? ((topSeg.lx + topSeg.rx) / 2 + (lowSeg.lx + lowSeg.rx) / 2) / 2
            : bodyCxPx;
        const leftReach = refCx - bellySeg.lx;
        const rightReach = bellySeg.rx - refCx;
        if (Math.abs(leftReach - rightReach) >= 1.8) {
          sideFacing = leftReach >= rightReach ? "left" : "right";
        }
      }
    }

    // Helper to build live transparent edge-contour map overlay when requested
    const buildEdgePreview = (
      snappedPoints: Array<{ yNorm: number; x1Norm: number; x2Norm: number }>
    ): string | undefined => {
      if (!config.showEdgeMap) return undefined;
      const overlay = document.createElement("canvas");
      overlay.width = w;
      overlay.height = h;
      const octx = overlay.getContext("2d");
      if (!octx) return undefined;
      const imgData = octx.createImageData(w, h);
      const out = imgData.data;

      // Display vertical Sobel contours above the active sensitivity threshold
      const visThreshold = 0.44 - sensNorm * 0.25;
      for (let y = 2; y < h - 2; y++) {
        for (let x = 2; x < w - 2; x++) {
          const idx = y * w + x;
          const v = vertEdge[idx];
          if (v < visThreshold) continue;
          const p = idx * 4;
          const intensity = clamp((v - visThreshold) / (1 - visThreshold + 0.05), 0, 1);
          const nearBody = fgProb[idx] >= 0.35 || fgProb[idx - 1] >= 0.35 || fgProb[idx + 1] >= 0.35;
          if (nearBody) {
            // Bright cyan-emerald for silhouette edges touching the body
            out[p] = 56;
            out[p + 1] = 228;
            out[p + 2] = 248;
            out[p + 3] = Math.round(95 + intensity * 155);
          } else {
            // Subtle slate-blue for suppressed background edges so user sees what was filtered
            out[p] = 148;
            out[p + 1] = 163;
            out[p + 2] = 184;
            out[p + 3] = Math.round(28 + intensity * 45);
          }
        }
      }
      octx.putImageData(imgData, 0, 0);

      // Highlight snapped caliper anchor points in crisp orange on the edge map
      octx.strokeStyle = "rgba(255, 107, 0, 0.95)";
      octx.lineWidth = 1.6;
      for (const pt of snappedPoints) {
        const py = (pt.yNorm / 1000) * h;
        const px1 = (pt.x1Norm / 1000) * w;
        const px2 = (pt.x2Norm / 1000) * w;
        octx.beginPath();
        octx.arc(px1, py, 3.2, 0, Math.PI * 2);
        octx.stroke();
        octx.beginPath();
        octx.arc(px2, py, 3.2, 0, Math.PI * 2);
        octx.stroke();
      }

      return overlay.toDataURL("image/png");
    };

    if (!measureTraces || baseTraces.length === 0) {
      return {
        traces: baseTraces,
        sideFacing,
        edgeConfidencePct: 0,
        snappedCount: 0,
        edgePreviewDataUrl: buildEdgePreview([]),
      };
    }

    // 10. For Front/Back, find exact vertical gap between the two legs around bodyCxPx
    let legGapX = Math.round(bodyCxPx);
    if (angle !== "side") {
      const gapMin = clamp(Math.round(bodyCxPx - bodyHalfWPx * 0.32), 6, w - 7);
      const gapMax = clamp(Math.round(bodyCxPx + bodyHalfWPx * 0.32), gapMin, w - 7);
      let bestGapX = Math.round(bodyCxPx);
      let minScore = Infinity;
      for (let x = gapMin; x <= gapMax; x++) {
        let pSum = 0;
        for (let y = Math.floor(h * 0.64); y <= Math.floor(h * 0.8); y++) {
          pSum += fgProb[y * w + x];
        }
        const score = pSum + Math.abs(x - bodyCxPx) * 0.14;
        if (score < minScore) {
          minScore = score;
          bestGapX = x;
        }
      }
      legGapX = bestGapX;
    }

    // 11. Measure exact Sobel-snapped horizontal [x1, x2] for every trace
    const bodyCxNorm = (bodyCxPx / w) * 1000;
    const bodyHalfWNorm = (bodyHalfWPx / w) * 1000;

    interface TraceDraft {
      trace: CircumferenceTraceLine;
      snapped: boolean;
      confidence: number;
      isTorsoBand: boolean;
    }

    const drafts: TraceDraft[] = baseTraces.map((t) => {
      const safeY = t.key === "calfCm" ? clamp(t.y, 735, 785) : t.y;
      const isTorsoBand =
        t.key === "chestCm" ||
        t.key === "waistCm" ||
        t.key === "abdomenCm" ||
        t.key === "hipCm";

      let searchMinX: number;
      let searchMaxX: number;
      let seedX: number;
      let minSpanNorm = 50;
      let maxSpanNorm = Math.round(bodyHalfWNorm * 2.5);

      if (angle !== "side" && t.key === "thighRightCm") {
        searchMinX = clamp(Math.round(bodyCxPx - bodyHalfWPx * 1.18), 5, w - 6);
        searchMaxX = clamp(legGapX - 1, searchMinX + 8, w - 6);
        seedX = Math.round((searchMinX + searchMaxX) / 2);
        minSpanNorm = 48;
        maxSpanNorm = Math.round(bodyHalfWNorm * 1.12);
      } else if (angle !== "side" && t.key === "thighLeftCm") {
        searchMinX = clamp(legGapX + 1, 5, w - 6);
        searchMaxX = clamp(
          Math.round(bodyCxPx + bodyHalfWPx * 1.18),
          searchMinX + 8,
          w - 6
        );
        seedX = Math.round((searchMinX + searchMaxX) / 2);
        minSpanNorm = 48;
        maxSpanNorm = Math.round(bodyHalfWNorm * 1.12);
      } else if (angle !== "side" && t.key === "calfCm") {
        searchMinX = clamp(legGapX + 1, 5, w - 6);
        searchMaxX = clamp(
          Math.round(bodyCxPx + bodyHalfWPx * 0.98),
          searchMinX + 8,
          w - 6
        );
        seedX = Math.round(legGapX + bodyHalfWPx * 0.45);
        minSpanNorm = 36;
        maxSpanNorm = Math.round(bodyHalfWNorm * 0.85);
      } else {
        const ratioMap: Partial<Record<CircumferenceKey, number>> = {
          neckCm: 0.52,
          chestCm: angle === "side" ? 1.32 : 1.2,
          waistCm: angle === "side" ? 1.32 : 1.12,
          abdomenCm: angle === "side" ? 1.42 : 1.16,
          hipCm: angle === "side" ? 1.34 : 1.16,
          thighRightCm: 1.08,
          thighLeftCm: 1.08,
          calfCm: 0.88,
        };
        const maxRatio = ratioMap[t.key] ?? 1.18;
        const maxHalfPx = bodyHalfWPx * maxRatio;
        searchMinX = clamp(Math.round(bodyCxPx - maxHalfPx), 5, w - 6);
        searchMaxX = clamp(
          Math.round(bodyCxPx + maxHalfPx),
          searchMinX + 8,
          w - 6
        );
        seedX = clamp(Math.round(bodyCxPx), searchMinX + 3, searchMaxX - 3);

        if (t.key === "neckCm") {
          minSpanNorm = 50;
          maxSpanNorm = Math.round(bodyHalfWNorm * 0.96);
        } else if (t.key === "calfCm") {
          minSpanNorm = 44;
          maxSpanNorm = Math.round(bodyHalfWNorm * 1.3);
        } else if (angle === "side") {
          minSpanNorm = Math.round(bodyHalfWNorm * 0.85);
          maxSpanNorm = Math.round(bodyHalfWNorm * 2.48);
        } else {
          minSpanNorm = Math.round(bodyHalfWNorm * 1.04);
          maxSpanNorm = Math.round(bodyHalfWNorm * 2.34);
        }
      }

      const seg = marchAndSnapBand(safeY, searchMinX, searchMaxX, seedX, 2);
      if (seg) {
        let nx1 = clamp(
          Math.round((seg.lx / w) * 1000) - config.marginBias,
          24,
          955
        );
        let nx2 = clamp(
          Math.round(((seg.rx + 0.5) / w) * 1000) + config.marginBias,
          nx1 + 28,
          976
        );
        const span = nx2 - nx1;
        const segMid = (nx1 + nx2) / 2;

        const isSingleLeg =
          angle !== "side" &&
          (t.key === "thighRightCm" ||
            t.key === "thighLeftCm" ||
            t.key === "calfCm");
        const maxCenterDrift = isSingleLeg
          ? bodyHalfWNorm * 1.15
          : angle === "side"
          ? bodyHalfWNorm * 0.62
          : bodyHalfWNorm * 0.28;

        if (
          span >= minSpanNorm &&
          span <= maxSpanNorm &&
          Math.abs(segMid - bodyCxNorm) <= maxCenterDrift
        ) {
          // Enforce mild bilateral symmetry on front/back torso so a shadow/window on one side cannot pull an endpoint away
          if (!isSingleLeg && angle !== "side") {
            const leftArm = bodyCxNorm - nx1;
            const rightArm = nx2 - bodyCxNorm;
            const maxAsym = Math.min(leftArm, rightArm) * 1.16;
            if (leftArm > maxAsym && rightArm > bodyHalfWNorm * 0.42) {
              nx1 = clamp(Math.round(bodyCxNorm - maxAsym), 24, nx2 - 28);
            } else if (rightArm > maxAsym && leftArm > bodyHalfWNorm * 0.42) {
              nx2 = clamp(Math.round(bodyCxNorm + maxAsym), nx1 + 28, 976);
            }
          }

          return {
            trace: { ...t, y: safeY, x1: nx1, x2: nx2 },
            snapped: true,
            confidence: seg.avgConfidence,
            isTorsoBand,
          };
        }
      }

      // Anatomically centered fallback anchored on the detected centerline & half-width
      const fallbackRatio: Partial<Record<CircumferenceKey, number>> = {
        neckCm: 0.34,
        chestCm: angle === "side" ? 0.92 : 1.0,
        waistCm: angle === "side" ? 0.9 : 0.88,
        abdomenCm: angle === "side" ? 0.98 : 0.94,
        hipCm: angle === "side" ? 0.94 : 0.98,
        thighRightCm: angle === "side" ? 0.72 : 0.42,
        thighLeftCm: angle === "side" ? 0.72 : 0.42,
        calfCm: angle === "side" ? 0.48 : 0.28,
      };
      const halfRatio = fallbackRatio[t.key] ?? 0.9;
      let targetMid = bodyCxNorm;
      if (angle !== "side" && t.key === "thighRightCm") {
        targetMid = bodyCxNorm - bodyHalfWNorm * 0.5;
      } else if (angle !== "side" && t.key === "thighLeftCm") {
        targetMid = bodyCxNorm + bodyHalfWNorm * 0.5;
      } else if (angle !== "side" && t.key === "calfCm") {
        targetMid = bodyCxNorm + bodyHalfWNorm * 0.45;
      }
      const targetHalf = bodyHalfWNorm * halfRatio;
      const fx1 = clamp(
        Math.round(targetMid - targetHalf) - config.marginBias,
        24,
        945
      );
      const fx2 = clamp(
        Math.round(targetMid + targetHalf) + config.marginBias,
        fx1 + 28,
        976
      );
      return {
        trace: { ...t, y: safeY, x1: fx1, x2: fx2 },
        snapped: false,
        confidence: 0.35,
        isTorsoBand,
      };
    });

    // 12. Vertical torso contour coherence regularization:
    // Eliminates single-row background bleed outliers (e.g. chest jumping onto a window frame or hip onto wall shadow)
    const torsoDrafts = drafts.filter((d) => d.isTorsoBand);
    if (torsoDrafts.length >= 3) {
      const medX1 = medianNum(
        torsoDrafts.map((d) => d.trace.x1),
        bodyCxNorm - bodyHalfWNorm
      );
      const medX2 = medianNum(
        torsoDrafts.map((d) => d.trace.x2),
        bodyCxNorm + bodyHalfWNorm
      );
      const maxOutlierJump = Math.max(38, bodyHalfWNorm * 0.38);

      for (const d of torsoDrafts) {
        if (Math.abs(d.trace.x1 - medX1) > maxOutlierJump) {
          d.trace = {
            ...d.trace,
            x1: clamp(
              Math.round(medX1 + Math.sign(d.trace.x1 - medX1) * maxOutlierJump * 0.6),
              24,
              d.trace.x2 - 36
            ),
          };
        }
        if (Math.abs(d.trace.x2 - medX2) > maxOutlierJump) {
          d.trace = {
            ...d.trace,
            x2: clamp(
              Math.round(medX2 + Math.sign(d.trace.x2 - medX2) * maxOutlierJump * 0.6),
              d.trace.x1 + 36,
              976
            ),
          };
        }
      }
    }

    const snappedCount = drafts.filter((d) => d.snapped).length;
    const meanConf =
      drafts.length > 0
        ? drafts.reduce((acc, d) => acc + d.confidence, 0) / drafts.length
        : 0;
    const edgeConfidencePct = clamp(Math.round(meanConf * 100), 12, 99);

    const measuredTraces = drafts.map((d) => d.trace);
    const edgePreviewDataUrl = buildEdgePreview(
      measuredTraces.map((t) => ({
        yNorm: t.y,
        x1Norm: t.x1,
        x2Norm: t.x2,
      }))
    );

    return {
      traces: measuredTraces,
      sideFacing,
      edgeConfidencePct,
      snappedCount,
      edgePreviewDataUrl,
    };
  } catch {
    return null;
  }
}
