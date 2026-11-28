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

  let zoneScale = {
    neck: 0.98,
    chest: isFemale ? 1.01 : 1.04,
    waist: 0.92,
    abdomen: 0.9,
    hip: isFemale ? 1.03 : 0.97,
    thigh: 1.02,
    calf: 1.01,
  };

  if (mode === "lose") {
    zoneScale = {
      neck: 1 - Math.min(0.08, ratioMag * 0.35),
      chest: 1 - Math.min(0.07, ratioMag * 0.3),
      waist: 1 - Math.min(0.26, ratioMag * 1.3 + 0.06),
      abdomen: 1 - Math.min(0.28, ratioMag * 1.45 + 0.07),
      hip: 1 - Math.min(isFemale ? 0.14 : 0.17, ratioMag * (isFemale ? 0.72 : 0.9) + 0.03),
      thigh: 1 - Math.min(0.12, ratioMag * 0.6 + 0.02),
      calf: 1 - Math.min(0.05, ratioMag * 0.25),
    };
  } else if (mode === "gain") {
    zoneScale = {
      neck: 1 + Math.min(0.06, ratioMag * 0.3),
      chest: 1 + Math.min(isFemale ? 0.1 : 0.16, ratioMag * (isFemale ? 0.55 : 0.9) + 0.05),
      waist: 1 + Math.min(0.03, ratioMag * 0.12),
      abdomen: 0.99,
      hip: 1 + Math.min(isFemale ? 0.16 : 0.09, ratioMag * (isFemale ? 0.9 : 0.5) + 0.04),
      thigh: 1 + Math.min(0.15, ratioMag * 0.85 + 0.04),
      calf: 1 + Math.min(0.1, ratioMag * 0.5 + 0.03),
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
      ? 1 - Math.min(0.06, ratioMag * 0.3)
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
 * if a record has measurements without explicit angle overlay coordinates,
 * ensuring circumference traces ALWAYS remain visible on top of the photo.
 */
export function buildFallbackTracesForAngle(
  angle: PhotoAngle,
  est?: AiBodyMeasurementsEstimate
): CircumferenceTraceLine[] {
  if (!est) return [];
  if (angle === "front") {
    return [
      { key: "neckCm", label: "Pescoço", cm: est.neckCm, x1: 445, x2: 555, y: 215 },
      { key: "chestCm", label: "Peito", cm: est.chestCm, x1: 345, x2: 655, y: 318 },
      { key: "waistCm", label: "Cintura", cm: est.waistCm, x1: 375, x2: 625, y: 425 },
      { key: "abdomenCm", label: "Barriga", cm: est.abdomenCm, x1: 365, x2: 635, y: 482 },
      { key: "hipCm", label: "Quadril", cm: est.hipCm, x1: 345, x2: 655, y: 552 },
      { key: "thighRightCm", label: "Coxa D", cm: est.thighRightCm, x1: 360, x2: 492, y: 668 },
      { key: "thighLeftCm", label: "Coxa E", cm: est.thighLeftCm, x1: 508, x2: 640, y: 668 },
      { key: "calfCm", label: "Panturrilha", cm: est.calfCm, x1: 525, x2: 620, y: 830 },
    ];
  }
  if (angle === "side") {
    return [
      { key: "chestCm", label: "Peito", cm: est.chestCm, x1: 390, x2: 615, y: 318 },
      { key: "waistCm", label: "Cintura", cm: est.waistCm, x1: 405, x2: 605, y: 428 },
      { key: "abdomenCm", label: "Barriga", cm: est.abdomenCm, x1: 392, x2: 628, y: 485 },
      { key: "hipCm", label: "Quadril", cm: est.hipCm, x1: 382, x2: 622, y: 555 },
      { key: "thighRightCm", label: "Coxa", cm: est.thighRightCm, x1: 412, x2: 595, y: 672 },
      { key: "calfCm", label: "Panturrilha", cm: est.calfCm, x1: 440, x2: 562, y: 832 },
    ];
  }
  return [
    { key: "chestCm", label: "Dorsal", cm: est.chestCm, x1: 342, x2: 658, y: 318 },
    { key: "waistCm", label: "Cintura", cm: est.waistCm, x1: 378, x2: 622, y: 432 },
    { key: "hipCm", label: "Glúteos", cm: est.hipCm, x1: 348, x2: 652, y: 552 },
    { key: "thighRightCm", label: "Coxa D", cm: est.thighRightCm, x1: 360, x2: 492, y: 668 },
    { key: "thighLeftCm", label: "Coxa E", cm: est.thighLeftCm, x1: 508, x2: 640, y: 668 },
    { key: "calfCm", label: "Panturrilha", cm: est.calfCm, x1: 525, x2: 620, y: 830 },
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

  // Determine torso centerline in viewBox pixels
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
          vbW * 0.25,
          vbW * 0.75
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
      const halfW = Math.max(24, (((tr.x2 - tr.x1) / 1000) * vbW) / 2);
      return { y: sy, halfW, fromTrace: true };
    }
    return {
      y: fallbackYNorm * vbH,
      halfW: fallbackHalfWNorm * vbW,
      fromTrace: false,
    };
  };

  const isSide = config.angle === "side";

  const chest = getBand("chestCm", 0.31, isSide ? 0.115 : 0.165);
  const neck = getBand("neckCm", Math.max(0.16, chest.y / vbH - 0.105), 0.055);
  const waist = getBand("waistCm", Math.min(0.5, chest.y / vbH + 0.11), isSide ? 0.105 : 0.13);
  const abdomen = getBand(
    "abdomenCm",
    Math.min(0.56, waist.y / vbH + 0.055),
    isSide ? 0.115 : 0.138
  );
  const hip = getBand("hipCm", Math.min(0.64, abdomen.y / vbH + 0.068), isSide ? 0.12 : 0.155);

  // Thigh outer half-width (combining left & right thighs when present)
  const thighR = byKey.get("thighRightCm");
  const thighL = byKey.get("thighLeftCm");
  let thighY = Math.min(vbH * 0.76, hip.y + vbH * 0.115);
  let thighHalfW = (isSide ? 0.095 : 0.145) * vbW;
  if (thighR && thighL && !isSide) {
    thighY = (((thighR.y + thighL.y) / 2) / 1000) * vbH;
    const minX = Math.min(thighR.x1, thighL.x1);
    const maxX = Math.max(thighR.x2, thighL.x2);
    thighHalfW = Math.max(40, (((maxX - minX) / 1000) * vbW) / 2);
  } else if (thighR || thighL) {
    const tr = (thighR || thighL)!;
    thighY = (tr.y / 1000) * vbH;
    thighHalfW = isSide
      ? Math.max(30, (((tr.x2 - tr.x1) / 1000) * vbW) / 2)
      : Math.max(45, (((tr.x2 - tr.x1) / 1000) * vbW) * 1.05);
  }

  const calfBand = getBand(
    "calfCm",
    Math.min(0.88, thighY / vbH + 0.145),
    isSide ? 0.06 : 0.105
  );
  const calfHalfW = isSide
    ? calfBand.halfW
    : calfBand.fromTrace
    ? Math.max(calfBand.halfW * 1.3, thighHalfW * 0.66)
    : calfBand.halfW;

  const s = target.zoneScale;

  // Vertical anchor points ensuring strict monotonic top -> bottom progression
  const yHead = clamp(neck.y - vbH * 0.075, vbH * 0.06, vbH * 0.24);
  const yNeck = clamp(neck.y, yHead + 24, vbH * 0.3);
  const yShoulder = clamp(yNeck + (chest.y - yNeck) * 0.45, yNeck + 18, chest.y - 8);
  const yChest = Math.max(yShoulder + 14, chest.y);
  const yWaist = Math.max(yChest + 24, waist.y);
  const yAbdomen = Math.max(yWaist + 18, abdomen.y);
  const yHip = Math.max(yAbdomen + 22, hip.y);
  const yThigh = Math.max(yHip + 34, thighY);
  const yCalf = clamp(Math.max(yThigh + 48, calfBand.y), yThigh + 48, vbH * 0.93);
  const yAnkle = clamp(yCalf + vbH * 0.06, yCalf + 18, vbH * 0.97);

  let silhouettePath = "";
  let shoulderBar = { x1: cx - 90, x2: cx + 90, y: yShoulder };
  let hipBar = { x1: cx - 80, x2: cx + 80, y: yHip };
  const directionCues: IdealGeometry["directionCues"] = [];

  if (!isSide) {
    // Symmetric Ideal Front / Back Silhouette fitted around the user's centerline
    const wNeck = clamp(neck.halfW * s.neck, 24, vbW * 0.12);
    const wShoulder = clamp(
      chest.halfW * (config.sex === "M" ? 1.12 : 1.04) * s.chest,
      70,
      vbW * 0.34
    );
    const wChest = clamp(chest.halfW * s.chest, 62, vbW * 0.31);
    const wWaist = clamp(waist.halfW * s.waist, 46, vbW * 0.28);
    const wAbdomen = clamp(abdomen.halfW * s.abdomen, 48, vbW * 0.29);
    const wHip = clamp(hip.halfW * s.hip, 60, vbW * 0.32);
    const wThigh = clamp(thighHalfW * s.thigh, 54, vbW * 0.3);
    const wCalf = clamp(calfHalfW * s.calf, 40, vbW * 0.24);
    const wAnkle = clamp(wCalf * 0.65, 28, vbW * 0.18);

    shoulderBar = { x1: cx - wShoulder, x2: cx + wShoulder, y: yShoulder };
    hipBar = { x1: cx - wHip, x2: cx + wHip, y: yHip };

    // Smooth anatomical left->bottom->right closed silhouette path
    const rightPts: [number, number][] = [
      [cx + wNeck, yNeck],
      [cx + wShoulder, yShoulder],
      [cx + wChest, yChest],
      [cx + wWaist, yWaist],
      [cx + wAbdomen, yAbdomen],
      [cx + wHip, yHip],
      [cx + wThigh, yThigh],
      [cx + wCalf, yCalf],
      [cx + wAnkle, yAnkle],
    ];
    const leftPts: [number, number][] = [
      [cx - wAnkle, yAnkle],
      [cx - wCalf, yCalf],
      [cx - wThigh, yThigh],
      [cx - wHip, yHip],
      [cx - wAbdomen, yAbdomen],
      [cx - wWaist, yWaist],
      [cx - wChest, yChest],
      [cx - wShoulder, yShoulder],
      [cx - wNeck, yNeck],
    ];

    const buildSmoothChain = (pts: [number, number][]) => {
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
    };

    silhouettePath =
      `M ${(cx - wNeck).toFixed(1)} ${yNeck.toFixed(1)} ` +
      `Q ${cx.toFixed(1)} ${(yNeck - 16).toFixed(1)} ${(cx + wNeck).toFixed(
        1
      )} ${yNeck.toFixed(1)}` +
      buildSmoothChain(rightPts) +
      ` Q ${cx.toFixed(1)} ${(yAnkle + 14).toFixed(1)} ${(cx - wAnkle).toFixed(
        1
      )} ${yAnkle.toFixed(1)}` +
      buildSmoothChain(leftPts) +
      " Z";

    if (target.mode === "lose") {
      // Inward arrows on waist & abdomen showing where to reduce
      directionCues.push(
        { x: cx - wWaist - 16, y: yWaist, dir: "in-right" },
        { x: cx + wWaist + 16, y: yWaist, dir: "in-left" },
        { x: cx - wAbdomen - 16, y: yAbdomen, dir: "in-right" },
        { x: cx + wAbdomen + 16, y: yAbdomen, dir: "in-left" }
      );
    } else if (target.mode === "gain") {
      // Outward arrows on chest/shoulders & thighs showing where to build volume
      directionCues.push(
        { x: cx - wChest - 10, y: yChest, dir: "out-left" },
        { x: cx + wChest + 10, y: yChest, dir: "out-right" },
        { x: cx - wThigh - 10, y: yThigh, dir: "out-left" },
        { x: cx + wThigh + 10, y: yThigh, dir: "out-right" }
      );
    } else {
      directionCues.push(
        { x: cx - wWaist - 14, y: yWaist, dir: "in-right" },
        { x: cx + wWaist + 14, y: yWaist, dir: "in-left" }
      );
    }
  } else {
    // Ideal Erect Side Profile Silhouette (aligned ear -> shoulder -> hip -> ankle)
    const frontChest = clamp(chest.halfW * s.chest, 42, vbW * 0.22);
    const backChest = clamp(chest.halfW * 0.84 * s.chest, 34, vbW * 0.19);
    const frontWaist = clamp(waist.halfW * s.waist * 0.88, 30, vbW * 0.19);
    const backWaist = clamp(waist.halfW * 0.72, 26, vbW * 0.16);
    const frontAbdomen = clamp(abdomen.halfW * s.abdomen * 0.86, 30, vbW * 0.19);
    const backHip = clamp(hip.halfW * s.hip * 0.96, 38, vbW * 0.22);
    const frontHip = clamp(hip.halfW * 0.78 * s.waist, 30, vbW * 0.18);
    const frontThigh = clamp(thighHalfW * s.thigh * 0.92, 32, vbW * 0.19);
    const backThigh = clamp(thighHalfW * s.thigh * 0.84, 28, vbW * 0.17);
    const wCalf = clamp(calfHalfW * s.calf, 24, vbW * 0.14);

    shoulderBar = { x1: cx - backChest, x2: cx + frontChest, y: yShoulder };
    hipBar = { x1: cx - backHip, x2: cx + frontHip, y: yHip };

    const frontPts: [number, number][] = [
      [cx + 26, yNeck],
      [cx + frontChest, yChest],
      [cx + frontWaist, yWaist],
      [cx + frontAbdomen, yAbdomen],
      [cx + frontHip, yHip],
      [cx + frontThigh, yThigh],
      [cx + wCalf * 0.78, yCalf],
      [cx + wCalf * 0.52, yAnkle],
    ];
    const backPts: [number, number][] = [
      [cx - wCalf * 0.55, yAnkle],
      [cx - wCalf * 0.95, yCalf],
      [cx - backThigh, yThigh],
      [cx - backHip, yHip],
      [cx - backWaist, yAbdomen],
      [cx - backWaist * 0.92, yWaist],
      [cx - backChest, yChest],
      [cx - 28, yNeck],
    ];

    const buildSmoothChain = (pts: [number, number][]) => {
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
    };

    silhouettePath =
      `M ${(cx - 28).toFixed(1)} ${yNeck.toFixed(1)} ` +
      `Q ${cx.toFixed(1)} ${(yNeck - 16).toFixed(1)} ${(cx + 26).toFixed(
        1
      )} ${yNeck.toFixed(1)}` +
      buildSmoothChain(frontPts) +
      ` L ${(cx - wCalf * 0.55).toFixed(1)} ${yAnkle.toFixed(1)}` +
      buildSmoothChain(backPts) +
      " Z";

    if (target.mode === "lose" || target.mode === "recomp") {
      directionCues.push({
        x: cx + frontAbdomen + 18,
        y: yAbdomen,
        dir: "in-left",
      });
    } else {
      directionCues.push(
        { x: cx + frontChest + 12, y: yChest, dir: "out-right" },
        { x: cx - backHip - 12, y: yHip, dir: "out-left" }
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
  const edgePad = compact ? 18 : 22;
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

  // Ensure cached photos immediately synchronize naturalWidth/Height so SVG overlays never drift
  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
      setNaturalSize({
        w: img.naturalWidth,
        h: img.naturalHeight,
      });
    }
  }, [src]);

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
    () => (showTraces ? computeTraceLayout(traces, vbW, vbH, compact) : []),
    [showTraces, traces, vbW, vbH, compact]
  );

  const idealGeo = useMemo(() => {
    if (!idealConfig?.showIdealShadow) return null;
    return buildIdealGeometry(traces, idealConfig, vbW, vbH);
  }, [traces, idealConfig, vbW, vbH]);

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
          onLoad={(e) => {
            const img = e.currentTarget;
            if (img.naturalWidth > 0 && img.naturalHeight > 0) {
              setNaturalSize({
                w: img.naturalWidth,
                h: img.naturalHeight,
              });
            }
          }}
          onClick={onImageClick}
          className={`block w-full h-full object-contain ${
            onImageClick ? "cursor-pointer" : ""
          }`}
        />

        {hasAnyOverlay && (
          <svg
            viewBox={`0 0 ${vbW} ${vbH}`}
            preserveAspectRatio="xMidYMid meet"
            aria-label="Sombra de peso e postura ideal em verde e traços de circunferência sobre a foto"
            className="absolute inset-0 z-10 w-full h-full pointer-events-none"
          >
            <defs>
              <linearGradient id={gradientId} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#22C55E" stopOpacity="0.26" />
                <stop offset="50%" stopColor="#10B981" stopOpacity="0.18" />
                <stop offset="100%" stopColor="#10B981" stopOpacity="0.10" />
              </linearGradient>
            </defs>

            {/* LAYER 1: Green Ideal Weight & Posture Silhouette Shadow */}
            {idealGeo && (
              <g aria-label="Sombra verde de peso e postura ideal">
                {/* Soft dark contrast halo under green ideal contour */}
                <path
                  d={idealGeo.silhouettePath}
                  fill={`url(#${gradientId})`}
                  stroke="rgba(5, 46, 22, 0.72)"
                  strokeWidth={compact ? 11 : 8.5}
                  strokeLinejoin="round"
                />

                {/* Crisp emerald green dashed ideal contour */}
                <path
                  d={idealGeo.silhouettePath}
                  fill="none"
                  stroke="#22C55E"
                  strokeWidth={compact ? 5.2 : 4}
                  strokeDasharray="16 10"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                {/* Ideal Posture Plumb Line (Vertical Spine / Symmetry Axis) */}
                <line
                  x1={idealGeo.postureLine.x}
                  y1={idealGeo.postureLine.y1}
                  x2={idealGeo.postureLine.x}
                  y2={idealGeo.postureLine.y2}
                  stroke="rgba(5, 46, 22, 0.65)"
                  strokeWidth={compact ? 6.5 : 5}
                />
                <line
                  x1={idealGeo.postureLine.x}
                  y1={idealGeo.postureLine.y1}
                  x2={idealGeo.postureLine.x}
                  y2={idealGeo.postureLine.y2}
                  stroke="#34D399"
                  strokeWidth={compact ? 3.2 : 2.5}
                  strokeDasharray="10 8"
                />

                {/* Ideal Level Shoulders & Pelvis Alignment Guides */}
                <line
                  x1={idealGeo.shoulderBar.x1}
                  y1={idealGeo.shoulderBar.y}
                  x2={idealGeo.shoulderBar.x2}
                  y2={idealGeo.shoulderBar.y}
                  stroke="#34D399"
                  strokeWidth={compact ? 3 : 2.2}
                  strokeDasharray="6 6"
                  opacity={0.85}
                />
                <line
                  x1={idealGeo.hipBar.x1}
                  y1={idealGeo.hipBar.y}
                  x2={idealGeo.hipBar.x2}
                  y2={idealGeo.hipBar.y}
                  stroke="#34D399"
                  strokeWidth={compact ? 2.6 : 2}
                  strokeDasharray="6 6"
                  opacity={0.78}
                />

                {/* Glowing green posture alignment nodes */}
                {idealGeo.postureNodes.map((node, idx) => (
                  <g key={`${node.label}_${idx}`}>
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r={compact ? 10 : 8}
                      fill="rgba(5, 46, 22, 0.85)"
                    />
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r={compact ? 6 : 4.8}
                      fill="#4ADE80"
                    />
                  </g>
                ))}

                {/* Visual Direction Chevrons (inward = lose/reduce, outward = gain volume) */}
                {idealGeo.directionCues.map((cue, idx) => (
                  <g key={`cue_${idx}`}>
                    <path
                      d={renderChevronPath(cue.x, cue.y, cue.dir, compact ? 16 : 13)}
                      fill="none"
                      stroke="rgba(5, 46, 22, 0.85)"
                      strokeWidth={compact ? 8 : 6.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d={renderChevronPath(cue.x, cue.y, cue.dir, compact ? 16 : 13)}
                      fill="none"
                      stroke="#4ADE80"
                      strokeWidth={compact ? 4.2 : 3.4}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </g>
                ))}

                {/* Top-left compact green HUD pill showing target weight/posture */}
                {(() => {
                  const fs = compact ? 23 : 20;
                  const txt = idealGeo.badgeText;
                  const boxW = Math.min(vbW - 36, Math.max(190, txt.length * fs * 0.58 + 38));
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
                        r={5.5}
                        fill="#4ADE80"
                      />
                      <text
                        x={bx + 32}
                        y={by + boxH / 2 + fs * 0.34}
                        textAnchor="start"
                        fill="#DCFCE7"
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

            {/* LAYER 2: Permanent Circumference Measurement Traces ON TOP of the Photo */}
            {hasVisibleTraces &&
              layout.map((item) => {
                const isHighlighted = highlightedKey === item.trace.key;
                const isDimmed =
                  highlightedKey !== null && highlightedKey !== item.trace.key;

                const backPath = `M ${item.sx1} ${item.sy} Q ${item.midX} ${
                  item.sy - item.arcDepth * 0.65
                } ${item.sx2} ${item.sy}`;
                const frontPath = `M ${item.sx1} ${item.sy} Q ${item.midX} ${
                  item.sy + item.arcDepth
                } ${item.sx2} ${item.sy}`;

                const strokeW = isHighlighted
                  ? compact
                    ? 8
                    : 6.5
                  : compact
                  ? 5.5
                  : 4.5;
                const pinR = isHighlighted
                  ? compact
                    ? 11
                    : 9
                  : compact
                  ? 8
                  : 6.5;

                const tagText =
                  !compact || isHighlighted
                    ? `${item.trace.label} ${item.trace.cm.toFixed(1)}cm`
                    : `${item.trace.cm.toFixed(0)}cm`;
                const fontSize = compact ? (isHighlighted ? 28 : 25) : 23;
                const charW = fontSize * 0.58;
                const pillW = Math.max(
                  compact ? 84 : 112,
                  tagText.length * charW + 24
                );
                const pillH = compact ? 36 : 32;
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
                    {/* Back dashed circumference arc */}
                    <path
                      d={backPath}
                      fill="none"
                      stroke={item.color}
                      strokeWidth={strokeW * 0.65}
                      strokeDasharray="10 8"
                      strokeLinecap="round"
                      opacity={0.45}
                    />

                    {/* Dark contrast halo */}
                    <path
                      d={frontPath}
                      fill="none"
                      stroke="rgba(11, 11, 13, 0.86)"
                      strokeWidth={strokeW + 4.5}
                      strokeLinecap="round"
                    />

                    {/* Front solid circumference arc */}
                    <path
                      d={frontPath}
                      fill="none"
                      stroke={item.color}
                      strokeWidth={strokeW}
                      strokeLinecap="round"
                    />

                    {/* Interactive hit target */}
                    {onSelectTrace && (
                      <path
                        d={frontPath}
                        fill="none"
                        stroke="transparent"
                        strokeWidth={34}
                        className="pointer-events-auto cursor-pointer"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectTrace(item.trace.key);
                        }}
                      />
                    )}

                    {/* Endpoint anchor pins */}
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

  // Background + photo
  ctx.fillStyle = "#0B0B0D";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, w, h);

  const vbW = 1000;
  const vbH = Math.round((h / w) * vbW);
  const scaleX = w / vbW;
  const scaleY = h / vbH;

  // Layer 1: Draw Green Ideal Weight & Posture Silhouette Shadow if enabled
  if (params.idealConfig?.showIdealShadow) {
    const geo = buildIdealGeometry(params.traces || [], params.idealConfig, vbW, vbH);
    ctx.save();
    ctx.scale(scaleX, scaleY);

    const path2d = new Path2D(geo.silhouettePath);
    const grad = ctx.createLinearGradient(0, geo.postureLine.y1, 0, geo.postureLine.y2);
    grad.addColorStop(0, "rgba(34, 197, 94, 0.25)");
    grad.addColorStop(0.5, "rgba(16, 185, 129, 0.18)");
    grad.addColorStop(1, "rgba(16, 185, 129, 0.10)");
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

    // Posture plumb line
    ctx.beginPath();
    ctx.moveTo(geo.postureLine.x, geo.postureLine.y1);
    ctx.lineTo(geo.postureLine.x, geo.postureLine.y2);
    ctx.strokeStyle = "#34D399";
    ctx.lineWidth = 2.6;
    ctx.setLineDash([10, 8]);
    ctx.stroke();

    // Shoulder & hip level bars
    for (const bar of [geo.shoulderBar, geo.hipBar]) {
      ctx.beginPath();
      ctx.moveTo(bar.x1, bar.y);
      ctx.lineTo(bar.x2, bar.y);
      ctx.strokeStyle = "#34D399";
      ctx.lineWidth = 2.2;
      ctx.setLineDash([6, 6]);
      ctx.stroke();
    }

    // Posture nodes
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

    // Direction cues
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

    // Top-left green badge
    const fs = 20;
    const txt = geo.badgeText;
    const boxW = Math.min(vbW - 36, Math.max(190, txt.length * fs * 0.58 + 38));
    const boxH = 34;
    ctx.beginPath();
    ctx.roundRect(18, 16, boxW, boxH, 10);
    ctx.fillStyle = "rgba(5, 46, 22, 0.88)";
    ctx.fill();
    ctx.strokeStyle = "#22C55E";
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(36, 16 + boxH / 2, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = "#4ADE80";
    ctx.fill();

    ctx.fillStyle = "#DCFCE7";
    ctx.font = `700 ${fs}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(txt, 50, 16 + boxH / 2 + 1);

    ctx.restore();
  }

  // Layer 2: Draw circumference traces scaled to native image pixels
  const layout = computeTraceLayout(params.traces || [], vbW, vbH, false);

  for (const item of layout) {
    const x1 = item.sx1 * scaleX;
    const x2 = item.sx2 * scaleX;
    const y = item.sy * scaleY;
    const midX = item.midX * scaleX;
    const arcD = item.arcDepth * scaleY;
    const strokeW = Math.max(2.5, w * 0.0045);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x1, y);
    ctx.quadraticCurveTo(midX, y - arcD * 0.65, x2, y);
    ctx.strokeStyle = item.color;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = strokeW * 0.7;
    ctx.setLineDash([8 * scaleX, 6 * scaleX]);
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x1, y);
    ctx.quadraticCurveTo(midX, y + arcD, x2, y);
    ctx.strokeStyle = "rgba(11, 11, 13, 0.85)";
    ctx.lineWidth = strokeW + 4;
    ctx.lineCap = "round";
    ctx.stroke();

    ctx.strokeStyle = item.color;
    ctx.lineWidth = strokeW;
    ctx.stroke();
    ctx.restore();

    const pinR = Math.max(4, w * 0.0065);
    for (const px of [x1, x2]) {
      ctx.beginPath();
      ctx.arc(px, y, pinR + 2, 0, Math.PI * 2);
      ctx.fillStyle = "#0B0B0D";
      ctx.fill();

      ctx.beginPath();
      ctx.arc(px, y, pinR, 0, Math.PI * 2);
      ctx.fillStyle = item.color;
      ctx.fill();
    }

    const tagText = `${item.trace.label} ${item.trace.cm.toFixed(1)} cm`;
    const fontSize = Math.max(13, Math.round(w * 0.021));
    ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    const textMetrics = ctx.measureText(tagText);
    const padX = Math.round(fontSize * 0.6);
    const pillW = Math.round(textMetrics.width + padX * 2);
    const pillH = Math.round(fontSize * 1.65);

    const anchorX = item.anchorX * scaleX;
    const labelY = item.labelY * scaleY;
    const labelEdgeX = item.labelX * scaleX;
    const pillX =
      item.labelSide === "left"
        ? Math.max(10, labelEdgeX)
        : Math.min(w - pillW - 10, labelEdgeX - pillW);
    const pillY = Math.max(
      10,
      Math.min(h - pillH - 10, labelY - pillH / 2)
    );
    const leaderEndX = item.labelSide === "left" ? pillX + pillW : pillX;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(anchorX, y);
    ctx.lineTo(leaderEndX, pillY + pillH / 2);
    ctx.strokeStyle = item.color;
    ctx.lineWidth = Math.max(1.5, w * 0.0022);
    ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.restore();

    const radius = 6;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, radius);
    ctx.fillStyle = "rgba(11, 11, 13, 0.90)";
    ctx.fill();
    ctx.strokeStyle = item.color;
    ctx.lineWidth = Math.max(1.5, w * 0.0022);
    ctx.stroke();

    ctx.fillStyle = "#FFFFFF";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(tagText, pillX + pillW / 2, pillY + pillH / 2 + 1);
    ctx.restore();
  }

  // Clean dark footer stamp
  ctx.fillStyle = "#151518";
  ctx.fillRect(0, h, w, footerH);
  ctx.strokeStyle = "#26262B";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h + 0.5);
  ctx.lineTo(w, h + 0.5);
  ctx.stroke();

  const footerFont = Math.max(13, Math.round(footerH * 0.28));
  ctx.fillStyle = "#FF6B00";
  ctx.font = `800 ${footerFont}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(
    `Personal Nutri Fit · ${params.angleLabel}`,
    Math.round(w * 0.03),
    h + footerH / 2
  );

  const metaParts = [params.weekLabel, params.dateLabel, params.weightLabel]
    .filter(Boolean)
    .join(" · ");
  ctx.fillStyle = "#D4D4D8";
  ctx.font = `600 ${footerFont}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textAlign = "right";
  ctx.fillText(metaParts, w - Math.round(w * 0.03), h + footerH / 2);

  const dataUrl = canvas.toDataURL("image/png");
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download =
    params.fileName ||
    `evolucao-${params.angleLabel.toLowerCase()}-${params.dateLabel.replace(
      /\//g,
      "-"
    )}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
