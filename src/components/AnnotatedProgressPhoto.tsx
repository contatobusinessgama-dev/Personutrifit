import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AiBodyMeasurementsEstimate,
  CircumferenceKey,
  CircumferenceTraceLine,
  PhotoAngle,
} from "../utils/weeklyPhotoStorage";

export function getCircumferenceColor(key: CircumferenceKey): string {
  switch (key) {
    case "abdomenCm":
    case "waistCm":
      return "#FF6B00"; // Core / Barriga & Cintura (Solar Orange)
    case "chestCm":
    case "neckCm":
      return "#38BDF8"; // Upper Torso / Peito & Pescoço (Sky Cyan)
    case "hipCm":
    case "thighRightCm":
    case "thighLeftCm":
    case "calfCm":
      return "#10B981"; // Lower Body / Quadril & Pernas (Emerald)
    case "armRightCm":
    case "armLeftCm":
      return "#F59E0B"; // Arms / Braços (Amber)
    default:
      return "#FF6B00";
  }
}

export type IdealGoalMode = "lose" | "gain" | "recomp";

export interface IdealBodyOverlayConfig {
  angle: PhotoAngle;
  currentWeightKg: number;
  targetWeightKg: number;
  heightCm: number;
  sex: "M" | "F";
  primaryGoal: string;
  showIdealShadow: boolean;
  sideFacing?: "left" | "right";
}

export interface ZoneTargetItem {
  key: CircumferenceKey;
  label: string;
  currentCm?: number;
  idealCm?: number;
  deltaCm?: number;
  action: "perder" | "ganhar" | "manter";
  guidance: string;
}

export interface IdealBodyTargetProfile {
  mode: IdealGoalMode;
  modeLabel: string;
  actionHeadline: string;
  weightDeltaKg: number;
  targetWeightKg: number;
  currentWeightKg: number;
  badgeText: string;
  postureCue: string;
  zoneScale: {
    neck: number;
    chest: number;
    waist: number;
    abdomen: number;
    hip: number;
    thigh: number;
    calf: number;
  };
  zoneTargets: ZoneTargetItem[];
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function normalizeText(raw: string): string {
  return (raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

interface DetectedHorizontalBody {
  traces: CircumferenceTraceLine[];
  sideFacing?: "left" | "right";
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
 * Pixel-accurate body-color & background-aware horizontal edge detector.
 * Samples median left/right background strips per row AND the person's own
 * torso/clothing core colors, rejects bright window glare & wall tiles,
 * then ray-marches outward from the person's true centerline (and each leg's center)
 * so every horizontal circumference trace locks 100% onto the real body contour.
 */
function detectHorizontalBodyFromImage(
  img: HTMLImageElement,
  baseTraces: CircumferenceTraceLine[],
  angle: PhotoAngle,
  measureTraces: boolean
): DetectedHorizontalBody | null {
  try {
    const w = 120;
    const h = 160;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;

    // 1. Compute robust median Left & Right background RGB per row (immune to thin dark window frames)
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

      for (let dy = -1; dy <= 1; dy++) {
        const sy = clamp(y + dy, 0, h - 1);
        // Sample columns 2..15 on left and w-16..w-3 on right
        for (let x = 2; x <= 15; x += 2) {
          const idx = (sy * w + x) * 4;
          lR.push(data[idx]);
          lG.push(data[idx + 1]);
          lB.push(data[idx + 2]);
        }
        for (let x = w - 16; x <= w - 3; x += 2) {
          const idx = (sy * w + x) * 4;
          rR.push(data[idx]);
          rG.push(data[idx + 1]);
          rB.push(data[idx + 2]);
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
      const idx = (y * w + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const dL = rgbDist(r, g, b, bgL[y * 3], bgL[y * 3 + 1], bgL[y * 3 + 2]);
      const dR = rgbDist(r, g, b, bgR[y * 3], bgR[y * 3 + 1], bgR[y * 3 + 2]);
      return Math.min(dL, dR);
    };

    const isWindowGlare = (r: number, g: number, b: number): boolean => {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      return lum > 214 && chroma < 24;
    };

    // 2. Locate rough torso center inside central portrait zone [22%..78%] ignoring bright window glare
    const roughCenters: number[] = [];
    for (let y = Math.floor(h * 0.28); y <= Math.floor(h * 0.66); y++) {
      let sumX = 0;
      let sumW = 0;
      for (let x = Math.floor(w * 0.22); x <= Math.floor(w * 0.78); x++) {
        const idx = (y * w + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        if (isWindowGlare(r, g, b)) continue;
        const dBg = getBgDist(x, y);
        if (dBg < 26) continue;
        // Center prior favors the person in the frame over peripheral wall furniture
        const centerPrior = 1 - Math.abs(x / w - 0.5) * 0.7;
        const weight = dBg * centerPrior;
        sumX += x * weight;
        sumW += weight;
      }
      if (sumW > 120) {
        roughCenters.push(sumX / sumW);
      }
    }
    if (roughCenters.length < 8) return null;
    const roughCx = clamp(medianNum(roughCenters, w * 0.5), w * 0.24, w * 0.76);

    // 3. Sample the person's ACTUAL upper-body (skin/shirt) and lower-body (shorts/pants) RGB colors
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
          const idx = (y * w + x) * 4;
          const r = data[idx];
          const g = data[idx + 1];
          const b = data[idx + 2];
          if (isWindowGlare(r, g, b)) continue;
          rs.push(r);
          gs.push(g);
          bs.push(b);
        }
      }
      return [medianNum(rs, 120), medianNum(gs, 95), medianNum(bs, 80)];
    };

    const upperRgb = sampleCoreColor(0.3, 0.49, 6);
    const lowerRgb = sampleCoreColor(0.54, 0.65, 6);
    const upperIsBright =
      0.299 * upperRgb[0] + 0.587 * upperRgb[1] + 0.114 * upperRgb[2] > 205;

    // 4. Build clean per-pixel body mask (1 = belongs to person's body/clothing, 0 = background)
    const bodyMask = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const inUpperZone = y < h * 0.51;
      const inLowerZone = y >= h * 0.51 && y < h * 0.72;
      for (let x = 2; x < w - 2; x++) {
        const idx = (y * w + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];

        const dUp = rgbDist(r, g, b, upperRgb[0], upperRgb[1], upperRgb[2]);
        const dLow = rgbDist(r, g, b, lowerRgb[0], lowerRgb[1], lowerRgb[2]);
        const dBody = inUpperZone
          ? dUp
          : inLowerZone
          ? Math.min(dUp * 1.12, dLow)
          : Math.min(dUp, dLow);

        if (isWindowGlare(r, g, b) && !(upperIsBright && dBody < 24)) {
          continue;
        }

        const dBg = getBgDist(x, y);
        if (dBg < 20) continue;

        // Pixel belongs to the person if it's closer to their real skin/clothes than background,
        // or has very strong foreground contrast against both left and right backgrounds
        if (
          dBody <= dBg * 1.18 ||
          (dBody <= 64 && dBg >= 24) ||
          dBg >= 62
        ) {
          bodyMask[y * w + x] = 1;
        }
      }
    }

    // 5. Helper: ray-march outward from seedX inside a 5-row vertical band to get exact connected body edges
    const marchRowBand = (
      yNorm: number,
      searchMinX: number,
      searchMaxX: number,
      seedX: number,
      maxGapPx = 1
    ): { lx: number; rx: number } | null => {
      const yCenter = clamp(Math.round((yNorm / 1000) * h), 2, h - 3);
      const colSolid = new Uint8Array(w);
      for (let x = searchMinX; x <= searchMaxX; x++) {
        let hits = 0;
        for (let dy = -2; dy <= 2; dy++) {
          hits += bodyMask[(yCenter + dy) * w + x];
        }
        // Require at least 3 of 5 rows to be solid body to ignore single-row noise or thin tile grout
        if (hits >= 3) colSolid[x] = 1;
      }

      // Find nearest solid body pixel to seedX within search range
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

      let lx = startX;
      let gap = 0;
      for (let x = startX - 1; x >= searchMinX; x--) {
        if (colSolid[x]) {
          lx = x;
          gap = 0;
        } else {
          gap++;
          if (gap > maxGapPx) break;
        }
      }

      let rx = startX;
      gap = 0;
      for (let x = startX + 1; x <= searchMaxX; x++) {
        if (colSolid[x]) {
          rx = x;
          gap = 0;
        } else {
          gap++;
          if (gap > maxGapPx) break;
        }
      }

      if (rx - lx < 4) return null;
      return { lx, rx };
    };

    // 6. Compute exact clean torso centerline & half-width by ray-marching torso rows
    const cleanCenters: number[] = [];
    const cleanHalfs: number[] = [];
    const searchSpan = Math.round(w * 0.36);
    for (let yPct = 340; yPct <= 600; yPct += 20) {
      const seg = marchRowBand(
        yPct,
        clamp(Math.round(roughCx - searchSpan), 4, w - 5),
        clamp(Math.round(roughCx + searchSpan), 4, w - 5),
        roughCx,
        1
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

    // 7. Auto-detect side-profile facing direction ("left" vs "right")
    let sideFacing: "left" | "right" | undefined;
    if (angle === "side") {
      const topSeg = marchRowBand(
        240,
        clamp(Math.round(bodyCxPx - bodyHalfWPx * 1.4), 4, w - 5),
        clamp(Math.round(bodyCxPx + bodyHalfWPx * 1.4), 4, w - 5),
        bodyCxPx,
        1
      );
      const lowSeg = marchRowBand(
        760,
        clamp(Math.round(bodyCxPx - bodyHalfWPx * 1.4), 4, w - 5),
        clamp(Math.round(bodyCxPx + bodyHalfWPx * 1.4), 4, w - 5),
        bodyCxPx,
        1
      );
      const bellySeg = marchRowBand(
        480,
        clamp(Math.round(bodyCxPx - bodyHalfWPx * 1.6), 4, w - 5),
        clamp(Math.round(bodyCxPx + bodyHalfWPx * 1.6), 4, w - 5),
        bodyCxPx,
        1
      );
      if (bellySeg) {
        const refCx =
          topSeg && lowSeg
            ? ((topSeg.lx + topSeg.rx) / 2 + (lowSeg.lx + lowSeg.rx) / 2) / 2
            : bodyCxPx;
        const leftReach = refCx - bellySeg.lx;
        const rightReach = bellySeg.rx - refCx;
        if (Math.abs(leftReach - rightReach) >= 1.2) {
          sideFacing = leftReach >= rightReach ? "left" : "right";
        }
      }
    }

    if (!measureTraces || baseTraces.length === 0) {
      return { traces: baseTraces, sideFacing };
    }

    // 8. For Front/Back, find the exact vertical gap between the two legs around bodyCxPx
    let legGapX = Math.round(bodyCxPx);
    if (angle !== "side") {
      const gapMin = clamp(Math.round(bodyCxPx - bodyHalfWPx * 0.32), 6, w - 7);
      const gapMax = clamp(Math.round(bodyCxPx + bodyHalfWPx * 0.32), gapMin, w - 7);
      let bestGapX = Math.round(bodyCxPx);
      let minBodyHits = Infinity;
      for (let x = gapMin; x <= gapMax; x++) {
        let hits = 0;
        for (let y = Math.floor(h * 0.64); y <= Math.floor(h * 0.8); y++) {
          hits += bodyMask[y * w + x];
        }
        // Small tie-breaker toward bodyCxPx
        const score = hits + Math.abs(x - bodyCxPx) * 0.15;
        if (score < minBodyHits) {
          minBodyHits = score;
          bestGapX = x;
        }
      }
      legGapX = bestGapX;
    }

    // 9. Measure exact pixel-hugging horizontal [x1, x2] for EVERY trace directly on the photo
    const bodyCxNorm = (bodyCxPx / w) * 1000;
    const bodyHalfWNorm = (bodyHalfWPx / w) * 1000;

    const measuredTraces: CircumferenceTraceLine[] = baseTraces.map((t) => {
      // Ensure calf trace sits on the actual calf muscle, not down on the sneakers/ankles
      const safeY =
        t.key === "calfCm" ? clamp(t.y, 735, 785) : t.y;

      let searchMinX: number;
      let searchMaxX: number;
      let seedX: number;
      let minSpanNorm = 50;
      let maxSpanNorm = Math.round(bodyHalfWNorm * 2.55);

      if (angle !== "side" && t.key === "thighRightCm") {
        // Screen-left thigh
        searchMinX = clamp(Math.round(bodyCxPx - bodyHalfWPx * 1.18), 4, w - 5);
        searchMaxX = clamp(legGapX - 1, searchMinX + 6, w - 5);
        seedX = Math.round((searchMinX + searchMaxX) / 2);
        minSpanNorm = 48;
        maxSpanNorm = Math.round(bodyHalfWNorm * 1.12);
      } else if (angle !== "side" && t.key === "thighLeftCm") {
        // Screen-right thigh
        searchMinX = clamp(legGapX + 1, 4, w - 5);
        searchMaxX = clamp(
          Math.round(bodyCxPx + bodyHalfWPx * 1.18),
          searchMinX + 6,
          w - 5
        );
        seedX = Math.round((searchMinX + searchMaxX) / 2);
        minSpanNorm = 48;
        maxSpanNorm = Math.round(bodyHalfWNorm * 1.12);
      } else if (angle !== "side" && t.key === "calfCm") {
        // Screen-right calf
        searchMinX = clamp(legGapX + 1, 4, w - 5);
        searchMaxX = clamp(
          Math.round(bodyCxPx + bodyHalfWPx * 0.98),
          searchMinX + 6,
          w - 5
        );
        seedX = Math.round(legGapX + bodyHalfWPx * 0.45);
        minSpanNorm = 36;
        maxSpanNorm = Math.round(bodyHalfWNorm * 0.85);
      } else {
        const ratioMap: Partial<Record<CircumferenceKey, number>> = {
          neckCm: 0.52,
          chestCm: angle === "side" ? 1.38 : 1.24,
          waistCm: angle === "side" ? 1.38 : 1.14,
          abdomenCm: angle === "side" ? 1.45 : 1.18,
          hipCm: angle === "side" ? 1.38 : 1.18,
          thighRightCm: 1.12,
          thighLeftCm: 1.12,
          calfCm: 0.92,
        };
        const maxRatio = ratioMap[t.key] ?? 1.2;
        const maxHalfPx = bodyHalfWPx * maxRatio;
        searchMinX = clamp(Math.round(bodyCxPx - maxHalfPx), 4, w - 5);
        searchMaxX = clamp(
          Math.round(bodyCxPx + maxHalfPx),
          searchMinX + 6,
          w - 5
        );
        seedX = clamp(Math.round(bodyCxPx), searchMinX + 2, searchMaxX - 2);
        if (t.key === "neckCm") {
          minSpanNorm = 50;
          maxSpanNorm = Math.round(bodyHalfWNorm * 0.98);
        } else if (t.key === "calfCm") {
          minSpanNorm = 44;
          maxSpanNorm = Math.round(bodyHalfWNorm * 1.35);
        } else if (angle === "side") {
          minSpanNorm = Math.round(bodyHalfWNorm * 0.85);
          maxSpanNorm = Math.round(bodyHalfWNorm * 2.55);
        } else {
          minSpanNorm = Math.round(bodyHalfWNorm * 1.05);
          maxSpanNorm = Math.round(bodyHalfWNorm * 2.38);
        }
      }

      const seg = marchRowBand(safeY, searchMinX, searchMaxX, seedX, 1);
      if (seg) {
        let nx1 = clamp(Math.round((seg.lx / w) * 1000), 24, 955);
        let nx2 = clamp(Math.round(((seg.rx + 1) / w) * 1000), nx1 + 28, 976);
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
          ? bodyHalfWNorm * 0.65
          : bodyHalfWNorm * 0.3;

        if (
          span >= minSpanNorm &&
          span <= maxSpanNorm &&
          Math.abs(segMid - bodyCxNorm) <= maxCenterDrift
        ) {
          if (!isSingleLeg && angle !== "side") {
            const leftArm = bodyCxNorm - nx1;
            const rightArm = nx2 - bodyCxNorm;
            const maxAsym = Math.min(leftArm, rightArm) * 1.2;
            if (leftArm > maxAsym && rightArm > bodyHalfWNorm * 0.4) {
              nx1 = clamp(Math.round(bodyCxNorm - maxAsym), 24, nx2 - 28);
            } else if (rightArm > maxAsym && leftArm > bodyHalfWNorm * 0.4) {
              nx2 = clamp(Math.round(bodyCxNorm + maxAsym), nx1 + 28, 976);
            }
          }
          return { ...t, y: safeY, x1: nx1, x2: nx2 };
        }
      }

      // Clean anatomically centered fallback using the detected true body axis & half-width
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
      const fx1 = clamp(Math.round(targetMid - targetHalf), 24, 945);
      const fx2 = clamp(Math.round(targetMid + targetHalf), fx1 + 28, 976);
      return { ...t, y: safeY, x1: fx1, x2: fx2 };
    });

    return { traces: measuredTraces, sideFacing };
  } catch {
    return null;
  }
}

/**
 * Computes goal-calibrated target silhouette scales & zone guidance
 * from the student's real current weight, target weight, height, sex, and goal
 * using true mass-to-diameter square-root scaling: sqrt(targetWeight / currentWeight).
 */
export function computeIdealBodyTarget(params: {
  currentWeightKg: number;
  targetWeightKg: number;
  heightCm: number;
  sex: "M" | "F";
  primaryGoal: string;
  aiMeasurements?: AiBodyMeasurementsEstimate;
}): IdealBodyTargetProfile {
  const safeWeight = clamp(Number(params.currentWeightKg) || 75, 35, 250);
  const safeTarget = clamp(Number(params.targetWeightKg) || safeWeight, 35, 250);
  const safeHeight = clamp(Number(params.heightCm) || 170, 130, 225);
  const weightDeltaKg = Number((safeTarget - safeWeight).toFixed(1));
  const goalNorm = normalizeText(params.primaryGoal);

  const wantsLoseByText =
    goalNorm.includes("perder") ||
    goalNorm.includes("emagrec") ||
    goalNorm.includes("secar") ||
    goalNorm.includes("gordura") ||
    goalNorm.includes("barriga");
  const wantsGainByText =
    goalNorm.includes("ganhar") ||
    goalNorm.includes("massa") ||
    goalNorm.includes("hipertrofia") ||
    goalNorm.includes("crescer") ||
    goalNorm.includes("volume");

  let mode: IdealGoalMode = "recomp";
  if (weightDeltaKg <= -0.8 || (Math.abs(weightDeltaKg) < 0.8 && wantsLoseByText)) {
    mode = "lose";
  } else if (
    weightDeltaKg >= 0.8 ||
    (Math.abs(weightDeltaKg) < 0.8 && wantsGainByText)
  ) {
    mode = "gain";
  }

  // Exact physics: at fixed height, mass ~ cross-sectional area ~ width^2 => width ~ sqrt(target/current)
  const massRatio = clamp(safeTarget / safeWeight, 0.62, 1.45);
  const linearRatio = Math.sqrt(massRatio);
  const isFemale = params.sex === "F";

  let zoneScale = {
    neck: 0.99,
    chest: isFemale ? 1.01 : 1.03,
    waist: 0.93,
    abdomen: 0.91,
    hip: isFemale ? 1.02 : 0.97,
    thigh: 1.01,
    calf: 1.0,
  };

  if (mode === "lose") {
    const loseMag = clamp(1 - linearRatio, 0.025, 0.22);
    zoneScale = {
      neck: 1 - clamp(loseMag * 0.58, 0.015, 0.1),
      chest: 1 - clamp(loseMag * 0.72, 0.02, 0.13),
      waist: 1 - clamp(loseMag * 2.05, 0.05, 0.28),
      abdomen: 1 - clamp(loseMag * 2.35, 0.06, 0.32),
      hip: 1 - clamp(loseMag * (isFemale ? 1.08 : 1.32), 0.03, 0.2),
      thigh: 1 - clamp(loseMag * 0.98, 0.025, 0.16),
      calf: 1 - clamp(loseMag * 0.5, 0.015, 0.09),
    };
  } else if (mode === "gain") {
    const gainMag = clamp(linearRatio - 1, 0.025, 0.22);
    zoneScale = {
      neck: 1 + clamp(gainMag * 0.55, 0.015, 0.09),
      chest: 1 + clamp(gainMag * (isFemale ? 1.15 : 1.65), 0.035, 0.22),
      waist: 1 + clamp(gainMag * 0.24, 0.005, 0.04),
      abdomen: 1 + clamp(gainMag * 0.14, 0.0, 0.03),
      hip: 1 + clamp(gainMag * (isFemale ? 1.75 : 1.12), 0.03, 0.22),
      thigh: 1 + clamp(gainMag * 1.45, 0.03, 0.2),
      calf: 1 + clamp(gainMag * 0.88, 0.02, 0.12),
    };
  }

  const est = params.aiMeasurements;
  const healthyWaistTarget = Number((safeHeight * (isFemale ? 0.44 : 0.46)).toFixed(1));

  const buildCmDelta = (
    current: number | undefined,
    scale: number,
    floorCm: number,
    ceilCm: number
  ) => {
    if (typeof current !== "number" || !Number.isFinite(current)) {
      return { currentCm: undefined, idealCm: undefined, deltaCm: undefined };
    }
    const ideal = Number(clamp(current * scale, floorCm, ceilCm).toFixed(1));
    return {
      currentCm: Number(current.toFixed(1)),
      idealCm: ideal,
      deltaCm: Number((ideal - current).toFixed(1)),
    };
  };

  const abdomenCalc = buildCmDelta(
    est?.abdomenCm,
    zoneScale.abdomen,
    Math.min(healthyWaistTarget, 62),
    160
  );
  const waistCalc = buildCmDelta(
    est?.waistCm,
    zoneScale.waist,
    Math.min(healthyWaistTarget - 2, 58),
    150
  );
  const chestCalc = buildCmDelta(est?.chestCm, zoneScale.chest, 70, 150);
  const hipCalc = buildCmDelta(est?.hipCm, zoneScale.hip, 75, 145);
  const thighCalc = buildCmDelta(est?.thighRightCm, zoneScale.thigh, 42, 85);
  const armScale =
    mode === "gain"
      ? 1 + clamp((linearRatio - 1) * 1.5, 0.03, 0.18)
      : mode === "lose"
      ? 1 - clamp((1 - linearRatio) * 0.65, 0.015, 0.1)
      : 1.03;
  const armCalc = buildCmDelta(est?.armRightCm, armScale, 24, 58);

  const zoneTargets: ZoneTargetItem[] = [
    {
      key: "abdomenCm",
      label: "Barriga / Abdômen",
      ...abdomenCalc,
      action: mode === "lose" || mode === "recomp" ? "perder" : "manter",
      guidance:
        mode === "lose"
          ? "Reduzir gordura abdominal mantendo o core firme dentro do contorno verde."
          : mode === "gain"
          ? "Manter cintura controlada enquanto ganha massa limpa."
          : "Afinar linha abdominal para destacar a definição muscular.",
    },
    {
      key: "waistCm",
      label: "Cintura",
      ...waistCalc,
      action: mode === "lose" || mode === "recomp" ? "perder" : "manter",
      guidance:
        mode === "lose"
          ? `Buscar relação cintura/altura saudável (~${healthyWaistTarget} cm).`
          : "Preservar cintura estreita para proporção atlética.",
    },
    {
      key: "chestCm",
      label: "Peito / Ombros",
      ...chestCalc,
      action: mode === "gain" || mode === "recomp" ? "ganhar" : "manter",
      guidance:
        mode === "gain"
          ? "Expandir dorsais, ombros e peitoral até o contorno verde externo."
          : "Preservar massa magra superior e postura aberta (ombros alinhados).",
    },
    {
      key: "hipCm",
      label: "Quadril / Glúteos",
      ...hipCalc,
      action:
        mode === "gain"
          ? "ganhar"
          : mode === "lose" && !isFemale
          ? "perder"
          : isFemale && mode === "recomp"
          ? "ganhar"
          : "manter",
      guidance:
        mode === "gain" || (isFemale && mode === "recomp")
          ? "Desenvolver tônus e volume de glúteos com pelve neutra."
          : "Reduzir excesso lateral mantendo firmeza muscular.",
    },
    {
      key: "thighRightCm",
      label: "Pernas / Coxas",
      ...thighCalc,
      action: mode === "gain" || mode === "recomp" ? "ganhar" : "manter",
      guidance:
        mode === "gain"
          ? "Ganhar volume de quadríceps e posteriores acompanhando a sombra verde."
          : "Manter força e definição nas coxas durante a queima de gordura.",
    },
    {
      key: "armRightCm",
      label: "Braços",
      ...armCalc,
      action: mode === "gain" || mode === "recomp" ? "ganhar" : "manter",
      guidance:
        mode === "gain"
          ? "Aumentar volume de bíceps e tríceps com simetria entre os lados."
          : "Manter tônus e firmeza dos braços durante a definição.",
    },
  ];

  const modeLabel =
    mode === "lose"
      ? "Reduzir Peso & Medidas"
      : mode === "gain"
      ? "Ganhar Massa Muscular"
      : "Definição & Recomposição";

  const signedDelta =
    weightDeltaKg > 0 ? `+${weightDeltaKg.toFixed(1)}` : weightDeltaKg.toFixed(1);

  const actionHeadline =
    mode === "lose"
      ? `Meta ${safeTarget.toFixed(1)} kg (${signedDelta} kg): a sombra verde mostra o quanto reduzir na barriga/cintura mantendo a postura ereta.`
      : mode === "gain"
      ? `Meta ${safeTarget.toFixed(1)} kg (${signedDelta} kg): a sombra verde externa mostra onde ganhar volume muscular (peito, ombros, glúteos e coxas).`
      : `Meta ${safeTarget.toFixed(1)} kg: a sombra verde guia a postura ideal, cintura mais firme e maior proporção atlética.`;

  const badgeText =
    Math.abs(weightDeltaKg) >= 0.5
      ? `Ideal ${safeTarget.toFixed(1)}kg (${signedDelta}kg)`
      : `Postura & Shape Ideal`;

  const postureCue =
    "Linha verde central: orelha, ombros nivelados, quadril neutro e tornozelos alinhados sem curvatura excessiva.";

  return {
    mode,
    modeLabel,
    actionHeadline,
    weightDeltaKg,
    targetWeightKg: safeTarget,
    currentWeightKg: safeWeight,
    badgeText,
    postureCue,
    zoneScale,
    zoneTargets,
  };
}

/**
 * Generates proportional fallback traces from saved AI measurements
 * if a record has measurements without explicit angle overlay coordinates.
 */
export function buildFallbackTracesForAngle(
  angle: PhotoAngle,
  est?: AiBodyMeasurementsEstimate,
  detectedBounds?: { centerX: number; halfWidth: number } | null
): CircumferenceTraceLine[] {
  if (!est) return [];
  const cx = detectedBounds?.centerX ?? 500;
  const hw = detectedBounds?.halfWidth ?? (angle === "side" ? 135 : 185);
  const mk = (
    key: CircumferenceKey,
    label: string,
    cm: number,
    leftRatio: number,
    rightRatio: number,
    y: number
  ): CircumferenceTraceLine => ({
    key,
    label,
    cm,
    x1: clamp(Math.round(cx - hw * leftRatio), 30, 930),
    x2: clamp(Math.round(cx + hw * rightRatio), 70, 970),
    y,
  });

  if (angle === "front") {
    return [
      mk("neckCm", "Pescoço", est.neckCm, 0.34, 0.34, 215),
      mk("chestCm", "Peito", est.chestCm, 1.0, 1.0, 315),
      mk("waistCm", "Cintura", est.waistCm, 0.86, 0.86, 425),
      mk("abdomenCm", "Barriga", est.abdomenCm, 0.92, 0.92, 485),
      mk("hipCm", "Quadril", est.hipCm, 0.98, 0.98, 558),
      {
        key: "thighRightCm",
        label: "Coxa D",
        cm: est.thighRightCm,
        x1: clamp(Math.round(cx - hw * 0.92), 30, 920),
        x2: clamp(Math.round(cx - hw * 0.08), 60, 940),
        y: 675,
      },
      {
        key: "thighLeftCm",
        label: "Coxa E",
        cm: est.thighLeftCm,
        x1: clamp(Math.round(cx + hw * 0.08), 50, 940),
        x2: clamp(Math.round(cx + hw * 0.92), 80, 970),
        y: 675,
      },
      {
        key: "calfCm",
        label: "Panturrilha",
        cm: est.calfCm,
        x1: clamp(Math.round(cx + hw * 0.14), 50, 940),
        x2: clamp(Math.round(cx + hw * 0.68), 80, 970),
        y: 830,
      },
    ];
  }
  if (angle === "side") {
    return [
      mk("chestCm", "Peito", est.chestCm, 0.95, 0.85, 318),
      mk("waistCm", "Cintura", est.waistCm, 0.9, 0.82, 428),
      mk("abdomenCm", "Barriga", est.abdomenCm, 1.04, 0.82, 488),
      mk("hipCm", "Quadril", est.hipCm, 0.85, 0.95, 560),
      mk("thighRightCm", "Coxa", est.thighRightCm, 0.72, 0.72, 678),
      mk("calfCm", "Panturrilha", est.calfCm, 0.48, 0.54, 832),
    ];
  }
  return [
    mk("chestCm", "Dorsal", est.chestCm, 1.0, 1.0, 315),
    mk("waistCm", "Cintura", est.waistCm, 0.86, 0.86, 430),
    mk("hipCm", "Glúteos", est.hipCm, 0.98, 0.98, 558),
    {
      key: "thighRightCm",
      label: "Coxa D",
      cm: est.thighRightCm,
      x1: clamp(Math.round(cx - hw * 0.92), 30, 920),
      x2: clamp(Math.round(cx - hw * 0.08), 60, 940),
      y: 675,
    },
    {
      key: "thighLeftCm",
      label: "Coxa E",
      cm: est.thighLeftCm,
      x1: clamp(Math.round(cx + hw * 0.08), 50, 940),
      x2: clamp(Math.round(cx + hw * 0.92), 80, 970),
      y: 675,
    },
    {
      key: "calfCm",
      label: "Panturrilha",
      cm: est.calfCm,
      x1: clamp(Math.round(cx + hw * 0.14), 50, 940),
      x2: clamp(Math.round(cx + hw * 0.68), 80, 970),
      y: 830,
    },
  ];
}

interface IdealGeometry {
  cx: number;
  silhouettePath: string;
  postureLine: { x: number; y1: number; y2: number };
  shoulderBar: { x1: number; x2: number; y: number };
  hipBar: { x1: number; x2: number; y: number };
  postureNodes: { x: number; y: number; label: string }[];
  directionCues: {
    x: number;
    y: number;
    dir: "in-left" | "in-right" | "out-left" | "out-right";
  }[];
  badgeText: string;
  mode: IdealGoalMode;
}

function buildSmoothChain(pts: [number, number][]): string {
  let seg = "";
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    const midY = (y0 + y1) / 2;
    seg += ` C ${x0.toFixed(1)} ${midY.toFixed(1)}, ${x1.toFixed(1)} ${midY.toFixed(
      1
    )}, ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }
  return seg;
}

function medianOf(values: number[], fallback: number): number {
  if (!values.length) return fallback;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function inferSideFacing(
  byKey: Map<CircumferenceKey, CircumferenceTraceLine>,
  explicit?: "left" | "right"
): "left" | "right" {
  if (explicit === "left" || explicit === "right") return explicit;
  const abd = byKey.get("abdomenCm");
  const hip = byKey.get("hipCm");
  const chest = byKey.get("chestCm");
  if (abd && hip) {
    // If abdomen's left edge extends further left than hip's left edge, belly faces LEFT
    const leftDiff = hip.x1 - abd.x1;
    const rightDiff = abd.x2 - hip.x2;
    if (Math.abs(leftDiff - rightDiff) >= 6) {
      return leftDiff >= rightDiff ? "left" : "right";
    }
  }
  if (chest && hip) {
    const chestMid = (chest.x1 + chest.x2) / 2;
    const hipMid = (hip.x1 + hip.x2) / 2;
    if (Math.abs(chestMid - hipMid) >= 6) {
      return chestMid <= hipMid ? "left" : "right";
    }
  }
  return "left";
}

function buildIdealGeometry(
  traces: CircumferenceTraceLine[],
  config: IdealBodyOverlayConfig,
  vbW: number,
  vbH: number
): IdealGeometry {
  const target = computeIdealBodyTarget({
    currentWeightKg: config.currentWeightKg,
    targetWeightKg: config.targetWeightKg,
    heightCm: config.heightCm,
    sex: config.sex,
    primaryGoal: config.primaryGoal,
  });

  const byKey = new Map<CircumferenceKey, CircumferenceTraceLine>();
  for (const t of traces) {
    byKey.set(t.key, t);
  }

  const isSide = config.angle === "side";

  // 1. Robust median centerline (immune to a single noisy trace bleeding into a bright window or wall)
  const coreKeys: CircumferenceKey[] = [
    "waistCm",
    "abdomenCm",
    "hipCm",
    "chestCm",
    "neckCm",
  ];
  const centerSamples: number[] = [];
  const halfWidthSamples: number[] = [];
  for (const k of coreKeys) {
    const tr = byKey.get(k);
    if (!tr) continue;
    const midPx = ((tr.x1 + tr.x2) / 2 / 1000) * vbW;
    const halfPx = ((tr.x2 - tr.x1) / 2 / 1000) * vbW;
    centerSamples.push(midPx);
    if (k !== "neckCm" && halfPx > 28) {
      halfWidthSamples.push(halfPx);
    }
  }

  const cx = clamp(
    medianOf(centerSamples, vbW * 0.5),
    vbW * 0.2,
    vbW * 0.8
  );

  // Reference torso half-width clamped to realistic human full-body portrait proportions
  const refTorsoHalfW = clamp(
    medianOf(halfWidthSamples, isSide ? vbW * 0.125 : vbW * 0.168),
    isSide ? vbW * 0.088 : vbW * 0.12,
    isSide ? vbW * 0.18 : vbW * 0.225
  );

  const getBand = (
    key: CircumferenceKey,
    fallbackYNorm: number,
    fallbackHalfRatio: number
  ) => {
    const tr = byKey.get(key);
    if (tr) {
      const sy = (tr.y / 1000) * vbH;
      const lx = (tr.x1 / 1000) * vbW;
      const rx = (tr.x2 / 1000) * vbW;
      const bandCx = (lx + rx) / 2;
      const halfW = Math.max(24, (rx - lx) / 2);
      return { y: sy, lx, rx, cx: bandCx, halfW, fromTrace: true };
    }
    const halfW = refTorsoHalfW * fallbackHalfRatio;
    return {
      y: fallbackYNorm * vbH,
      lx: cx - halfW,
      rx: cx + halfW,
      cx,
      halfW,
      fromTrace: false,
    };
  };

  // Clamp individual noisy trace widths cleanly around the robust torso reference
  const safeHalfW = (
    band: { halfW: number; fromTrace: boolean },
    minRatio: number,
    maxRatio: number,
    defaultRatio: number
  ) => {
    if (!band.fromTrace) return refTorsoHalfW * defaultRatio;
    return clamp(band.halfW, refTorsoHalfW * minRatio, refTorsoHalfW * maxRatio);
  };

  const chest = getBand("chestCm", 0.31, 1.04);
  const neck = getBand(
    "neckCm",
    Math.max(0.16, chest.y / vbH - 0.105),
    0.34
  );
  const waist = getBand(
    "waistCm",
    Math.min(0.48, chest.y / vbH + 0.11),
    0.92
  );
  const abdomen = getBand(
    "abdomenCm",
    Math.min(0.55, waist.y / vbH + 0.055),
    0.96
  );
  const hip = getBand(
    "hipCm",
    Math.min(0.63, abdomen.y / vbH + 0.068),
    1.0
  );

  const thighR = byKey.get("thighRightCm");
  const thighL = byKey.get("thighLeftCm");
  const thighY =
    !isSide && thighR && thighL
      ? (((thighR.y + thighL.y) / 2) / 1000) * vbH
      : thighR
      ? (thighR.y / 1000) * vbH
      : thighL
      ? (thighL.y / 1000) * vbH
      : Math.min(vbH * 0.74, hip.y + vbH * 0.115);

  const sideThighBand = thighR
    ? getBand("thighRightCm", Math.min(0.74, hip.y / vbH + 0.12), 0.78)
    : getBand("thighLeftCm", Math.min(0.74, hip.y / vbH + 0.12), 0.78);

  const calfBand = getBand(
    "calfCm",
    Math.min(0.87, thighY / vbH + 0.145),
    0.52
  );

  const s = target.zoneScale;

  // Monotonic anatomical vertical landmarks anchored to the real photo
  const yHead = clamp(neck.y - vbH * 0.085, vbH * 0.05, vbH * 0.24);
  const yNeck = clamp(neck.y, yHead + 26, vbH * 0.3);
  const yTrap = clamp(yNeck + (chest.y - yNeck) * 0.28, yNeck + 10, chest.y - 22);
  const yShoulder = clamp(
    yNeck + (chest.y - yNeck) * 0.56,
    yTrap + 10,
    chest.y - 10
  );
  const yChest = Math.max(yShoulder + 14, chest.y);
  const yWaist = Math.max(yChest + 24, waist.y);
  const yAbdomen = Math.max(yWaist + 18, abdomen.y);
  const yHip = Math.max(yAbdomen + 20, hip.y);
  const yThigh = Math.max(yHip + 34, thighY);
  const yCrotch = yHip + (yThigh - yHip) * 0.44;
  const yCalf = clamp(
    Math.max(yThigh + 48, calfBand.y),
    yThigh + 48,
    vbH * 0.915
  );
  const yKnee = yThigh + (yCalf - yThigh) * 0.52;
  const yAnkle = clamp(yCalf + vbH * 0.068, yCalf + 20, vbH * 0.972);

  let silhouettePath = "";
  let shoulderBar = { x1: cx - 100, x2: cx + 100, y: yShoulder };
  let hipBar = { x1: cx - 90, x2: cx + 90, y: yHip };
  const directionCues: IdealGeometry["directionCues"] = [];

  if (!isSide) {
    // 100% SYMMETRIC ANATOMICAL FRONT / BACK SILHOUETTE anchored strictly on vertical spine cx
    // Immune to background glare, stray trace endpoints, or lopsided wings
    const isMale = config.sex === "M";

    const rawNeck = safeHalfW(neck, 0.28, 0.4, 0.33);
    const rawChest = safeHalfW(chest, 0.88, 1.12, 1.03);
    const rawWaist = safeHalfW(waist, 0.74, 1.04, 0.92);
    const rawAbdomen = safeHalfW(abdomen, 0.76, 1.08, 0.96);
    const rawHip = safeHalfW(hip, 0.84, 1.08, 0.98);

    const wNeck = clamp(rawNeck * s.neck, 26, refTorsoHalfW * 0.42);
    const wTrap = clamp(wNeck * 1.48, wNeck + 14, refTorsoHalfW * 0.66);
    const wChest = clamp(rawChest * s.chest, 62, refTorsoHalfW * 1.16);
    const wShoulder = clamp(
      wChest * (isMale ? 1.09 : 1.02),
      wChest + 6,
      refTorsoHalfW * 1.24
    );

    // Target waist & abdomen reflect the exact target weight smoothly and athletically
    const rawTargetWaist = rawWaist * s.waist;
    const wWaist = clamp(
      target.mode === "lose"
        ? Math.min(rawTargetWaist, wChest * (isMale ? 0.88 : 0.8))
        : rawTargetWaist,
      46,
      wChest * 0.96
    );
    const rawTargetAbdomen = rawAbdomen * s.abdomen;
    const wHip = clamp(
      rawHip * s.hip,
      Math.max(58, wWaist * 1.03),
      refTorsoHalfW * 1.14
    );
    const wAbdomen = clamp(
      target.mode === "lose"
        ? Math.min(rawTargetAbdomen, (wWaist + wHip) * 0.505)
        : rawTargetAbdomen,
      wWaist * 0.97,
      Math.max(wWaist, wHip) * 1.02
    );

    // Measure symmetric dual-leg stance from valid inner thigh traces (clamped to anatomically natural hip proportions)
    const stanceSamples: number[] = [];
    const thighHalfSamples: number[] = [];
    for (const tr of [thighR, thighL]) {
      if (!tr) continue;
      const lx = (tr.x1 / 1000) * vbW;
      const rx = (tr.x2 / 1000) * vbW;
      const mid = (lx + rx) / 2;
      const half = (rx - lx) / 2;
      const distFromCx = Math.abs(mid - cx);
      if (distFromCx >= wHip * 0.25 && distFromCx <= wHip * 0.82) {
        stanceSamples.push(distFromCx);
      }
      if (half >= wHip * 0.22 && half <= wHip * 0.56) {
        thighHalfSamples.push(half);
      }
    }

    const legOffset = clamp(
      medianOf(stanceSamples, wHip * 0.5),
      wHip * 0.44,
      wHip * 0.56
    );
    const baseThighHalf = clamp(
      medianOf(thighHalfSamples, wHip * 0.42),
      wHip * 0.34,
      wHip * 0.46
    );

    const thighHalfW = clamp(
      baseThighHalf * s.thigh,
      24,
      Math.max(28, legOffset - 7)
    );
    const kneeHalfW = clamp(thighHalfW * 0.74, 19, thighHalfW * 0.82);
    const calfHalfW = clamp(thighHalfW * 0.76 * s.calf, 19, thighHalfW * 0.84);
    const ankleHalfW = clamp(calfHalfW * 0.58, 13, calfHalfW * 0.72);

    const leftLegCx = cx - legOffset;
    const rightLegCx = cx + legOffset;
    const innerThighGap = Math.max(8, legOffset - thighHalfW);

    const rightLegOuter: [number, number][] = [
      [cx + wNeck, yNeck],
      [cx + wTrap, yTrap],
      [cx + wShoulder, yShoulder],
      [cx + wChest, yChest],
      [cx + wWaist, yWaist],
      [cx + wAbdomen, yAbdomen],
      [cx + wHip, yHip],
      [rightLegCx + thighHalfW, yThigh],
      [rightLegCx + kneeHalfW, yKnee],
      [rightLegCx + calfHalfW, yCalf],
      [rightLegCx + ankleHalfW, yAnkle],
    ];

    const rightLegInnerUp: [number, number][] = [
      [rightLegCx - ankleHalfW, yAnkle],
      [rightLegCx - calfHalfW, yCalf],
      [rightLegCx - kneeHalfW, yKnee],
      [cx + innerThighGap, yThigh],
      [cx, yCrotch],
    ];

    const leftLegInnerDown: [number, number][] = [
      [cx, yCrotch],
      [cx - innerThighGap, yThigh],
      [leftLegCx + kneeHalfW, yKnee],
      [leftLegCx + calfHalfW, yCalf],
      [leftLegCx + ankleHalfW, yAnkle],
    ];

    const leftLegOuterUp: [number, number][] = [
      [leftLegCx - ankleHalfW, yAnkle],
      [leftLegCx - calfHalfW, yCalf],
      [leftLegCx - kneeHalfW, yKnee],
      [leftLegCx - thighHalfW, yThigh],
      [cx - wHip, yHip],
      [cx - wAbdomen, yAbdomen],
      [cx - wWaist, yWaist],
      [cx - wChest, yChest],
      [cx - wShoulder, yShoulder],
      [cx - wTrap, yTrap],
      [cx - wNeck, yNeck],
    ];

    shoulderBar = {
      x1: cx - wShoulder,
      x2: cx + wShoulder,
      y: yShoulder,
    };
    hipBar = { x1: cx - wHip, x2: cx + wHip, y: yHip };

    silhouettePath =
      `M ${(cx - wNeck).toFixed(1)} ${yNeck.toFixed(1)} ` +
      `Q ${cx.toFixed(1)} ${(yNeck - 16).toFixed(1)} ${(cx + wNeck).toFixed(
        1
      )} ${yNeck.toFixed(1)}` +
      buildSmoothChain(rightLegOuter) +
      ` Q ${rightLegCx.toFixed(1)} ${(yAnkle + 12).toFixed(1)} ${(
        rightLegCx - ankleHalfW
      ).toFixed(1)} ${yAnkle.toFixed(1)}` +
      buildSmoothChain(rightLegInnerUp) +
      buildSmoothChain(leftLegInnerDown) +
      ` Q ${leftLegCx.toFixed(1)} ${(yAnkle + 12).toFixed(1)} ${(
        leftLegCx - ankleHalfW
      ).toFixed(1)} ${yAnkle.toFixed(1)}` +
      buildSmoothChain(leftLegOuterUp) +
      " Z";

    if (target.mode === "lose") {
      directionCues.push(
        { x: cx - wWaist - 16, y: yWaist, dir: "in-right" },
        { x: cx + wWaist + 16, y: yWaist, dir: "in-left" },
        { x: cx - wAbdomen - 16, y: yAbdomen, dir: "in-right" },
        { x: cx + wAbdomen + 16, y: yAbdomen, dir: "in-left" }
      );
    } else if (target.mode === "gain") {
      directionCues.push(
        { x: cx - wChest - 10, y: yChest, dir: "out-left" },
        { x: cx + wChest + 10, y: yChest, dir: "out-right" },
        { x: leftLegCx - thighHalfW - 10, y: yThigh, dir: "out-left" },
        { x: rightLegCx + thighHalfW + 10, y: yThigh, dir: "out-right" }
      );
    } else {
      directionCues.push(
        { x: cx - wWaist - 14, y: yWaist, dir: "in-right" },
        { x: cx + wWaist + 14, y: yWaist, dir: "in-left" }
      );
    }
  } else {
    // 100% ERECT, ANATOMICALLY PROPORTIONED SIDE PROFILE SILHOUETTE
    // Locks the back spine line onto the person's real erect back & sculpts the front abdomen strictly to the target weight
    const facing = inferSideFacing(byKey, config.sideFacing);
    const dir = facing === "left" ? -1 : 1; // -1 = belly/chest faces LEFT; +1 = belly/chest faces RIGHT
    const isFemale = config.sex === "F";

    // Robust anchor for the person's real back edge (immune to stray pixels on any single row)
    const backAnchorSamples: number[] = [];
    for (const band of [chest, waist, hip]) {
      if (!band.fromTrace) continue;
      const edge = dir === -1 ? band.rx : band.lx;
      if (Math.abs(edge - cx) <= refTorsoHalfW * 1.35) {
        backAnchorSamples.push(edge);
      }
    }
    const baseBackX = clamp(
      medianOf(backAnchorSamples, cx - dir * refTorsoHalfW * 0.82),
      vbW * 0.14,
      vbW * 0.86
    );
    // Keep spine center aligned neatly between baseBackX and cx
    const spineRef = baseBackX;

    // Clamped real torso depths for smooth anatomical scaling
    const dNeck = safeHalfW(neck, 0.42, 0.62, 0.5) * 1.42 * s.neck;
    const dChest = safeHalfW(chest, 0.84, 1.15, 0.98) * 1.92 * s.chest;
    const rawWaistDepth = safeHalfW(waist, 0.78, 1.15, 0.94) * 1.88 * s.waist;
    const rawAbdDepth = safeHalfW(abdomen, 0.82, 1.24, 1.02) * 1.92 * s.abdomen;
    const dWaist =
      target.mode === "lose"
        ? Math.min(rawWaistDepth, dChest * 0.86)
        : clamp(rawWaistDepth, dChest * 0.72, dChest * 1.02);
    const dAbdomen =
      target.mode === "lose"
        ? Math.min(rawAbdDepth, dChest * 0.88)
        : clamp(rawAbdDepth, dWaist * 0.94, dChest * 1.04);
    const dHip = clamp(
      safeHalfW(hip, 0.82, 1.15, 0.98) * 1.86 * s.hip,
      dWaist * 0.98,
      dChest * (isFemale ? 1.14 : 1.04)
    );
    const dThigh = clamp(
      safeHalfW(sideThighBand, 0.56, 0.88, 0.72) * 1.78 * s.thigh,
      dHip * 0.58,
      dHip * 0.82
    );
    const dKnee = clamp(dThigh * 0.68, 36, dThigh * 0.78);
    const dCalf = clamp(
      safeHalfW(calfBand, 0.36, 0.64, 0.5) * 1.56 * s.calf,
      dKnee * 0.88,
      dThigh * 0.74
    );
    const dAnkle = clamp(dCalf * 0.58, 24, dCalf * 0.7);

    // Natural erect anatomical back S-curve offsets (relative to spineRef; -dir moves toward back)
    const backNeckX = spineRef + dir * (dChest * 0.24);
    const backShoulderX = spineRef + dir * (dChest * 0.04);
    const backChestX = spineRef - dir * (dChest * 0.02);
    const backWaistX = spineRef + dir * (dChest * 0.08); // neutral lumbar lordosis
    const backAbdX = spineRef + dir * (dChest * 0.05);
    const backHipX = spineRef - dir * (dHip * (isFemale ? 0.1 : 0.06)); // sculpted glute contour
    const backThighX = spineRef + dir * (dHip * 0.09);
    const backKneeX = spineRef + dir * (dHip * 0.18);
    const backCalfX = spineRef + dir * (dHip * 0.11);
    const backAnkleX = spineRef + dir * (dHip * 0.22);

    const frontNeckX = backNeckX + dir * dNeck;
    const frontShoulderX = backShoulderX + dir * (dChest * 0.86);
    const frontChestX = backChestX + dir * dChest;
    const frontWaistX = backWaistX + dir * dWaist;
    const frontAbdX = backAbdX + dir * dAbdomen;
    const frontHipX = backHipX + dir * dHip;
    const frontThighX = backThighX + dir * dThigh;
    const frontKneeX = backKneeX + dir * dKnee;
    const frontCalfX = backCalfX + dir * dCalf;
    const frontAnkleX = backAnkleX + dir * dAnkle;

    shoulderBar = {
      x1: Math.min(frontShoulderX, backShoulderX),
      x2: Math.max(frontShoulderX, backShoulderX),
      y: yShoulder,
    };
    hipBar = {
      x1: Math.min(frontHipX, backHipX),
      x2: Math.max(frontHipX, backHipX),
      y: yHip,
    };

    const frontPts: [number, number][] = [
      [frontNeckX, yNeck],
      [frontShoulderX, yShoulder],
      [frontChestX, yChest],
      [frontWaistX, yWaist],
      [frontAbdX, yAbdomen],
      [frontHipX, yHip],
      [frontThighX, yThigh],
      [frontKneeX, yKnee],
      [frontCalfX, yCalf],
      [frontAnkleX, yAnkle],
    ];
    const backPts: [number, number][] = [
      [backAnkleX, yAnkle],
      [backCalfX, yCalf],
      [backKneeX, yKnee],
      [backThighX, yThigh],
      [backHipX, yHip],
      [backAbdX, yAbdomen],
      [backWaistX, yWaist],
      [backChestX, yChest],
      [backShoulderX, yShoulder],
      [backNeckX, yNeck],
    ];

    silhouettePath =
      `M ${backNeckX.toFixed(1)} ${yNeck.toFixed(1)} ` +
      `Q ${((backNeckX + frontNeckX) / 2).toFixed(1)} ${(yNeck - 16).toFixed(
        1
      )} ${frontNeckX.toFixed(1)} ${yNeck.toFixed(1)}` +
      buildSmoothChain(frontPts) +
      ` Q ${((frontAnkleX + backAnkleX) / 2).toFixed(1)} ${(
        yAnkle + 12
      ).toFixed(1)} ${backAnkleX.toFixed(1)} ${yAnkle.toFixed(1)}` +
      buildSmoothChain(backPts) +
      " Z";

    if (target.mode === "lose" || target.mode === "recomp") {
      directionCues.push(
        {
          x: frontWaistX + dir * 20,
          y: yWaist,
          dir: dir === -1 ? "in-right" : "in-left",
        },
        {
          x: frontAbdX + dir * 20,
          y: yAbdomen,
          dir: dir === -1 ? "in-right" : "in-left",
        }
      );
    } else {
      directionCues.push(
        {
          x: frontChestX + dir * 14,
          y: yChest,
          dir: dir === -1 ? "out-left" : "out-right",
        },
        {
          x: backHipX - dir * 14,
          y: yHip,
          dir: dir === -1 ? "out-right" : "out-left",
        }
      );
    }
  }

  const postureX = isSide
    ? (shoulderBar.x1 + shoulderBar.x2 + hipBar.x1 + hipBar.x2) / 4
    : cx;

  const postureNodes = isSide
    ? [
        { x: postureX, y: yHead, label: "Cabeça" },
        { x: postureX, y: yShoulder, label: "Ombro" },
        { x: postureX, y: yHip, label: "Quadril" },
        { x: postureX, y: yAnkle, label: "Base" },
      ]
    : [
        { x: postureX, y: yShoulder, label: "Ombros" },
        { x: postureX, y: yWaist, label: "Core" },
        { x: postureX, y: yHip, label: "Pelve" },
      ];

  return {
    cx: postureX,
    silhouettePath,
    postureLine: { x: postureX, y1: yHead, y2: yAnkle },
    shoulderBar,
    hipBar,
    postureNodes,
    directionCues,
    badgeText: target.badgeText,
    mode: target.mode,
  };
}

interface PositionedTrace {
  trace: CircumferenceTraceLine;
  color: string;
  sx1: number;
  sx2: number;
  sy: number;
  midX: number;
  spanW: number;
  arcDepth: number;
  labelSide: "left" | "right";
  labelX: number;
  labelY: number;
  anchorX: number;
}

function computeTraceLayout(
  traces: CircumferenceTraceLine[],
  vbW: number,
  vbH: number,
  compact: boolean
): PositionedTrace[] {
  if (!traces.length) return [];

  const sorted = [...traces].sort((a, b) => a.y - b.y);
  const badgeH = compact ? 38 : 34;
  const minGapY = compact ? 44 : 40;
  const edgePad = compact ? 16 : 22;
  const topSafeY = compact ? 74 : 68;

  let lastLeftY = topSafeY - minGapY;
  let lastRightY = topSafeY - minGapY;

  return sorted.map((trace, idx) => {
    const sx1 = (trace.x1 / 1000) * vbW;
    const sx2 = (trace.x2 / 1000) * vbW;
    const sy = (trace.y / 1000) * vbH;
    const midX = (sx1 + sx2) / 2;
    const spanW = Math.max(20, sx2 - sx1);
    const arcDepth = Math.min(28, Math.max(8, spanW * 0.12));

    let labelSide: "left" | "right";
    if (trace.key === "armRightCm" || trace.key === "thighRightCm") {
      labelSide = "left";
    } else if (trace.key === "armLeftCm" || trace.key === "thighLeftCm") {
      labelSide = "right";
    } else {
      const spaceLeft = sx1;
      const spaceRight = vbW - sx2;
      if (Math.abs(spaceLeft - spaceRight) > 90) {
        labelSide = spaceRight >= spaceLeft ? "right" : "left";
      } else {
        labelSide = idx % 2 === 0 ? "right" : "left";
      }
    }

    let labelY = Math.max(topSafeY, sy);
    if (labelSide === "left") {
      if (labelY - lastLeftY < minGapY) {
        labelY = lastLeftY + minGapY;
      }
      labelY = Math.min(vbH - badgeH * 0.8, Math.max(topSafeY, labelY));
      lastLeftY = labelY;
    } else {
      if (labelY - lastRightY < minGapY) {
        labelY = lastRightY + minGapY;
      }
      labelY = Math.min(vbH - badgeH * 0.8, Math.max(topSafeY, labelY));
      lastRightY = labelY;
    }

    const labelX = labelSide === "left" ? edgePad : vbW - edgePad;
    const anchorX = labelSide === "left" ? sx1 : sx2;

    return {
      trace,
      color: getCircumferenceColor(trace.key),
      sx1,
      sx2,
      sy,
      midX,
      spanW,
      arcDepth,
      labelSide,
      labelX,
      labelY,
      anchorX,
    };
  });
}

function renderChevronPath(
  x: number,
  y: number,
  dir: "in-left" | "in-right" | "out-left" | "out-right",
  size = 13
): string {
  const pointingRight = dir === "in-right" || dir === "out-right";
  const sign = pointingRight ? 1 : -1;
  return `M ${(x - sign * size * 0.6).toFixed(1)} ${(y - size * 0.65).toFixed(
    1
  )} L ${(x + sign * size * 0.5).toFixed(1)} ${y.toFixed(1)} L ${(
    x -
    sign * size * 0.6
  ).toFixed(1)} ${(y + size * 0.65).toFixed(1)}`;
}

interface AnnotatedProgressPhotoProps {
  src: string;
  alt: string;
  traces?: CircumferenceTraceLine[];
  usingFallbackTraces?: boolean;
  showTraces: boolean;
  idealConfig?: IdealBodyOverlayConfig;
  highlightedKey?: CircumferenceKey | null;
  onSelectTrace?: (key: CircumferenceKey) => void;
  onImageClick?: () => void;
  compact?: boolean;
  className?: string;
}

export const AnnotatedProgressPhoto: React.FC<AnnotatedProgressPhotoProps> = ({
  src,
  alt,
  traces = [],
  usingFallbackTraces = false,
  showTraces,
  idealConfig,
  highlightedKey = null,
  onSelectTrace,
  onImageClick,
  compact = false,
  className = "",
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const gradientId = useMemo(
    () => `ideal_green_grad_${Math.random().toString(36).slice(2, 8)}`,
    []
  );

  const [containerSize, setContainerSize] = useState<{ w: number; h: number }>({
    w: 0,
    h: 0,
  });
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({
    w: 750,
    h: 1000,
  });
  const [autoDetectedBody, setAutoDetectedBody] =
    useState<DetectedHorizontalBody | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setContainerSize({
          w: Math.round(rect.width),
          h: Math.round(rect.height),
        });
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const angle: PhotoAngle = idealConfig?.angle ?? "front";

  const syncFromImageElement = (img: HTMLImageElement | null) => {
    if (!img || img.naturalWidth <= 0 || img.naturalHeight <= 0) return;
    setNaturalSize({
      w: img.naturalWidth,
      h: img.naturalHeight,
    });

    // Always snap horizontal circumference traces directly onto the real pixel body contour of the photo
    const needsPixelMeasurement = traces.length > 0;
    const needsSideFacing = angle === "side" && !idealConfig?.sideFacing;

    if (needsPixelMeasurement || needsSideFacing) {
      const detected = detectHorizontalBodyFromImage(
        img,
        traces,
        angle,
        needsPixelMeasurement
      );
      setAutoDetectedBody(detected);
    } else {
      setAutoDetectedBody(null);
    }
  };

  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
      syncFromImageElement(img);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, usingFallbackTraces, angle, traces.length]);

  // Snap every horizontal circumference trace directly onto the real detected body edges of the photo
  const effectiveTraces = useMemo(() => {
    if (!traces.length) return [];
    if (
      autoDetectedBody &&
      autoDetectedBody.traces.length === traces.length
    ) {
      return autoDetectedBody.traces;
    }
    return traces;
  }, [traces, autoDetectedBody]);

  const resolvedIdealConfig = useMemo<IdealBodyOverlayConfig | undefined>(() => {
    if (!idealConfig) return undefined;
    if (
      idealConfig.angle === "side" &&
      !idealConfig.sideFacing &&
      autoDetectedBody?.sideFacing
    ) {
      return {
        ...idealConfig,
        sideFacing: autoDetectedBody.sideFacing,
      };
    }
    return idealConfig;
  }, [idealConfig, autoDetectedBody?.sideFacing]);

  const fittedBox = useMemo(() => {
    if (
      containerSize.w <= 0 ||
      containerSize.h <= 0 ||
      naturalSize.w <= 0 ||
      naturalSize.h <= 0
    ) {
      return null;
    }
    const scale = Math.min(
      containerSize.w / naturalSize.w,
      containerSize.h / naturalSize.h
    );
    return {
      width: Math.max(1, Math.round(naturalSize.w * scale)),
      height: Math.max(1, Math.round(naturalSize.h * scale)),
    };
  }, [containerSize, naturalSize]);

  const vbW = 1000;
  const vbH = useMemo(() => {
    if (naturalSize.w <= 0 || naturalSize.h <= 0) return 1333;
    return Math.max(
      400,
      Math.min(2500, Math.round((naturalSize.h / naturalSize.w) * vbW))
    );
  }, [naturalSize]);

  const layout = useMemo(
    () => (showTraces ? computeTraceLayout(effectiveTraces, vbW, vbH, compact) : []),
    [showTraces, effectiveTraces, vbW, vbH, compact]
  );

  const idealGeo = useMemo(() => {
    if (!resolvedIdealConfig?.showIdealShadow) return null;
    return buildIdealGeometry(effectiveTraces, resolvedIdealConfig, vbW, vbH);
  }, [effectiveTraces, resolvedIdealConfig, vbW, vbH]);

  const hasVisibleTraces = showTraces && layout.length > 0;
  const hasAnyOverlay = hasVisibleTraces || Boolean(idealGeo);

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full flex items-center justify-center bg-[#0B0B0D] overflow-hidden select-none ${className}`}
    >
      <div
        style={
          fittedBox
            ? { width: `${fittedBox.width}px`, height: `${fittedBox.height}px` }
            : undefined
        }
        className={`relative ${
          fittedBox ? "" : "w-full h-full"
        } flex items-center justify-center`}
      >
        <img
          ref={imgRef}
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          onLoad={(e) => syncFromImageElement(e.currentTarget)}
          onClick={onImageClick}
          className={`block w-full h-full ${
            fittedBox ? "object-fill" : "object-contain"
          } ${onImageClick ? "cursor-pointer" : ""}`}
        />

        {hasAnyOverlay && (
          <svg
            viewBox={`0 0 ${vbW} ${vbH}`}
            preserveAspectRatio="none"
            aria-label="Sombra fixa de meta de peso em verde e traços horizontais de medida sobre a foto"
            className="absolute inset-0 z-10 w-full h-full pointer-events-none"
          >
            <defs>
              <linearGradient id={gradientId} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#22C55E" stopOpacity="0.26" />
                <stop offset="50%" stopColor="#10B981" stopOpacity="0.18" />
                <stop offset="100%" stopColor="#10B981" stopOpacity="0.11" />
              </linearGradient>
            </defs>

            {/* LAYER 1: Fixed Target-Weight Green Ideal Silhouette Shadow */}
            {idealGeo && (
              <g aria-label="Sombra verde fixa da meta de peso e postura ideal">
                <path
                  d={idealGeo.silhouettePath}
                  fill={`url(#${gradientId})`}
                  stroke="rgba(5, 46, 22, 0.75)"
                  strokeWidth={compact ? 10 : 8}
                  strokeLinejoin="round"
                />

                <path
                  d={idealGeo.silhouettePath}
                  fill="none"
                  stroke="#22C55E"
                  strokeWidth={compact ? 5 : 3.8}
                  strokeDasharray="16 10"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                {/* Ideal Posture Plumb Line */}
                <line
                  x1={idealGeo.postureLine.x}
                  y1={idealGeo.postureLine.y1}
                  x2={idealGeo.postureLine.x}
                  y2={idealGeo.postureLine.y2}
                  stroke="rgba(5, 46, 22, 0.65)"
                  strokeWidth={compact ? 6 : 4.5}
                />
                <line
                  x1={idealGeo.postureLine.x}
                  y1={idealGeo.postureLine.y1}
                  x2={idealGeo.postureLine.x}
                  y2={idealGeo.postureLine.y2}
                  stroke="#34D399"
                  strokeWidth={compact ? 3 : 2.4}
                  strokeDasharray="10 8"
                />

                {/* Level Shoulders & Pelvis Alignment Guides */}
                <line
                  x1={idealGeo.shoulderBar.x1}
                  y1={idealGeo.shoulderBar.y}
                  x2={idealGeo.shoulderBar.x2}
                  y2={idealGeo.shoulderBar.y}
                  stroke="#34D399"
                  strokeWidth={compact ? 2.8 : 2.2}
                  strokeDasharray="6 6"
                  opacity={0.85}
                />
                <line
                  x1={idealGeo.hipBar.x1}
                  y1={idealGeo.hipBar.y}
                  x2={idealGeo.hipBar.x2}
                  y2={idealGeo.hipBar.y}
                  stroke="#34D399"
                  strokeWidth={compact ? 2.5 : 2}
                  strokeDasharray="6 6"
                  opacity={0.78}
                />

                {/* Posture Alignment Nodes */}
                {idealGeo.postureNodes.map((node, idx) => (
                  <g key={`${node.label}_${idx}`}>
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r={compact ? 9.5 : 7.5}
                      fill="rgba(5, 46, 22, 0.85)"
                    />
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r={compact ? 5.5 : 4.5}
                      fill="#4ADE80"
                    />
                  </g>
                ))}

                {/* Direction Chevrons showing what to lose or gain to hit target weight */}
                {idealGeo.directionCues.map((cue, idx) => (
                  <g key={`cue_${idx}`}>
                    <path
                      d={renderChevronPath(cue.x, cue.y, cue.dir, compact ? 15 : 13)}
                      fill="none"
                      stroke="rgba(5, 46, 22, 0.85)"
                      strokeWidth={compact ? 7.5 : 6.2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d={renderChevronPath(cue.x, cue.y, cue.dir, compact ? 15 : 13)}
                      fill="none"
                      stroke="#4ADE80"
                      strokeWidth={compact ? 4 : 3.2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </g>
                ))}

                {/* Top-left compact green target-weight HUD stamp */}
                {(() => {
                  const fs = compact ? 22 : 19;
                  const txt = idealGeo.badgeText;
                  const boxW = Math.min(
                    vbW - 36,
                    Math.max(190, txt.length * fs * 0.58 + 38)
                  );
                  const boxH = compact ? 38 : 34;
                  const bx = 18;
                  const by = 16;
                  return (
                    <g>
                      <rect
                        x={bx}
                        y={by}
                        width={boxW}
                        height={boxH}
                        rx={10}
                        fill="rgba(5, 46, 22, 0.86)"
                        stroke="#22C55E"
                        strokeWidth={2.2}
                      />
                      <circle
                        cx={bx + 18}
                        cy={by + boxH / 2}
                        r={5}
                        fill="#4ADE80"
                      />
                      <text
                        x={bx + 32}
                        y={by + boxH / 2 + fs * 0.34}
                        textAnchor="start"
                        fill="#FFFFFF"
                        fontSize={fs}
                        fontWeight={700}
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      >
                        {txt}
                      </text>
                    </g>
                  );
                })()}
              </g>
            )}

            {/* LAYER 2: Straight Horizontal AI Measurement Caliper Traces (Real Body Width) */}
            {hasVisibleTraces &&
              layout.map((item) => {
                const isHighlighted = highlightedKey === item.trace.key;
                const isDimmed =
                  highlightedKey !== null &&
                  highlightedKey !== item.trace.key;

                const strokeW = isHighlighted
                  ? compact
                    ? 7.5
                    : 6
                  : compact
                  ? 5
                  : 4.2;
                const tickHalfH = isHighlighted
                  ? compact
                    ? 16
                    : 14
                  : compact
                  ? 13
                  : 11;
                const pinR = isHighlighted
                  ? compact
                    ? 8.5
                    : 7
                  : compact
                  ? 6.2
                  : 5.2;

                const tagText =
                  !compact || isHighlighted
                    ? `${item.trace.label} ${item.trace.cm.toFixed(1)}cm`
                    : `${item.trace.cm.toFixed(0)}cm`;
                const fontSize = compact ? (isHighlighted ? 27 : 24) : 22;
                const charW = fontSize * 0.58;
                const pillW = Math.max(
                  compact ? 82 : 112,
                  tagText.length * charW + 24
                );
                const pillH = compact ? 35 : 32;
                const pillX =
                  item.labelSide === "left"
                    ? item.labelX
                    : item.labelX - pillW;
                const pillY = item.labelY - pillH / 2;
                const leaderEndX =
                  item.labelSide === "left" ? pillX + pillW : pillX;

                return (
                  <g
                    key={item.trace.key}
                    style={{
                      opacity: isDimmed ? 0.24 : 1,
                      transition: "opacity 180ms ease",
                    }}
                  >
                    {/* Straight horizontal caliper bar (dark outline + crisp color) */}
                    <line
                      x1={item.sx1}
                      y1={item.sy}
                      x2={item.sx2}
                      y2={item.sy}
                      stroke="rgba(11, 11, 13, 0.88)"
                      strokeWidth={strokeW + 4.5}
                      strokeLinecap="round"
                    />
                    <line
                      x1={item.sx1}
                      y1={item.sy}
                      x2={item.sx2}
                      y2={item.sy}
                      stroke={item.color}
                      strokeWidth={strokeW}
                      strokeLinecap="round"
                    />

                    {/* Vertical caliper end-ticks marking exact left & right body edges */}
                    <line
                      x1={item.sx1}
                      y1={item.sy - tickHalfH}
                      x2={item.sx1}
                      y2={item.sy + tickHalfH}
                      stroke="rgba(11, 11, 13, 0.88)"
                      strokeWidth={strokeW + 3.5}
                      strokeLinecap="round"
                    />
                    <line
                      x1={item.sx1}
                      y1={item.sy - tickHalfH}
                      x2={item.sx1}
                      y2={item.sy + tickHalfH}
                      stroke={item.color}
                      strokeWidth={strokeW * 0.88}
                      strokeLinecap="round"
                    />

                    <line
                      x1={item.sx2}
                      y1={item.sy - tickHalfH}
                      x2={item.sx2}
                      y2={item.sy + tickHalfH}
                      stroke="rgba(11, 11, 13, 0.88)"
                      strokeWidth={strokeW + 3.5}
                      strokeLinecap="round"
                    />
                    <line
                      x1={item.sx2}
                      y1={item.sy - tickHalfH}
                      x2={item.sx2}
                      y2={item.sy + tickHalfH}
                      stroke={item.color}
                      strokeWidth={strokeW * 0.88}
                      strokeLinecap="round"
                    />

                    {/* Clickable hit target to highlight a circumference */}
                    {onSelectTrace && (
                      <line
                        x1={item.sx1}
                        y1={item.sy}
                        x2={item.sx2}
                        y2={item.sy}
                        stroke="transparent"
                        strokeWidth={34}
                        className="pointer-events-auto cursor-pointer"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectTrace(item.trace.key);
                        }}
                      />
                    )}

                    {/* Left & right edge anchor dots */}
                    <circle
                      cx={item.sx1}
                      cy={item.sy}
                      r={pinR + 2.5}
                      fill="#0B0B0D"
                    />
                    <circle
                      cx={item.sx1}
                      cy={item.sy}
                      r={pinR}
                      fill={item.color}
                    />
                    <circle
                      cx={item.sx2}
                      cy={item.sy}
                      r={pinR + 2.5}
                      fill="#0B0B0D"
                    />
                    <circle
                      cx={item.sx2}
                      cy={item.sy}
                      r={pinR}
                      fill={item.color}
                    />

                    {/* Leader connector */}
                    <line
                      x1={item.anchorX}
                      y1={item.sy}
                      x2={leaderEndX}
                      y2={item.labelY}
                      stroke="rgba(11, 11, 13, 0.75)"
                      strokeWidth={4}
                    />
                    <line
                      x1={item.anchorX}
                      y1={item.sy}
                      x2={leaderEndX}
                      y2={item.labelY}
                      stroke={item.color}
                      strokeWidth={2.2}
                      strokeDasharray="5 4"
                    />

                    {/* Measurement tag box */}
                    <g
                      className={
                        onSelectTrace ? "pointer-events-auto cursor-pointer" : ""
                      }
                      onClick={
                        onSelectTrace
                          ? (e) => {
                              e.stopPropagation();
                              onSelectTrace(item.trace.key);
                            }
                          : undefined
                      }
                    >
                      <rect
                        x={pillX}
                        y={pillY}
                        width={pillW}
                        height={pillH}
                        rx={8}
                        fill="rgba(11, 11, 13, 0.90)"
                        stroke={item.color}
                        strokeWidth={isHighlighted ? 3.2 : 2}
                      />
                      <text
                        x={pillX + pillW / 2}
                        y={item.labelY + fontSize * 0.34}
                        textAnchor="middle"
                        fill="#FFFFFF"
                        fontSize={fontSize}
                        fontWeight={700}
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      >
                        {tagText}
                      </text>
                    </g>
                  </g>
                );
              })}
          </svg>
        )}
      </div>
    </div>
  );
};

/**
 * Renders the progress photo + green ideal weight/posture shadow + circumference traces + footer stamp
 * onto an offscreen canvas and downloads it as a crisp PNG file.
 */
export async function downloadAnnotatedPhotoPng(params: {
  src: string;
  traces?: CircumferenceTraceLine[];
  usingFallbackTraces?: boolean;
  idealConfig?: IdealBodyOverlayConfig;
  angleLabel: string;
  weekLabel: string;
  dateLabel: string;
  weightLabel?: string;
  fileName?: string;
}): Promise<void> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = "anonymous";
    el.onload = () => resolve(el);
    el.onerror = () =>
      reject(new Error("Não foi possível carregar a foto para exportação."));
    el.src = params.src;
  });

  const w = Math.max(480, img.naturalWidth || 750);
  const h = Math.max(480, img.naturalHeight || 1000);
  const footerH = Math.round(Math.max(54, h * 0.065));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h + footerH;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Navegador sem suporte para exportação PNG.");
  }

  ctx.fillStyle = "#0B0B0D";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, w, h);

  const vbW = 1000;
  const vbH = Math.round((h / w) * vbW);
  const scaleX = w / vbW;
  const scaleY = h / vbH;

  const angle: PhotoAngle = params.idealConfig?.angle ?? "front";
  const baseTraces = params.traces || [];
  const detected =
    baseTraces.length > 0 || (angle === "side" && !params.idealConfig?.sideFacing)
      ? detectHorizontalBodyFromImage(
          img,
          baseTraces,
          angle,
          baseTraces.length > 0
        )
      : null;

  const finalTraces =
    detected && detected.traces.length === baseTraces.length
      ? detected.traces
      : baseTraces;

  const resolvedIdealConfig =
    params.idealConfig &&
    params.idealConfig.angle === "side" &&
    !params.idealConfig.sideFacing &&
    detected?.sideFacing
      ? { ...params.idealConfig, sideFacing: detected.sideFacing }
      : params.idealConfig;

  // Layer 1: Draw Fixed Green Ideal Weight & Posture Silhouette Shadow
  if (resolvedIdealConfig?.showIdealShadow) {
    const geo = buildIdealGeometry(finalTraces, resolvedIdealConfig, vbW, vbH);
    ctx.save();
    ctx.scale(scaleX, scaleY);

    const path2d = new Path2D(geo.silhouettePath);
    const grad = ctx.createLinearGradient(0, geo.postureLine.y1, 0, geo.postureLine.y2);
    grad.addColorStop(0, "rgba(34, 197, 94, 0.25)");
    grad.addColorStop(0.5, "rgba(16, 185, 129, 0.18)");
    grad.addColorStop(1, "rgba(16, 185, 129, 0.11)");
    ctx.fillStyle = grad;
    ctx.fill(path2d);

    ctx.strokeStyle = "rgba(5, 46, 22, 0.72)";
    ctx.lineWidth = 8.5;
    ctx.lineJoin = "round";
    ctx.stroke(path2d);

    ctx.strokeStyle = "#22C55E";
    ctx.lineWidth = 4;
    ctx.setLineDash([16, 10]);
    ctx.lineCap = "round";
    ctx.stroke(path2d);

    ctx.beginPath();
    ctx.moveTo(geo.postureLine.x, geo.postureLine.y1);
    ctx.lineTo(geo.postureLine.x, geo.postureLine.y2);
    ctx.strokeStyle = "#34D399";
    ctx.lineWidth = 2.6;
    ctx.setLineDash([10, 8]);
    ctx.stroke();

    for (const bar of [geo.shoulderBar, geo.hipBar]) {
      ctx.beginPath();
      ctx.moveTo(bar.x1, bar.y);
      ctx.lineTo(bar.x2, bar.y);
      ctx.strokeStyle = "#34D399";
      ctx.lineWidth = 2.2;
      ctx.setLineDash([6, 6]);
      ctx.stroke();
    }

    ctx.setLineDash([]);
    for (const node of geo.postureNodes) {
      ctx.beginPath();
      ctx.arc(node.x, node.y, 7.5, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(5, 46, 22, 0.85)";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(node.x, node.y, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = "#4ADE80";
      ctx.fill();
    }

    for (const cue of geo.directionCues) {
      const p = new Path2D(renderChevronPath(cue.x, cue.y, cue.dir, 13));
      ctx.strokeStyle = "rgba(5, 46, 22, 0.85)";
      ctx.lineWidth = 6.5;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.stroke(p);

      ctx.strokeStyle = "#4ADE80";
      ctx.lineWidth = 3.4;
      ctx.stroke(p);
    }

    const fs = 20;
    ctx.font = `700 ${fs}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    const boxW = Math.min(vbW - 36, Math.max(190, ctx.measureText(geo.badgeText).width + 46));
    const boxH = 34;
    ctx.fillStyle = "rgba(5, 46, 22, 0.88)";
    ctx.strokeStyle = "#22C55E";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(18, 16, boxW, boxH, 10);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(36, 16 + boxH / 2, 5, 0, Math.PI * 2);
    ctx.fillStyle = "#4ADE80";
    ctx.fill();

    ctx.fillStyle = "#DCFCE7";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(geo.badgeText, 50, 16 + boxH / 2 + 1);

    ctx.restore();
  }

  // Layer 2: Draw Straight Horizontal Measurement Caliper Traces
  const layout = computeTraceLayout(finalTraces, vbW, vbH, false);
  for (const item of layout) {
    const sx1 = item.sx1 * scaleX;
    const sx2 = item.sx2 * scaleX;
    const sy = item.sy * scaleY;
    const labelX = item.labelX * scaleX;
    const labelY = item.labelY * scaleY;
    const anchorX = item.anchorX * scaleX;
    const tickH = Math.max(7, w * 0.011);

    ctx.save();
    ctx.lineCap = "round";
    // Horizontal caliper bar
    ctx.beginPath();
    ctx.moveTo(sx1, sy);
    ctx.lineTo(sx2, sy);
    ctx.strokeStyle = "rgba(11, 11, 13, 0.88)";
    ctx.lineWidth = Math.max(5, w * 0.008);
    ctx.stroke();

    ctx.strokeStyle = item.color;
    ctx.lineWidth = Math.max(2.8, w * 0.0044);
    ctx.stroke();

    // Vertical end-ticks marking real horizontal body edges
    for (const px of [sx1, sx2]) {
      ctx.beginPath();
      ctx.moveTo(px, sy - tickH);
      ctx.lineTo(px, sy + tickH);
      ctx.strokeStyle = "rgba(11, 11, 13, 0.88)";
      ctx.lineWidth = Math.max(4.5, w * 0.0072);
      ctx.stroke();

      ctx.strokeStyle = item.color;
      ctx.lineWidth = Math.max(2.4, w * 0.0038);
      ctx.stroke();
    }
    ctx.restore();

    const pinR = Math.max(3.5, w * 0.0052);
    for (const px of [sx1, sx2]) {
      ctx.beginPath();
      ctx.arc(px, sy, pinR + 1.8, 0, Math.PI * 2);
      ctx.fillStyle = "#0B0B0D";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(px, sy, pinR, 0, Math.PI * 2);
      ctx.fillStyle = item.color;
      ctx.fill();
    }

    const fontSize = Math.round(Math.max(13, w * 0.021));
    ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    const tagText = `${item.trace.label} ${item.trace.cm.toFixed(1)}cm`;
    const textW = ctx.measureText(tagText).width;
    const pillPadX = Math.round(fontSize * 0.55);
    const pillW = textW + pillPadX * 2;
    const pillH = Math.round(fontSize * 1.55);
    const pillX = item.labelSide === "left" ? labelX : labelX - pillW;
    const pillY = labelY - pillH / 2;
    const leaderEndX = item.labelSide === "left" ? pillX + pillW : pillX;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(anchorX, sy);
    ctx.lineTo(leaderEndX, labelY);
    ctx.strokeStyle = "rgba(11, 11, 13, 0.78)";
    ctx.lineWidth = Math.max(3, w * 0.004);
    ctx.stroke();

    ctx.strokeStyle = item.color;
    ctx.lineWidth = Math.max(1.6, w * 0.0022);
    ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.fillStyle = "rgba(11, 11, 13, 0.92)";
    ctx.strokeStyle = item.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, 7);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#FFFFFF";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(tagText, pillX + pillW / 2, labelY + 1);
    ctx.restore();
  }

  // Branded footer stamp
  ctx.fillStyle = "#151518";
  ctx.fillRect(0, h, w, footerH);
  ctx.strokeStyle = "#26262B";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h + 0.5);
  ctx.lineTo(w, h + 0.5);
  ctx.stroke();

  const footerFont = Math.round(Math.max(13, footerH * 0.3));
  ctx.font = `700 ${footerFont}px system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = "#FFFFFF";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(
    `Personal Nutri Fit · ${params.angleLabel} (${params.weekLabel})`,
    Math.round(w * 0.03),
    h + footerH / 2
  );

  ctx.font = `700 ${footerFont}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillStyle = "#FF6B00";
  ctx.textAlign = "right";
  const rightMeta = params.weightLabel
    ? `${params.dateLabel} · ${params.weightLabel}`
    : params.dateLabel;
  ctx.fillText(rightMeta, Math.round(w * 0.97), h + footerH / 2);

  const link = document.createElement("a");
  const safeSlug = `${params.weekLabel}_${params.angleLabel}_${params.dateLabel}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_");
  link.download = params.fileName || `evolucao_ideal_${safeSlug}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
}
