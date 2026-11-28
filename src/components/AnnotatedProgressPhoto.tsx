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

/**
 * Per-row background-aware horizontal body edge detector.
 * Samples left-margin and right-margin background colors independently per row
 * (so bright windows on one side and tiled walls on the other are both cleanly rejected),
 * measures the real horizontal left/right body edges at each circumference height,
 * and infers side-profile facing direction automatically.
 */
function detectHorizontalBodyFromImage(
  img: HTMLImageElement,
  baseTraces: CircumferenceTraceLine[],
  angle: PhotoAngle,
  measureTraces: boolean
): DetectedHorizontalBody | null {
  try {
    const w = 96;
    const h = 128;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;

    // 1. Compute per-row foreground score using separate left & right background strips
    const fgScore = new Float32Array(w * h);
    const leftStripCols = [0, 1, 2, 3, 4];
    const rightStripCols = [w - 5, w - 4, w - 3, w - 2, w - 1];

    for (let y = 0; y < h; y++) {
      let lR = 0,
        lG = 0,
        lB = 0,
        lN = 0;
      let rR = 0,
        rG = 0,
        rB = 0,
        rN = 0;

      for (let dy = -1; dy <= 1; dy++) {
        const sy = clamp(y + dy, 0, h - 1);
        for (const x of leftStripCols) {
          const i = (sy * w + x) * 4;
          lR += data[i];
          lG += data[i + 1];
          lB += data[i + 2];
          lN++;
        }
        for (const x of rightStripCols) {
          const i = (sy * w + x) * 4;
          rR += data[i];
          rG += data[i + 1];
          rB += data[i + 2];
          rN++;
        }
      }

      lR /= lN;
      lG /= lN;
      lB /= lN;
      rR /= rN;
      rG /= rN;
      rB /= rN;

      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const dL = rgbDist(data[i], data[i + 1], data[i + 2], lR, lG, lB);
        const dR = rgbDist(data[i], data[i + 1], data[i + 2], rR, rG, rB);
        // Taking min(dL, dR) rejects BOTH a bright left window AND a darker right wall
        fgScore[y * w + x] = Math.min(dL, dR);
      }
    }

    // 2. Locate person's torso vertical axis (median row centroid across torso/leg band)
    const rowCenters: number[] = [];
    const torsoHalfSpans: number[] = [];
    const innerMinX = Math.floor(w * 0.1);
    const innerMaxX = Math.ceil(w * 0.9);

    for (let y = Math.floor(h * 0.24); y <= Math.floor(h * 0.72); y++) {
      let rowMax = 0;
      for (let x = innerMinX; x < innerMaxX; x++) {
        const sc = fgScore[y * w + x];
        if (sc > rowMax) rowMax = sc;
      }
      if (rowMax < 26) continue;
      const thresh = Math.max(24, rowMax * 0.32);

      let wX = 0;
      let wSum = 0;
      let count = 0;
      let minX = w;
      let maxX = 0;
      for (let x = innerMinX; x < innerMaxX; x++) {
        const sc = fgScore[y * w + x];
        if (sc >= thresh) {
          wX += x * sc;
          wSum += sc;
          count++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
        }
      }
      if (count >= 5 && wSum > 0) {
        rowCenters.push(wX / wSum);
        if (y >= Math.floor(h * 0.28) && y <= Math.floor(h * 0.58)) {
          torsoHalfSpans.push((maxX - minX) / 2);
        }
      }
    }

    if (rowCenters.length < 6) return null;
    rowCenters.sort((a, b) => a - b);
    const bodyCxPx = clamp(
      rowCenters[Math.floor(rowCenters.length / 2)],
      w * 0.22,
      w * 0.78
    );

    torsoHalfSpans.sort((a, b) => a - b);
    const rawHalfPx =
      torsoHalfSpans.length > 0
        ? torsoHalfSpans[Math.floor(torsoHalfSpans.length / 2)]
        : angle === "side"
        ? w * 0.14
        : w * 0.2;
    const bodyHalfWPx = clamp(
      rawHalfPx,
      angle === "side" ? w * 0.095 : w * 0.135,
      angle === "side" ? w * 0.28 : w * 0.34
    );

    const measureRowSegment = (
      yNorm: number,
      searchMinX: number,
      searchMaxX: number,
      seedX: number
    ): { lx: number; rx: number } | null => {
      const yCenter = clamp(Math.round((yNorm / 1000) * h), 2, h - 3);
      const colAvg = new Float32Array(w);
      let bandMax = 0;
      for (let x = searchMinX; x <= searchMaxX; x++) {
        let sum = 0;
        for (let dy = -2; dy <= 2; dy++) {
          sum += fgScore[(yCenter + dy) * w + x];
        }
        const avg = sum / 5;
        colAvg[x] = avg;
        if (avg > bandMax) bandMax = avg;
      }
      if (bandMax < 24) return null;
      const thresh = Math.max(22, bandMax * 0.28);

      // Find best foreground seed near seedX
      const seedRadius = Math.max(5, Math.round((searchMaxX - searchMinX) * 0.24));
      let bestX = clamp(seedX, searchMinX, searchMaxX);
      let bestScore = colAvg[bestX];
      for (
        let x = Math.max(searchMinX, seedX - seedRadius);
        x <= Math.min(searchMaxX, seedX + seedRadius);
        x++
      ) {
        if (colAvg[x] > bestScore) {
          bestScore = colAvg[x];
          bestX = x;
        }
      }
      if (bestScore < thresh) return null;

      // Expand left & right allowing up to 2px highlight/shadow gap inside clothing/skin
      let lx = bestX;
      let gap = 0;
      for (let x = bestX - 1; x >= searchMinX; x--) {
        if (colAvg[x] >= thresh) {
          lx = x;
          gap = 0;
        } else {
          gap++;
          if (gap > 2) break;
        }
      }

      let rx = bestX;
      gap = 0;
      for (let x = bestX + 1; x <= searchMaxX; x++) {
        if (colAvg[x] >= thresh) {
          rx = x;
          gap = 0;
        } else {
          gap++;
          if (gap > 2) break;
        }
      }

      if (rx - lx < 4) return null;
      return { lx, rx };
    };

    // 3. Auto-detect side-profile facing direction ("left" vs "right")
    let sideFacing: "left" | "right" | undefined;
    if (angle === "side") {
      const spineSegTop = measureRowSegment(
        220,
        Math.max(4, Math.round(bodyCxPx - bodyHalfWPx * 1.1)),
        Math.min(w - 5, Math.round(bodyCxPx + bodyHalfWPx * 1.1)),
        Math.round(bodyCxPx)
      );
      const spineSegLow = measureRowSegment(
        780,
        Math.max(4, Math.round(bodyCxPx - bodyHalfWPx * 1.1)),
        Math.min(w - 5, Math.round(bodyCxPx + bodyHalfWPx * 1.1)),
        Math.round(bodyCxPx)
      );
      const bellySeg = measureRowSegment(
        475,
        Math.max(4, Math.round(bodyCxPx - bodyHalfWPx * 1.45)),
        Math.min(w - 5, Math.round(bodyCxPx + bodyHalfWPx * 1.45)),
        Math.round(bodyCxPx)
      );
      if (bellySeg) {
        const refCx =
          spineSegTop && spineSegLow
            ? ((spineSegTop.lx + spineSegTop.rx) / 2 +
                (spineSegLow.lx + spineSegLow.rx) / 2) /
              2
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

    // 4. Measure real horizontal [x1, x2] edges directly on the photo for every trace
    const bodyCxNorm = (bodyCxPx / w) * 1000;
    const bodyHalfWNorm = (bodyHalfWPx / w) * 1000;

    const measuredTraces: CircumferenceTraceLine[] = baseTraces.map((t) => {
      let searchMinX: number;
      let searchMaxX: number;
      let seedX: number;
      let minSpanNorm = 55;
      let maxSpanNorm = Math.round(bodyHalfWNorm * 2.75);

      if (angle !== "side" && t.key === "thighRightCm") {
        searchMinX = clamp(Math.round(bodyCxPx - bodyHalfWPx * 1.25), 4, w - 5);
        searchMaxX = clamp(Math.round(bodyCxPx - 2), searchMinX + 6, w - 5);
        seedX = Math.round((searchMinX + searchMaxX) / 2);
        minSpanNorm = 52;
        maxSpanNorm = Math.round(bodyHalfWNorm * 1.28);
      } else if (angle !== "side" && t.key === "thighLeftCm") {
        searchMinX = clamp(Math.round(bodyCxPx + 2), 4, w - 5);
        searchMaxX = clamp(
          Math.round(bodyCxPx + bodyHalfWPx * 1.25),
          searchMinX + 6,
          w - 5
        );
        seedX = Math.round((searchMinX + searchMaxX) / 2);
        minSpanNorm = 52;
        maxSpanNorm = Math.round(bodyHalfWNorm * 1.28);
      } else if (angle !== "side" && t.key === "calfCm") {
        searchMinX = clamp(Math.round(bodyCxPx + 1), 4, w - 5);
        searchMaxX = clamp(
          Math.round(bodyCxPx + bodyHalfWPx * 1.05),
          searchMinX + 6,
          w - 5
        );
        seedX = Math.round((searchMinX + searchMaxX) / 2);
        minSpanNorm = 42;
        maxSpanNorm = Math.round(bodyHalfWNorm * 0.95);
      } else {
        const ratioMap: Partial<Record<CircumferenceKey, number>> = {
          neckCm: 0.56,
          chestCm: 1.32,
          waistCm: 1.22,
          abdomenCm: 1.34,
          hipCm: 1.28,
          thighRightCm: 1.05,
          thighLeftCm: 1.05,
          calfCm: 0.85,
        };
        const maxRatio = ratioMap[t.key] ?? 1.25;
        const maxHalfPx = bodyHalfWPx * maxRatio;
        searchMinX = clamp(Math.round(bodyCxPx - maxHalfPx), 4, w - 5);
        searchMaxX = clamp(
          Math.round(bodyCxPx + maxHalfPx),
          searchMinX + 6,
          w - 5
        );
        seedX = clamp(Math.round(bodyCxPx), searchMinX + 2, searchMaxX - 2);
        if (t.key === "neckCm") {
          minSpanNorm = 55;
          maxSpanNorm = Math.round(bodyHalfWNorm * 1.15);
        } else if (t.key === "calfCm") {
          minSpanNorm = 50;
          maxSpanNorm = Math.round(bodyHalfWNorm * 1.6);
        } else {
          minSpanNorm = Math.round(bodyHalfWNorm * 0.9);
          maxSpanNorm = Math.round(bodyHalfWNorm * 2.65);
        }
      }

      const seg = measureRowSegment(t.y, searchMinX, searchMaxX, seedX);
      if (seg) {
        const nx1 = clamp(Math.round((seg.lx / w) * 1000), 24, 955);
        const nx2 = clamp(Math.round(((seg.rx + 1) / w) * 1000), nx1 + 28, 976);
        const span = nx2 - nx1;
        if (span >= minSpanNorm && span <= maxSpanNorm) {
          return { ...t, x1: nx1, x2: nx2 };
        }
      }

      // Smooth fallback centered on the detected real body axis & half-width
      const origSpan = Math.max(40, t.x2 - t.x1);
      const baseHalfRef = angle === "side" ? 135 : 185;
      const scale = clamp(bodyHalfWNorm / baseHalfRef, 0.72, 1.35);
      const origRelMid = (t.x1 + t.x2) / 2 - 500;
      const newMid = bodyCxNorm + origRelMid * scale;
      const newHalf = (origSpan / 2) * scale;
      const fx1 = clamp(Math.round(newMid - newHalf), 24, 945);
      const fx2 = clamp(Math.round(newMid + newHalf), fx1 + 28, 976);
      return { ...t, x1: fx1, x2: fx2 };
    });

    return { traces: measuredTraces, sideFacing };
  } catch {
    return null;
  }
}

/**
 * Computes goal-calibrated target silhouette scales & zone guidance
 * from the student's real current weight, target weight, height, sex, and goal.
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

  const ratioMag = clamp(Math.abs(weightDeltaKg) / safeWeight, 0.04, 0.24);
  const isFemale = params.sex === "F";

  // Keep shoulders, hips & legs hugging closely over the real body while waist/abdomen show the goal delta clearly
  let zoneScale = {
    neck: 0.99,
    chest: isFemale ? 1.01 : 1.03,
    waist: 0.92,
    abdomen: 0.9,
    hip: isFemale ? 1.02 : 0.97,
    thigh: 1.01,
    calf: 1.0,
  };

  if (mode === "lose") {
    zoneScale = {
      neck: 1 - Math.min(0.05, ratioMag * 0.25),
      chest: 1 - Math.min(0.05, ratioMag * 0.22),
      waist: 1 - Math.min(0.2, ratioMag * 1.05 + 0.04),
      abdomen: 1 - Math.min(0.23, ratioMag * 1.2 + 0.05),
      hip: 1 - Math.min(isFemale ? 0.1 : 0.12, ratioMag * (isFemale ? 0.55 : 0.65) + 0.02),
      thigh: 1 - Math.min(0.08, ratioMag * 0.42 + 0.015),
      calf: 1 - Math.min(0.04, ratioMag * 0.2),
    };
  } else if (mode === "gain") {
    zoneScale = {
      neck: 1 + Math.min(0.05, ratioMag * 0.25),
      chest: 1 + Math.min(isFemale ? 0.09 : 0.14, ratioMag * (isFemale ? 0.5 : 0.8) + 0.04),
      waist: 1 + Math.min(0.02, ratioMag * 0.1),
      abdomen: 0.99,
      hip: 1 + Math.min(isFemale ? 0.14 : 0.08, ratioMag * (isFemale ? 0.8 : 0.45) + 0.03),
      thigh: 1 + Math.min(0.13, ratioMag * 0.72 + 0.03),
      calf: 1 + Math.min(0.08, ratioMag * 0.42 + 0.02),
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
      ? 1 + Math.min(0.14, ratioMag * 0.75 + 0.04)
      : mode === "lose"
      ? 1 - Math.min(0.05, ratioMag * 0.25)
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

  // Compute exact per-band center & half-width directly from the actual trace endpoints
  const torsoKeys: CircumferenceKey[] = [
    "neckCm",
    "chestCm",
    "waistCm",
    "abdomenCm",
    "hipCm",
  ];
  const centerSamples: number[] = [];
  for (const k of torsoKeys) {
    const tr = byKey.get(k);
    if (tr) {
      centerSamples.push(((tr.x1 + tr.x2) / 2 / 1000) * vbW);
    }
  }
  const cx =
    centerSamples.length > 0
      ? clamp(
          centerSamples.reduce((a, b) => a + b, 0) / centerSamples.length,
          vbW * 0.18,
          vbW * 0.82
        )
      : vbW * 0.5;

  const getBand = (
    key: CircumferenceKey,
    fallbackYNorm: number,
    fallbackHalfWNorm: number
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
    const halfW = fallbackHalfWNorm * vbW;
    return {
      y: fallbackYNorm * vbH,
      lx: cx - halfW,
      rx: cx + halfW,
      cx,
      halfW,
      fromTrace: false,
    };
  };

  const isSide = config.angle === "side";

  const chest = getBand("chestCm", 0.31, isSide ? 0.13 : 0.19);
  const neck = getBand("neckCm", Math.max(0.16, chest.y / vbH - 0.105), 0.065);
  const waist = getBand(
    "waistCm",
    Math.min(0.5, chest.y / vbH + 0.11),
    isSide ? 0.12 : 0.16
  );
  const abdomen = getBand(
    "abdomenCm",
    Math.min(0.56, waist.y / vbH + 0.055),
    isSide ? 0.135 : 0.175
  );
  const hip = getBand(
    "hipCm",
    Math.min(0.64, abdomen.y / vbH + 0.068),
    isSide ? 0.135 : 0.185
  );

  // Separate left/right leg anchor geometry for Front & Back so legs NEVER fuse into a single cone!
  const thighR = byKey.get("thighRightCm"); // screen-left thigh
  const thighL = byKey.get("thighLeftCm"); // screen-right thigh
  let thighY = Math.min(vbH * 0.76, hip.y + vbH * 0.115);
  let thighLeftOuterX = cx - hip.halfW * 0.94;
  let thighLeftInnerX = cx - Math.max(12, hip.halfW * 0.08);
  let thighRightInnerX = cx + Math.max(12, hip.halfW * 0.08);
  let thighRightOuterX = cx + hip.halfW * 0.94;
  let sideThighBand = getBand("thighRightCm", Math.min(0.74, hip.y / vbH + 0.12), 0.105);

  if (!isSide) {
    if (thighR && thighL) {
      thighY = (((thighR.y + thighL.y) / 2) / 1000) * vbH;
      const leftLeg = thighR.x1 <= thighL.x1 ? thighR : thighL;
      const rightLeg = thighR.x1 <= thighL.x1 ? thighL : thighR;
      thighLeftOuterX = (leftLeg.x1 / 1000) * vbW;
      thighLeftInnerX = (leftLeg.x2 / 1000) * vbW;
      thighRightInnerX = (rightLeg.x1 / 1000) * vbW;
      thighRightOuterX = (rightLeg.x2 / 1000) * vbW;
      // Ensure clean visible gap between inner thighs
      const legMid = (thighLeftOuterX + thighRightOuterX) / 2;
      if (thighRightInnerX - thighLeftInnerX < 14) {
        thighLeftInnerX = legMid - 8;
        thighRightInnerX = legMid + 8;
      }
    } else if (thighR || thighL) {
      const tr = (thighR || thighL)!;
      thighY = (tr.y / 1000) * vbH;
      const wLeg = Math.max(46, ((tr.x2 - tr.x1) / 1000) * vbW);
      const halfSpan = Math.max(hip.halfW * 0.92, wLeg * 1.08);
      thighLeftOuterX = cx - halfSpan;
      thighLeftInnerX = cx - 10;
      thighRightInnerX = cx + 10;
      thighRightOuterX = cx + halfSpan;
    }
  } else if (thighL && !thighR) {
    sideThighBand = getBand("thighLeftCm", Math.min(0.74, hip.y / vbH + 0.12), 0.105);
  }

  const calfBand = getBand(
    "calfCm",
    Math.min(0.87, thighY / vbH + 0.145),
    isSide ? 0.068 : 0.075
  );

  const s = target.zoneScale;

  // Monotonic top -> bottom anchor heights
  const yHead = clamp(neck.y - vbH * 0.08, vbH * 0.05, vbH * 0.24);
  const yNeck = clamp(neck.y, yHead + 24, vbH * 0.3);
  const yShoulder = clamp(
    yNeck + (chest.y - yNeck) * 0.42,
    yNeck + 16,
    chest.y - 8
  );
  const yChest = Math.max(yShoulder + 14, chest.y);
  const yWaist = Math.max(yChest + 22, waist.y);
  const yAbdomen = Math.max(yWaist + 18, abdomen.y);
  const yHip = Math.max(yAbdomen + 20, hip.y);
  const yThigh = Math.max(yHip + 32, thighY);
  const yCrotch = yHip + (yThigh - yHip) * 0.42;
  const yCalf = clamp(
    Math.max(yThigh + 46, calfBand.y),
    yThigh + 46,
    vbH * 0.92
  );
  const yAnkle = clamp(yCalf + vbH * 0.065, yCalf + 18, vbH * 0.975);

  let silhouettePath = "";
  let shoulderBar = { x1: cx - 100, x2: cx + 100, y: yShoulder };
  let hipBar = { x1: cx - 90, x2: cx + 90, y: yHip };
  const directionCues: IdealGeometry["directionCues"] = [];

  if (!isSide) {
    // Anchor each horizontal slice to its REAL trace center (blended smoothly with torso cx)
    const bandCenter = (bCx: number) => bCx * 0.72 + cx * 0.28;

    const cNeck = bandCenter(neck.cx);
    const cChest = bandCenter(chest.cx);
    const cWaist = bandCenter(waist.cx);
    const cAbdomen = bandCenter(abdomen.cx);
    const cHip = bandCenter(hip.cx);

    const wNeck = clamp(neck.halfW * s.neck, 26, vbW * 0.14);
    const wShoulder = clamp(
      chest.halfW * (config.sex === "M" ? 1.14 : 1.05) * s.chest,
      80,
      vbW * 0.46
    );
    const wChest = clamp(chest.halfW * s.chest, 70, vbW * 0.44);
    const wWaist = clamp(waist.halfW * s.waist, 52, vbW * 0.4);
    const wAbdomen = clamp(abdomen.halfW * s.abdomen, 54, vbW * 0.42);
    const wHip = clamp(hip.halfW * s.hip, 68, vbW * 0.44);

    // Individual leg centers & widths anchored directly over the user's real left & right legs!
    const leftLegCx = (thighLeftOuterX + thighLeftInnerX) / 2;
    const rightLegCx = (thighRightInnerX + thighRightOuterX) / 2;
    const crotchCx = (thighLeftInnerX + thighRightInnerX) / 2;

    const leftThighHalfW = clamp(
      ((thighLeftInnerX - thighLeftOuterX) / 2) * s.thigh,
      26,
      vbW * 0.21
    );
    const rightThighHalfW = clamp(
      ((thighRightOuterX - thighRightInnerX) / 2) * s.thigh,
      26,
      vbW * 0.21
    );

    const legCalfBaseHalf = calfBand.fromTrace
      ? clamp(calfBand.halfW * s.calf, 20, vbW * 0.13)
      : clamp(((leftThighHalfW + rightThighHalfW) / 2) * 0.64, 20, vbW * 0.12);
    const leftCalfHalfW = Math.min(leftThighHalfW * 0.82, legCalfBaseHalf);
    const rightCalfHalfW = Math.min(rightThighHalfW * 0.82, legCalfBaseHalf);
    const leftAnkleHalfW = clamp(leftCalfHalfW * 0.68, 14, vbW * 0.08);
    const rightAnkleHalfW = clamp(rightCalfHalfW * 0.68, 14, vbW * 0.08);

    const rightLegOuter: [number, number][] = [
      [cNeck + wNeck, yNeck],
      [cChest + wShoulder, yShoulder],
      [cChest + wChest, yChest],
      [cWaist + wWaist, yWaist],
      [cAbdomen + wAbdomen, yAbdomen],
      [cHip + wHip, yHip],
      [rightLegCx + rightThighHalfW, yThigh],
      [rightLegCx + rightCalfHalfW, yCalf],
      [rightLegCx + rightAnkleHalfW, yAnkle],
    ];

    const rightLegInnerUp: [number, number][] = [
      [rightLegCx - rightAnkleHalfW, yAnkle],
      [rightLegCx - rightCalfHalfW, yCalf],
      [Math.max(crotchCx + 8, rightLegCx - rightThighHalfW), yThigh],
      [crotchCx, yCrotch],
    ];

    const leftLegInnerDown: [number, number][] = [
      [crotchCx, yCrotch],
      [Math.min(crotchCx - 8, leftLegCx + leftThighHalfW), yThigh],
      [leftLegCx + leftCalfHalfW, yCalf],
      [leftLegCx + leftAnkleHalfW, yAnkle],
    ];

    const leftLegOuterUp: [number, number][] = [
      [leftLegCx - leftAnkleHalfW, yAnkle],
      [leftLegCx - leftCalfHalfW, yCalf],
      [leftLegCx - leftThighHalfW, yThigh],
      [cHip - wHip, yHip],
      [cAbdomen - wAbdomen, yAbdomen],
      [cWaist - wWaist, yWaist],
      [cChest - wChest, yChest],
      [cChest - wShoulder, yShoulder],
      [cNeck - wNeck, yNeck],
    ];

    shoulderBar = {
      x1: cChest - wShoulder,
      x2: cChest + wShoulder,
      y: yShoulder,
    };
    hipBar = { x1: cHip - wHip, x2: cHip + wHip, y: yHip };

    silhouettePath =
      `M ${(cNeck - wNeck).toFixed(1)} ${yNeck.toFixed(1)} ` +
      `Q ${cNeck.toFixed(1)} ${(yNeck - 16).toFixed(1)} ${(cNeck + wNeck).toFixed(
        1
      )} ${yNeck.toFixed(1)}` +
      buildSmoothChain(rightLegOuter) +
      ` Q ${rightLegCx.toFixed(1)} ${(yAnkle + 12).toFixed(1)} ${(
        rightLegCx - rightAnkleHalfW
      ).toFixed(1)} ${yAnkle.toFixed(1)}` +
      buildSmoothChain(rightLegInnerUp) +
      buildSmoothChain(leftLegInnerDown) +
      ` Q ${leftLegCx.toFixed(1)} ${(yAnkle + 12).toFixed(1)} ${(
        leftLegCx - leftAnkleHalfW
      ).toFixed(1)} ${yAnkle.toFixed(1)}` +
      buildSmoothChain(leftLegOuterUp) +
      " Z";

    if (target.mode === "lose") {
      directionCues.push(
        { x: cWaist - wWaist - 16, y: yWaist, dir: "in-right" },
        { x: cWaist + wWaist + 16, y: yWaist, dir: "in-left" },
        { x: cAbdomen - wAbdomen - 16, y: yAbdomen, dir: "in-right" },
        { x: cAbdomen + wAbdomen + 16, y: yAbdomen, dir: "in-left" }
      );
    } else if (target.mode === "gain") {
      directionCues.push(
        { x: cChest - wChest - 10, y: yChest, dir: "out-left" },
        { x: cChest + wChest + 10, y: yChest, dir: "out-right" },
        { x: leftLegCx - leftThighHalfW - 10, y: yThigh, dir: "out-left" },
        { x: rightLegCx + rightThighHalfW + 10, y: yThigh, dir: "out-right" }
      );
    } else {
      directionCues.push(
        { x: cWaist - wWaist - 14, y: yWaist, dir: "in-right" },
        { x: cWaist + wWaist + 14, y: yWaist, dir: "in-left" }
      );
    }
  } else {
    // Direction-aware Erect Side Profile Silhouette!
    // Locks the BACK edge directly onto the user's real back/glute spine line and scales the FRONT edge toward the goal!
    const facing = inferSideFacing(byKey, config.sideFacing);
    const dir = facing === "left" ? -1 : 1; // -1 = belly/chest on LEFT; +1 = belly/chest on RIGHT

    const getFrontBackEdges = (
      band: { lx: number; rx: number; cx: number; halfW: number },
      frontScale: number,
      backScale: number
    ) => {
      // Back edge stays close to the person's real back edge; front edge pulls inward (lose) or outward (gain)
      if (dir === -1) {
        // Facing LEFT: lx = front edge, rx = back edge
        const backX = band.rx - (1 - backScale) * band.halfW * 0.45;
        const span = Math.max(36, (band.rx - band.lx) * frontScale);
        const frontX = backX - span;
        return { frontX, backX };
      } else {
        // Facing RIGHT: lx = back edge, rx = front edge
        const backX = band.lx + (1 - backScale) * band.halfW * 0.45;
        const span = Math.max(36, (band.rx - band.lx) * frontScale);
        const frontX = backX + span;
        return { frontX, backX };
      }
    };

    const eNeck = getFrontBackEdges(neck, s.neck, 1);
    const eChest = getFrontBackEdges(chest, s.chest, 0.98);
    const eWaist = getFrontBackEdges(waist, s.waist, 0.96);
    const eAbdomen = getFrontBackEdges(abdomen, s.abdomen, 0.96);
    const eHip = getFrontBackEdges(hip, s.hip, 0.98);
    const eThigh = getFrontBackEdges(sideThighBand, s.thigh, 0.98);
    const eCalf = getFrontBackEdges(calfBand, s.calf, 0.98);

    const ankleMid = (eCalf.frontX + eCalf.backX) / 2;
    const ankleHalf = clamp(Math.abs(eCalf.frontX - eCalf.backX) * 0.34, 16, 48);
    const ankleFrontX = ankleMid + dir * ankleHalf;
    const ankleBackX = ankleMid - dir * ankleHalf;

    shoulderBar = {
      x1: Math.min(eChest.frontX, eChest.backX),
      x2: Math.max(eChest.frontX, eChest.backX),
      y: yShoulder,
    };
    hipBar = {
      x1: Math.min(eHip.frontX, eHip.backX),
      x2: Math.max(eHip.frontX, eHip.backX),
      y: yHip,
    };

    const frontPts: [number, number][] = [
      [eNeck.frontX, yNeck],
      [eChest.frontX, yChest],
      [eWaist.frontX, yWaist],
      [eAbdomen.frontX, yAbdomen],
      [eHip.frontX, yHip],
      [eThigh.frontX, yThigh],
      [eCalf.frontX, yCalf],
      [ankleFrontX, yAnkle],
    ];
    const backPts: [number, number][] = [
      [ankleBackX, yAnkle],
      [eCalf.backX, yCalf],
      [eThigh.backX, yThigh],
      [eHip.backX, yHip],
      [eAbdomen.backX, yAbdomen],
      [eWaist.backX, yWaist],
      [eChest.backX, yChest],
      [eNeck.backX, yNeck],
    ];

    silhouettePath =
      `M ${eNeck.backX.toFixed(1)} ${yNeck.toFixed(1)} ` +
      `Q ${((eNeck.backX + eNeck.frontX) / 2).toFixed(1)} ${(yNeck - 16).toFixed(
        1
      )} ${eNeck.frontX.toFixed(1)} ${yNeck.toFixed(1)}` +
      buildSmoothChain(frontPts) +
      ` L ${ankleBackX.toFixed(1)} ${yAnkle.toFixed(1)}` +
      buildSmoothChain(backPts) +
      " Z";

    if (target.mode === "lose" || target.mode === "recomp") {
      // Chevron pointing inward from belly projection toward ideal green front abdomen edge
      directionCues.push({
        x: eAbdomen.frontX + dir * 20,
        y: yAbdomen,
        dir: dir === -1 ? "in-right" : "in-left",
      });
    } else {
      directionCues.push(
        {
          x: eChest.frontX + dir * 14,
          y: yChest,
          dir: dir === -1 ? "out-left" : "out-right",
        },
        {
          x: eHip.backX - dir * 14,
          y: yHip,
          dir: dir === -1 ? "out-right" : "out-left",
        }
      );
    }
  }

  const postureNodes = isSide
    ? [
        { x: cx, y: yHead, label: "Cabeça" },
        { x: cx, y: yShoulder, label: "Ombro" },
        { x: cx, y: yHip, label: "Quadril" },
        { x: cx, y: yAnkle, label: "Base" },
      ]
    : [
        { x: cx, y: yShoulder, label: "Ombros" },
        { x: cx, y: yWaist, label: "Core" },
        { x: cx, y: yHip, label: "Pelve" },
      ];

  return {
    cx,
    silhouettePath,
    postureLine: { x: cx, y1: yHead, y2: yAnkle },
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

    const needsPixelMeasurement = usingFallbackTraces && traces.length > 0;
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

  // For fallback traces (older photos without Gemini coordinates), use per-row detected horizontal edges
  const effectiveTraces = useMemo(() => {
    if (!traces.length) return [];
    if (
      usingFallbackTraces &&
      autoDetectedBody &&
      autoDetectedBody.traces.length === traces.length
    ) {
      return autoDetectedBody.traces;
    }
    return traces;
  }, [traces, usingFallbackTraces, autoDetectedBody]);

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
    params.usingFallbackTraces || (angle === "side" && !params.idealConfig?.sideFacing)
      ? detectHorizontalBodyFromImage(
          img,
          baseTraces,
          angle,
          Boolean(params.usingFallbackTraces && baseTraces.length > 0)
        )
      : null;

  const finalTraces =
    params.usingFallbackTraces &&
    detected &&
    detected.traces.length === baseTraces.length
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
