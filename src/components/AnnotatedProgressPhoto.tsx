import React, { useEffect, useMemo, useRef, useState } from "react";
import { EdgeDetectionConfig } from "../utils/bodyEdgeDetection";
import {
  analyzeBodyWithHybridVision,
  estimateCircumferenceCmFromSpan,
  HybridBodyAnalysisResult,
} from "../utils/mediapipeBodyVision";
import { BodyMeasurement } from "../types";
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
      {
        id: "armRightCm",
        key: "armRightCm",
        label: "Braço D",
        cm: est.armRightCm,
        x1: clamp(Math.round(cx - hw * 1.42), 24, 920),
        y1: 278,
        x2: clamp(Math.round(cx - hw * 1.06), 48, 950),
        y2: 278,
        y: 278,
      },
      {
        id: "armLeftCm",
        key: "armLeftCm",
        label: "Braço E",
        cm: est.armLeftCm,
        x1: clamp(Math.round(cx + hw * 1.06), 50, 950),
        y1: 278,
        x2: clamp(Math.round(cx + hw * 1.42), 74, 976),
        y2: 278,
        y: 278,
      },
      { ...mk("neckCm", "Pescoço", est.neckCm, 0.34, 0.34, 215), id: "neckCm" },
      { ...mk("chestCm", "Peito", est.chestCm, 1.0, 1.0, 315), id: "chestCm" },
      { ...mk("waistCm", "Cintura", est.waistCm, 0.86, 0.86, 425), id: "waistCm" },
      { ...mk("abdomenCm", "Abdômen", est.abdomenCm, 0.92, 0.92, 485), id: "abdomenCm" },
      { ...mk("hipCm", "Quadril", est.hipCm, 0.98, 0.98, 558), id: "hipCm" },
      {
        id: "thighRightCm",
        key: "thighRightCm",
        label: "Coxa D",
        cm: est.thighRightCm,
        x1: clamp(Math.round(cx - hw * 0.92), 30, 920),
        x2: clamp(Math.round(cx - hw * 0.08), 60, 940),
        y: 675,
      },
      {
        id: "thighLeftCm",
        key: "thighLeftCm",
        label: "Coxa E",
        cm: est.thighLeftCm,
        x1: clamp(Math.round(cx + hw * 0.08), 50, 940),
        x2: clamp(Math.round(cx + hw * 0.92), 80, 970),
        y: 675,
      },
      {
        id: "calfRight",
        key: "calfCm",
        label: "Panturrilha D",
        cm: est.calfCm,
        x1: clamp(Math.round(cx - hw * 0.68), 30, 920),
        x2: clamp(Math.round(cx - hw * 0.14), 50, 940),
        y: 830,
      },
      {
        id: "calfLeft",
        key: "calfCm",
        label: "Panturrilha E",
        cm: est.calfCm,
        x1: clamp(Math.round(cx + hw * 0.14), 50, 940),
        x2: clamp(Math.round(cx + hw * 0.68), 80, 970),
        y: 830,
      },
    ];
  }
  if (angle === "side") {
    return [
      { ...mk("chestCm", "Peito", est.chestCm, 0.95, 0.85, 318), id: "chestCm" },
      { ...mk("waistCm", "Cintura", est.waistCm, 0.9, 0.82, 428), id: "waistCm" },
      { ...mk("abdomenCm", "Abdômen", est.abdomenCm, 1.04, 0.82, 488), id: "abdomenCm" },
      { ...mk("hipCm", "Quadril", est.hipCm, 0.85, 0.95, 560), id: "hipCm" },
      { ...mk("thighRightCm", "Coxa", est.thighRightCm, 0.72, 0.72, 678), id: "thighRightCm" },
      { ...mk("calfCm", "Panturrilha", est.calfCm, 0.48, 0.54, 832), id: "calfSide" },
    ];
  }
  return [
    { ...mk("chestCm", "Dorsal", est.chestCm, 1.0, 1.0, 315), id: "chestCm" },
    { ...mk("waistCm", "Cintura", est.waistCm, 0.86, 0.86, 430), id: "waistCm" },
    { ...mk("hipCm", "Quadril", est.hipCm, 0.98, 0.98, 558), id: "hipCm" },
    {
      id: "thighRightCm",
      key: "thighRightCm",
      label: "Coxa D",
      cm: est.thighRightCm,
      x1: clamp(Math.round(cx - hw * 0.92), 30, 920),
      x2: clamp(Math.round(cx - hw * 0.08), 60, 940),
      y: 675,
    },
    {
      id: "thighLeftCm",
      key: "thighLeftCm",
      label: "Coxa E",
      cm: est.thighLeftCm,
      x1: clamp(Math.round(cx + hw * 0.08), 50, 940),
      x2: clamp(Math.round(cx + hw * 0.92), 80, 970),
      y: 675,
    },
    {
      id: "calfRight",
      key: "calfCm",
      label: "Panturrilha D",
      cm: est.calfCm,
      x1: clamp(Math.round(cx - hw * 0.68), 30, 920),
      x2: clamp(Math.round(cx - hw * 0.14), 50, 940),
      y: 830,
    },
    {
      id: "calfLeft",
      key: "calfCm",
      label: "Panturrilha E",
      cm: est.calfCm,
      x1: clamp(Math.round(cx + hw * 0.14), 50, 940),
      x2: clamp(Math.round(cx + hw * 0.68), 80, 970),
      y: 830,
    },
  ];
}

/**
 * Generates anthropometric baseline seed traces for ANY photo date that does not yet have
 * saved Gemini AI measurements. MediaPipe immediately snaps these seeds to the exact skin
 * contour of that specific photo and recalculates real visual cm from the segmented span.
 */
export function buildAutoSeedTracesForAngle(
  angle: PhotoAngle,
  weightKg: number,
  heightCm: number,
  sex: "M" | "F",
  refMeasurement?: BodyMeasurement
): CircumferenceTraceLine[] {
  const safeW = clamp(Number(weightKg) || 78, 38, 240);
  const safeH = clamp(Number(heightCm) || 172, 130, 225);
  const bmi = safeW / Math.pow(safeH / 100, 2);
  const scale = clamp(Math.sqrt(bmi / 24.5), 0.78, 1.48);
  const isFemale = sex === "F";

  const pick = (v: number | undefined, fallback: number): number =>
    typeof v === "number" && Number.isFinite(v) && v > 0
      ? Number(v.toFixed(1))
      : Number(fallback.toFixed(1));

  const syntheticEst: AiBodyMeasurementsEstimate = {
    bodyDetected: true,
    neckCm: pick(refMeasurement?.neckCm, (isFemale ? 33.5 : 39.5) * scale),
    chestCm: pick(refMeasurement?.chestCm, (isFemale ? 90 : 102) * scale),
    waistCm: pick(refMeasurement?.waistCm, (isFemale ? 74 : 88) * scale),
    abdomenCm: pick(refMeasurement?.abdomenCm, (isFemale ? 81 : 94) * scale),
    hipCm: pick(refMeasurement?.hipCm, (isFemale ? 99 : 100) * scale),
    armRightCm: pick(
      refMeasurement?.armRightCm ?? refMeasurement?.armCm,
      (isFemale ? 29 : 35) * scale
    ),
    armLeftCm: pick(
      refMeasurement?.armLeftCm ?? refMeasurement?.armRightCm ?? refMeasurement?.armCm,
      (isFemale ? 29 : 35) * scale
    ),
    thighRightCm: pick(
      refMeasurement?.thighRightCm ?? refMeasurement?.thighCm,
      (isFemale ? 56 : 58) * scale
    ),
    thighLeftCm: pick(
      refMeasurement?.thighLeftCm ?? refMeasurement?.thighRightCm ?? refMeasurement?.thighCm,
      (isFemale ? 56 : 58) * scale
    ),
    calfCm: pick(refMeasurement?.calfCm, (isFemale ? 35.5 : 38.5) * scale),
    confidence: "media",
    anglesAnalyzed: [angle],
    visualSummary: "",
    analyzedAt: "",
  };

  return buildFallbackTracesForAngle(angle, syntheticEst);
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
  traceId: string;
  trace: CircumferenceTraceLine;
  color: string;
  sx1: number;
  sy1: number;
  sx2: number;
  sy2: number;
  sy: number;
  midX: number;
  midY: number;
  spanW: number;
  tickDx: number;
  tickDy: number;
  labelSide: "left" | "right";
  labelX: number;
  labelY: number;
  anchorX: number;
  anchorY: number;
}

function getTraceUniqueId(trace: CircumferenceTraceLine, index: number): string {
  return trace.id || `${trace.key}_${index}`;
}

function computeTraceLayout(
  traces: CircumferenceTraceLine[],
  vbW: number,
  vbH: number,
  compact: boolean
): PositionedTrace[] {
  if (!traces.length) return [];

  const badgeH = compact ? 36 : 33;
  const minGapY = compact ? 42 : 38;
  const edgePad = compact ? 14 : 20;
  const topLeftSafeY = compact ? 82 : 76; // Clears top-left green HUD stamp
  const topRightSafeY = compact ? 38 : 34;

  // Separate Arm traces so they pin neatly in the upper external corners
  // and NEVER collide with Chest / Neck / Waist labels
  const armItems: Array<{ trace: CircumferenceTraceLine; origIdx: number }> = [];
  const bodyItems: Array<{ trace: CircumferenceTraceLine; origIdx: number }> = [];
  traces.forEach((trace, origIdx) => {
    if (trace.key === "armRightCm" || trace.key === "armLeftCm") {
      armItems.push({ trace, origIdx });
    } else {
      bodyItems.push({ trace, origIdx });
    }
  });

  bodyItems.sort((a, b) => a.trace.y - b.trace.y);

  const calfCount = traces.filter((t) => t.key === "calfCm").length;

  let lastLeftY = topLeftSafeY - minGapY;
  let lastRightY = topRightSafeY - minGapY;

  const positioned: PositionedTrace[] = [];

  const makeGeometry = (trace: CircumferenceTraceLine, origIdx: number) => {
    const sx1 = (trace.x1 / 1000) * vbW;
    const sy1 = ((trace.y1 ?? trace.y) / 1000) * vbH;
    const sx2 = (trace.x2 / 1000) * vbW;
    const sy2 = ((trace.y2 ?? trace.y) / 1000) * vbH;
    const midX = (sx1 + sx2) / 2;
    const midY = (sy1 + sy2) / 2;
    const dx = sx2 - sx1;
    const dy = sy2 - sy1;
    const spanLen = Math.max(16, Math.hypot(dx, dy));
    // Unit vector perpendicular to the caliper bar (vertical when line is horizontal, 90deg to biceps when angled)
    const tickDx = -dy / spanLen;
    const tickDy = dx / spanLen;
    return {
      traceId: getTraceUniqueId(trace, origIdx),
      sx1,
      sy1,
      sx2,
      sy2,
      sy: midY,
      midX,
      midY,
      spanW: spanLen,
      tickDx,
      tickDy,
    };
  };

  // 1. Place Arms in the upper external corners first
  for (const { trace, origIdx } of armItems) {
    const g = makeGeometry(trace, origIdx);
    const labelSide: "left" | "right" = g.midX <= vbW * 0.5 ? "left" : "right";
    const desiredY =
      labelSide === "left"
        ? Math.min(Math.max(topLeftSafeY, g.midY - 36), topLeftSafeY + 26)
        : Math.min(Math.max(topRightSafeY, g.midY - 46), topRightSafeY + 34);

    let labelY = desiredY;
    if (labelSide === "left") {
      if (labelY - lastLeftY < minGapY) labelY = lastLeftY + minGapY;
      lastLeftY = labelY;
    } else {
      if (labelY - lastRightY < minGapY) labelY = lastRightY + minGapY;
      lastRightY = labelY;
    }

    // Connect leader from whichever endpoint is closer to the outer edge
    const useP1 = labelSide === "left" ? g.sx1 <= g.sx2 : g.sx1 >= g.sx2;
    const anchorX = useP1 ? g.sx1 : g.sx2;
    const anchorY = useP1 ? g.sy1 : g.sy2;

    positioned.push({
      ...g,
      trace,
      color: getCircumferenceColor(trace.key),
      labelSide,
      labelX: labelSide === "left" ? edgePad : vbW - edgePad,
      labelY,
      anchorX,
      anchorY,
    });
  }

  // 2. Place Torso & Lower-limb traces flowing top-to-bottom with guaranteed vertical separation
  bodyItems.forEach(({ trace, origIdx }, idx) => {
    const g = makeGeometry(trace, origIdx);

    let labelSide: "left" | "right";
    if (trace.key === "thighRightCm" || trace.id === "calfRight") {
      labelSide = g.midX <= vbW * 0.52 ? "left" : "right";
    } else if (trace.key === "thighLeftCm" || trace.id === "calfLeft") {
      labelSide = g.midX >= vbW * 0.48 ? "right" : "left";
    } else if (trace.key === "calfCm" && calfCount >= 2) {
      labelSide = g.midX < vbW * 0.5 ? "left" : "right";
    } else {
      const spaceLeft = Math.min(g.sx1, g.sx2);
      const spaceRight = vbW - Math.max(g.sx1, g.sx2);
      if (Math.abs(spaceLeft - spaceRight) > 85) {
        labelSide = spaceRight >= spaceLeft ? "right" : "left";
      } else {
        // Alternate cleanly while avoiding piling onto the side with an arm badge
        if (trace.key === "neckCm" || trace.key === "chestCm") {
          labelSide = "right";
        } else {
          labelSide = idx % 2 === 0 ? "right" : "left";
        }
      }
    }

    const safeMinY = labelSide === "left" ? topLeftSafeY : topRightSafeY;
    let labelY = Math.max(safeMinY, g.midY);
    if (labelSide === "left") {
      if (labelY - lastLeftY < minGapY) {
        labelY = lastLeftY + minGapY;
      }
      labelY = Math.min(vbH - badgeH * 0.75, Math.max(safeMinY, labelY));
      lastLeftY = labelY;
    } else {
      if (labelY - lastRightY < minGapY) {
        labelY = lastRightY + minGapY;
      }
      labelY = Math.min(vbH - badgeH * 0.75, Math.max(safeMinY, labelY));
      lastRightY = labelY;
    }

    const useP1 = labelSide === "left" ? g.sx1 <= g.sx2 : g.sx1 >= g.sx2;
    const anchorX = useP1 ? g.sx1 : g.sx2;
    const anchorY = useP1 ? g.sy1 : g.sy2;

    positioned.push({
      ...g,
      trace,
      color: getCircumferenceColor(trace.key),
      labelSide,
      labelX: labelSide === "left" ? edgePad : vbW - edgePad,
      labelY,
      anchorX,
      anchorY,
    });
  });

  return positioned;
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
  aiMeasurements?: AiBodyMeasurementsEstimate;
  edgeConfig?: EdgeDetectionConfig;
  editable?: boolean;
  onTracesChange?: (updatedTraces: CircumferenceTraceLine[]) => void;
  onDetectionMeta?: (meta: {
    confidencePct: number;
    snappedCount: number;
    totalTraces: number;
    engine?: "mediapipe" | "sobel-fallback";
  }) => void;
  onAutoTracesMeasured?: (traces: CircumferenceTraceLine[]) => void;
  highlightedKey?: CircumferenceKey | null;
  onSelectTrace?: (key: CircumferenceKey) => void;
  onImageClick?: () => void;
  compact?: boolean;
  className?: string;
}

interface DragSession {
  traceId: string;
  handle: "p1" | "p2" | "mid";
  pointerId: number;
  startNormX: number;
  startNormY: number;
  origTrace: CircumferenceTraceLine;
}

export const AnnotatedProgressPhoto: React.FC<AnnotatedProgressPhotoProps> = ({
  src,
  alt,
  traces = [],
  usingFallbackTraces = false,
  showTraces,
  idealConfig,
  aiMeasurements,
  edgeConfig,
  editable = false,
  onTracesChange,
  onDetectionMeta,
  onAutoTracesMeasured,
  highlightedKey = null,
  onSelectTrace,
  onImageClick,
  compact = false,
  className = "",
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragSessionRef = useRef<DragSession | null>(null);
  const dragDraftRef = useRef<CircumferenceTraceLine[] | null>(null);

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
  const [imgLoadedTick, setImgLoadedTick] = useState(0);
  const [hybridResult, setHybridResult] =
    useState<HybridBodyAnalysisResult | null>(null);
  const [dragDraftTraces, setDragDraftTraces] = useState<
    CircumferenceTraceLine[] | null
  >(null);
  const [activeDragId, setActiveDragId] = useState<string | null>(null);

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
  const vbW = 1000;
  const vbH = useMemo(() => {
    if (naturalSize.w <= 0 || naturalSize.h <= 0) return 1333;
    return Math.max(
      400,
      Math.min(2500, Math.round((naturalSize.h / naturalSize.w) * vbW))
    );
  }, [naturalSize]);

  // Light signature so MediaPipe re-runs cleanly whenever manual calibrations or saved cm values change
  const tracesSignature = useMemo(
    () =>
      traces
        .map(
          (t) =>
            `${t.id || t.key}:${t.cm}:${t.manual ? `m${t.x1}_${t.y1 ?? t.y}_${t.x2}_${t.y2 ?? t.y}` : "a"}`
        )
        .join("|"),
    [traces]
  );

  // Reset cached MediaPipe analysis immediately whenever the photo or angle changes (e.g. switching Semana 1 -> Semana 2)
  // Also sync naturalSize if the browser served the image synchronously from cache (complete === true)
  useEffect(() => {
    setHybridResult(null);
    setDragDraftTraces(null);
    setActiveDragId(null);
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
      setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
      setImgLoadedTick((t) => t + 1);
    }
  }, [src, angle]);

  // Run Hybrid MediaPipe Pose Landmarker + Image Segmenter pipeline asynchronously
  useEffect(() => {
    const img = imgRef.current;
    if (!img || !img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0) {
      return;
    }

    let cancelled = false;
    void analyzeBodyWithHybridVision({
      img,
      baseTraces: traces,
      angle,
      heightCm: idealConfig?.heightCm ?? 175,
      vbW,
      vbH,
      aiMeasurements,
      edgeConfig,
    }).then((res) => {
      if (cancelled || !res) return;
      setHybridResult(res);
      if (res.traces.length > 0) {
        onAutoTracesMeasured?.(res.traces);
        if (onDetectionMeta) {
          onDetectionMeta({
            confidencePct: res.edgeConfidencePct,
            snappedCount: res.snappedCount,
            totalTraces: res.traces.length,
            engine: res.engine,
          });
        }
      }
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    src,
    imgLoadedTick,
    usingFallbackTraces,
    angle,
    tracesSignature,
    idealConfig?.heightCm,
    vbW,
    vbH,
    Boolean(aiMeasurements),
    edgeConfig?.sensitivity,
    edgeConfig?.smoothing,
    edgeConfig?.marginBias,
    edgeConfig?.showEdgeMap,
  ]);

  const effectiveTraces = useMemo(() => {
    if (hybridResult && hybridResult.traces.length > 0) {
      return hybridResult.traces;
    }
    return traces;
  }, [traces, hybridResult]);

  const displayedTraces = dragDraftTraces ?? effectiveTraces;

  const resolvedIdealConfig = useMemo<IdealBodyOverlayConfig | undefined>(() => {
    if (!idealConfig) return undefined;
    if (
      idealConfig.angle === "side" &&
      !idealConfig.sideFacing &&
      hybridResult?.sideFacing
    ) {
      return {
        ...idealConfig,
        sideFacing: hybridResult.sideFacing,
      };
    }
    return idealConfig;
  }, [idealConfig, hybridResult?.sideFacing]);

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

  const layout = useMemo(
    () => (showTraces ? computeTraceLayout(displayedTraces, vbW, vbH, compact) : []),
    [showTraces, displayedTraces, vbW, vbH, compact]
  );

  // Merge real MediaPipe segmented silhouette contour + anatomical posture landmarks
  // with target-weight metadata (falling back to buildIdealGeometry only if segmentation hasn't loaded yet)
  const renderedGreenMask = useMemo(() => {
    if (!resolvedIdealConfig?.showIdealShadow) return null;
    const fallbackGeo = buildIdealGeometry(
      displayedTraces,
      resolvedIdealConfig,
      vbW,
      vbH
    );

    if (hybridResult?.silhouettePath) {
      return {
        isSegmentedRealBody: true,
        silhouettePath: hybridResult.silhouettePath,
        postureLine: hybridResult.postureLine,
        shoulderBar: hybridResult.shoulderBar,
        hipBar: hybridResult.hipBar,
        postureNodes: hybridResult.postureNodes,
        directionCues: [] as IdealGeometry["directionCues"],
        badgeText: fallbackGeo.badgeText,
      };
    }

    return {
      isSegmentedRealBody: false,
      silhouettePath: fallbackGeo.silhouettePath,
      postureLine: fallbackGeo.postureLine,
      shoulderBar: {
        x1: fallbackGeo.shoulderBar.x1,
        y1: fallbackGeo.shoulderBar.y,
        x2: fallbackGeo.shoulderBar.x2,
        y2: fallbackGeo.shoulderBar.y,
      },
      hipBar: {
        x1: fallbackGeo.hipBar.x1,
        y1: fallbackGeo.hipBar.y,
        x2: fallbackGeo.hipBar.x2,
        y2: fallbackGeo.hipBar.y,
      },
      postureNodes: fallbackGeo.postureNodes,
      directionCues: fallbackGeo.directionCues,
      badgeText: fallbackGeo.badgeText,
    };
  }, [displayedTraces, resolvedIdealConfig, vbW, vbH, hybridResult]);

  // Pointer helpers for interactive circular drag handles (Calibração Fina)
  const clientToNorm = (
    clientX: number,
    clientY: number
  ): { nx: number; ny: number } | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const nx = clamp(Math.round(((clientX - rect.left) / rect.width) * 1000), 8, 992);
    const ny = clamp(Math.round(((clientY - rect.top) / rect.height) * 1000), 8, 992);
    return { nx, ny };
  };

  const handleStartDrag = (
    e: React.PointerEvent<SVGGElement>,
    item: PositionedTrace,
    handle: "p1" | "p2" | "mid"
  ) => {
    if (!editable) return;
    e.stopPropagation();
    e.preventDefault();
    const norm = clientToNorm(e.clientX, e.clientY);
    if (!norm) return;

    const svg = svgRef.current;
    if (svg) {
      try {
        svg.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unsupported
      }
    }

    const baseList = effectiveTraces.map((t, i) => ({
      ...t,
      id: getTraceUniqueId(t, i),
    }));
    const orig =
      baseList.find((t) => t.id === item.traceId) || {
        ...item.trace,
        id: item.traceId,
      };

    dragSessionRef.current = {
      traceId: item.traceId,
      handle,
      pointerId: e.pointerId,
      startNormX: norm.nx,
      startNormY: norm.ny,
      origTrace: { ...orig },
    };
    dragDraftRef.current = baseList;
    setDragDraftTraces(baseList);
    setActiveDragId(item.traceId);
    onSelectTrace?.(item.trace.key);
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const session = dragSessionRef.current;
    const draft = dragDraftRef.current;
    if (!session || !draft) return;

    const norm = clientToNorm(e.clientX, e.clientY);
    if (!norm) return;

    const isArm =
      session.origTrace.key === "armRightCm" ||
      session.origTrace.key === "armLeftCm";
    const bodyHeightNorm = hybridResult?.bodyHeightNorm ?? 840;
    const heightCm = idealConfig?.heightCm ?? 175;

    const nextList = draft.map((t, idx) => {
      const tid = getTraceUniqueId(t, idx);
      if (tid !== session.traceId) return t;

      const origY1 = session.origTrace.y1 ?? session.origTrace.y;
      const origY2 = session.origTrace.y2 ?? session.origTrace.y;
      let x1 = session.origTrace.x1;
      let y1 = origY1;
      let x2 = session.origTrace.x2;
      let y2 = origY2;

      if (session.handle === "p1") {
        if (isArm) {
          x1 = norm.nx;
          y1 = norm.ny;
          if (Math.hypot(x2 - x1, y2 - y1) < 16) {
            x1 = clamp(x2 - 16, 8, 992);
          }
        } else {
          x1 = clamp(norm.nx, 8, x2 - 14);
          y1 = session.origTrace.y;
          y2 = session.origTrace.y;
        }
      } else if (session.handle === "p2") {
        if (isArm) {
          x2 = norm.nx;
          y2 = norm.ny;
          if (Math.hypot(x2 - x1, y2 - y1) < 16) {
            x2 = clamp(x1 + 16, 8, 992);
          }
        } else {
          x2 = clamp(norm.nx, x1 + 14, 992);
          y1 = session.origTrace.y;
          y2 = session.origTrace.y;
        }
      } else {
        // Center anchor: shift vertically (and laterally for arms) while preserving span
        const dy = norm.ny - session.startNormY;
        const dx = isArm ? norm.nx - session.startNormX : 0;
        x1 = clamp(session.origTrace.x1 + dx, 8, 992);
        x2 = clamp(session.origTrace.x2 + dx, 8, 992);
        y1 = clamp(origY1 + dy, 12, 988);
        y2 = clamp(origY2 + dy, 12, 988);
      }

      const y = Math.round((y1 + y2) / 2);
      const recalculatedCm =
        session.handle === "mid"
          ? session.origTrace.cm
          : estimateCircumferenceCmFromSpan({
              x1,
              y1,
              x2,
              y2,
              vbW,
              vbH,
              bodyHeightNorm,
              heightCm,
              key: t.key,
              angle,
            });

      return {
        ...t,
        id: tid,
        x1,
        y1: isArm ? y1 : y,
        x2,
        y2: isArm ? y2 : y,
        y,
        cm: recalculatedCm,
        manual: true,
      };
    });

    dragDraftRef.current = nextList;
    setDragDraftTraces(nextList);
  };

  const handleSvgPointerEnd = (e: React.PointerEvent<SVGSVGElement>) => {
    const session = dragSessionRef.current;
    if (!session) return;

    const svg = svgRef.current;
    if (svg && svg.hasPointerCapture(e.pointerId)) {
      try {
        svg.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore release errors
      }
    }

    const committed = dragDraftRef.current;
    dragSessionRef.current = null;
    dragDraftRef.current = null;
    setActiveDragId(null);

    if (committed && onTracesChange) {
      onTracesChange(committed);
    }
    setDragDraftTraces(null);
  };

  const hasVisibleTraces = showTraces && layout.length > 0;
  const hasAnyOverlay = hasVisibleTraces || Boolean(renderedGreenMask);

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
            const el = e.currentTarget;
            if (el.naturalWidth > 0 && el.naturalHeight > 0) {
              setNaturalSize({ w: el.naturalWidth, h: el.naturalHeight });
              setImgLoadedTick((t) => t + 1);
            }
          }}
          onClick={editable ? undefined : onImageClick}
          className={`block w-full h-full ${
            fittedBox ? "object-fill" : "object-contain"
          } ${onImageClick && !editable ? "cursor-pointer" : ""}`}
        />

        {edgeConfig?.showEdgeMap && hybridResult?.edgePreviewDataUrl && (
          <img
            src={hybridResult.edgePreviewDataUrl}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 z-[5] w-full h-full object-fill pointer-events-none opacity-85"
          />
        )}

        {hasAnyOverlay && (
          <svg
            ref={svgRef}
            viewBox={`0 0 ${vbW} ${vbH}`}
            preserveAspectRatio="none"
            aria-label="Contorno corporal segmentado em verde e linhas de circunferência anatômicas sobre a foto"
            onPointerMove={handleSvgPointerMove}
            onPointerUp={handleSvgPointerEnd}
            onPointerCancel={handleSvgPointerEnd}
            className={`absolute inset-0 z-10 w-full h-full ${
              activeDragId ? "pointer-events-auto touch-none" : "pointer-events-none"
            }`}
          >
            <defs>
              <linearGradient id={gradientId} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#22C55E" stopOpacity="0.24" />
                <stop offset="50%" stopColor="#10B981" stopOpacity="0.16" />
                <stop offset="100%" stopColor="#10B981" stopOpacity="0.10" />
              </linearGradient>
            </defs>

            {/* LAYER 1: Real MediaPipe Segmented Green Dotted Silhouette Contour (including raised/lowered arms, profile & back) */}
            {renderedGreenMask && (
              <g aria-label="Contorno corporal verde segmentado por MediaPipe e guia postural">
                <path
                  d={renderedGreenMask.silhouettePath}
                  fill={`url(#${gradientId})`}
                  stroke="rgba(5, 46, 22, 0.72)"
                  strokeWidth={compact ? 9.5 : 7.5}
                  strokeLinejoin="round"
                />

                <path
                  d={renderedGreenMask.silhouettePath}
                  fill="none"
                  stroke="#22C55E"
                  strokeWidth={compact ? 4.8 : 3.6}
                  strokeDasharray="16 10"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                {/* Anatomical Posture Plumb Line */}
                <line
                  x1={renderedGreenMask.postureLine.x}
                  y1={renderedGreenMask.postureLine.y1}
                  x2={renderedGreenMask.postureLine.x}
                  y2={renderedGreenMask.postureLine.y2}
                  stroke="rgba(5, 46, 22, 0.62)"
                  strokeWidth={compact ? 5.5 : 4.2}
                />
                <line
                  x1={renderedGreenMask.postureLine.x}
                  y1={renderedGreenMask.postureLine.y1}
                  x2={renderedGreenMask.postureLine.x}
                  y2={renderedGreenMask.postureLine.y2}
                  stroke="#34D399"
                  strokeWidth={compact ? 2.8 : 2.2}
                  strokeDasharray="10 8"
                />

                {/* Shoulder & Hip Alignment Guides anchored to Pose Landmarks */}
                <line
                  x1={renderedGreenMask.shoulderBar.x1}
                  y1={renderedGreenMask.shoulderBar.y1}
                  x2={renderedGreenMask.shoulderBar.x2}
                  y2={renderedGreenMask.shoulderBar.y2}
                  stroke="#34D399"
                  strokeWidth={compact ? 2.6 : 2.1}
                  strokeDasharray="6 6"
                  opacity={0.85}
                />
                <line
                  x1={renderedGreenMask.hipBar.x1}
                  y1={renderedGreenMask.hipBar.y1}
                  x2={renderedGreenMask.hipBar.x2}
                  y2={renderedGreenMask.hipBar.y2}
                  stroke="#34D399"
                  strokeWidth={compact ? 2.4 : 1.9}
                  strokeDasharray="6 6"
                  opacity={0.78}
                />

                {/* Posture Alignment Nodes */}
                {renderedGreenMask.postureNodes.map((node, idx) => (
                  <g key={`${node.label}_${idx}`}>
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r={compact ? 8.5 : 6.8}
                      fill="rgba(5, 46, 22, 0.85)"
                    />
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r={compact ? 4.8 : 4}
                      fill="#4ADE80"
                    />
                  </g>
                ))}

                {/* Direction Chevrons (fallback mode only) */}
                {renderedGreenMask.directionCues.map((cue, idx) => (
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
                  const fs = compact ? 21 : 18;
                  const txt = renderedGreenMask.badgeText;
                  const boxW = Math.min(
                    vbW - 36,
                    Math.max(184, txt.length * fs * 0.58 + 38)
                  );
                  const boxH = compact ? 36 : 32;
                  const bx = 16;
                  const by = 14;
                  return (
                    <g>
                      <rect
                        x={bx}
                        y={by}
                        width={boxW}
                        height={boxH}
                        rx={10}
                        fill="rgba(5, 46, 22, 0.88)"
                        stroke="#22C55E"
                        strokeWidth={2.2}
                      />
                      <circle
                        cx={bx + 17}
                        cy={by + boxH / 2}
                        r={4.8}
                        fill="#4ADE80"
                      />
                      <text
                        x={bx + 30}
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

            {/* LAYER 2: Landmark-Anchored Circumference Caliper Traces (Arms, Torso, Thighs, Calves) */}
            {hasVisibleTraces &&
              layout.map((item) => {
                const isDraggingThis = activeDragId === item.traceId;
                const isHighlighted =
                  isDraggingThis || highlightedKey === item.trace.key;
                const isDimmed =
                  !isDraggingThis &&
                  highlightedKey !== null &&
                  highlightedKey !== item.trace.key &&
                  !editable;

                const isArm =
                  item.trace.key === "armRightCm" ||
                  item.trace.key === "armLeftCm";

                const strokeW = isHighlighted
                  ? compact
                    ? 7.2
                    : 5.8
                  : compact
                  ? 4.8
                  : 4;
                const tickHalf = isHighlighted
                  ? compact
                    ? 15
                    : 13
                  : compact
                  ? 12
                  : 10;
                const pinR = isHighlighted
                  ? compact
                    ? 8
                    : 6.5
                  : compact
                  ? 5.8
                  : 4.8;

                const t1xA = item.sx1 - item.tickDx * tickHalf;
                const t1yA = item.sy1 - item.tickDy * tickHalf;
                const t1xB = item.sx1 + item.tickDx * tickHalf;
                const t1yB = item.sy1 + item.tickDy * tickHalf;

                const t2xA = item.sx2 - item.tickDx * tickHalf;
                const t2yA = item.sy2 - item.tickDy * tickHalf;
                const t2xB = item.sx2 + item.tickDx * tickHalf;
                const t2yB = item.sy2 + item.tickDy * tickHalf;

                const tagText =
                  !compact || isHighlighted || isArm
                    ? `${item.trace.label} ${item.trace.cm.toFixed(1)}cm`
                    : `${item.trace.cm.toFixed(0)}cm`;
                const fontSize = compact ? (isHighlighted ? 25 : 22) : 21;
                const charW = fontSize * 0.58;
                const pillW = Math.max(
                  compact ? 80 : 112,
                  tagText.length * charW + 22
                );
                const pillH = compact ? 34 : 31;
                const pillX =
                  item.labelSide === "left"
                    ? item.labelX
                    : item.labelX - pillW;
                const pillY = item.labelY - pillH / 2;
                const leaderEndX =
                  item.labelSide === "left" ? pillX + pillW : pillX;

                const handleR = compact ? 11.5 : 10.5;
                const midHandleR = compact ? 8.5 : 7.8;

                return (
                  <g
                    key={item.traceId}
                    style={{
                      opacity: isDimmed ? 0.25 : 1,
                      transition: isDraggingThis ? "none" : "opacity 180ms ease",
                    }}
                  >
                    {/* Subtle full-width horizontal measurement reference hairline across the photo */}
                    {!isArm && (
                      <line
                        x1={0}
                        y1={item.midY}
                        x2={vbW}
                        y2={item.midY}
                        stroke={item.color}
                        strokeOpacity={isHighlighted ? 0.58 : 0.24}
                        strokeWidth={isHighlighted ? 2.4 : 1.4}
                        strokeDasharray="6 8"
                      />
                    )}

                    {/* Caliper bar (dark halo + crisp dashed/solid accent line) */}
                    <line
                      x1={item.sx1}
                      y1={item.sy1}
                      x2={item.sx2}
                      y2={item.sy2}
                      stroke="rgba(11, 11, 13, 0.88)"
                      strokeWidth={strokeW + 4.2}
                      strokeLinecap="round"
                    />
                    <line
                      x1={item.sx1}
                      y1={item.sy1}
                      x2={item.sx2}
                      y2={item.sy2}
                      stroke={item.color}
                      strokeWidth={strokeW}
                      strokeDasharray={isDraggingThis ? undefined : "10 6"}
                      strokeLinecap="round"
                    />

                    {/* Perpendicular end-ticks marking exact skin borders */}
                    <line
                      x1={t1xA}
                      y1={t1yA}
                      x2={t1xB}
                      y2={t1yB}
                      stroke="rgba(11, 11, 13, 0.88)"
                      strokeWidth={strokeW + 3.2}
                      strokeLinecap="round"
                    />
                    <line
                      x1={t1xA}
                      y1={t1yA}
                      x2={t1xB}
                      y2={t1yB}
                      stroke={item.color}
                      strokeWidth={strokeW * 0.88}
                      strokeLinecap="round"
                    />

                    <line
                      x1={t2xA}
                      y1={t2yA}
                      x2={t2xB}
                      y2={t2yB}
                      stroke="rgba(11, 11, 13, 0.88)"
                      strokeWidth={strokeW + 3.2}
                      strokeLinecap="round"
                    />
                    <line
                      x1={t2xA}
                      y1={t2yA}
                      x2={t2xB}
                      y2={t2yB}
                      stroke={item.color}
                      strokeWidth={strokeW * 0.88}
                      strokeLinecap="round"
                    />

                    {/* Clickable hit target to highlight a circumference (when not dragging) */}
                    {onSelectTrace && !editable && (
                      <line
                        x1={item.sx1}
                        y1={item.sy1}
                        x2={item.sx2}
                        y2={item.sy2}
                        stroke="transparent"
                        strokeWidth={32}
                        className="pointer-events-auto cursor-pointer"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectTrace(item.trace.key);
                        }}
                      />
                    )}

                    {/* Leader connector */}
                    <line
                      x1={item.anchorX}
                      y1={item.anchorY}
                      x2={leaderEndX}
                      y2={item.labelY}
                      stroke="rgba(11, 11, 13, 0.78)"
                      strokeWidth={3.8}
                    />
                    <line
                      x1={item.anchorX}
                      y1={item.anchorY}
                      x2={leaderEndX}
                      y2={item.labelY}
                      stroke={item.color}
                      strokeWidth={2.1}
                      strokeDasharray="5 4"
                    />

                    {/* Endpoints: Interactive Circular Drag Handles in Calibration Mode OR Crisp Static Pins */}
                    {editable ? (
                      <>
                        {/* Center vertical/position anchor handle */}
                        <g
                          className={`pointer-events-auto touch-none ${
                            isArm ? "cursor-move" : "cursor-ns-resize"
                          }`}
                          onPointerDown={(e) => handleStartDrag(e, item, "mid")}
                        >
                          <circle
                            cx={item.midX}
                            cy={item.midY}
                            r={22}
                            fill="transparent"
                          />
                          <circle
                            cx={item.midX}
                            cy={item.midY}
                            r={midHandleR + 2.6}
                            fill="#0B0B0D"
                          />
                          <circle
                            cx={item.midX}
                            cy={item.midY}
                            r={midHandleR}
                            fill="#FFFFFF"
                            stroke={item.color}
                            strokeWidth={3}
                          />
                          <circle
                            cx={item.midX}
                            cy={item.midY}
                            r={2.5}
                            fill={item.color}
                          />
                        </g>

                        {/* Endpoint 1 circular drag handle */}
                        <g
                          className={`pointer-events-auto touch-none ${
                            isArm ? "cursor-grab" : "cursor-ew-resize"
                          }`}
                          onPointerDown={(e) => handleStartDrag(e, item, "p1")}
                        >
                          <circle
                            cx={item.sx1}
                            cy={item.sy1}
                            r={26}
                            fill="transparent"
                          />
                          <circle
                            cx={item.sx1}
                            cy={item.sy1}
                            r={handleR + 3}
                            fill="rgba(11, 11, 13, 0.9)"
                          />
                          <circle
                            cx={item.sx1}
                            cy={item.sy1}
                            r={handleR}
                            fill={item.color}
                            stroke="#FFFFFF"
                            strokeWidth={3.2}
                          />
                        </g>

                        {/* Endpoint 2 circular drag handle */}
                        <g
                          className={`pointer-events-auto touch-none ${
                            isArm ? "cursor-grab" : "cursor-ew-resize"
                          }`}
                          onPointerDown={(e) => handleStartDrag(e, item, "p2")}
                        >
                          <circle
                            cx={item.sx2}
                            cy={item.sy2}
                            r={26}
                            fill="transparent"
                          />
                          <circle
                            cx={item.sx2}
                            cy={item.sy2}
                            r={handleR + 3}
                            fill="rgba(11, 11, 13, 0.9)"
                          />
                          <circle
                            cx={item.sx2}
                            cy={item.sy2}
                            r={handleR}
                            fill={item.color}
                            stroke="#FFFFFF"
                            strokeWidth={3.2}
                          />
                        </g>
                      </>
                    ) : (
                      <>
                        <circle
                          cx={item.sx1}
                          cy={item.sy1}
                          r={pinR + 2.4}
                          fill="#0B0B0D"
                        />
                        <circle
                          cx={item.sx1}
                          cy={item.sy1}
                          r={pinR}
                          fill={item.color}
                        />
                        <circle
                          cx={item.sx2}
                          cy={item.sy2}
                          r={pinR + 2.4}
                          fill="#0B0B0D"
                        />
                        <circle
                          cx={item.sx2}
                          cy={item.sy2}
                          r={pinR}
                          fill={item.color}
                        />
                      </>
                    )}

                    {/* Dark Measurement Badge with Crisp White cm Text */}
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
                        fill="rgba(11, 11, 13, 0.92)"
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
 * Renders the progress photo + real MediaPipe segmented green silhouette contour +
 * landmark-anchored circumference traces + footer stamp onto an offscreen canvas and downloads PNG.
 */
export async function downloadAnnotatedPhotoPng(params: {
  src: string;
  traces?: CircumferenceTraceLine[];
  usingFallbackTraces?: boolean;
  idealConfig?: IdealBodyOverlayConfig;
  aiMeasurements?: AiBodyMeasurementsEstimate;
  edgeConfig?: EdgeDetectionConfig;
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
  const hybrid = await analyzeBodyWithHybridVision({
    img,
    baseTraces,
    angle,
    heightCm: params.idealConfig?.heightCm ?? 175,
    vbW,
    vbH,
    aiMeasurements: params.aiMeasurements,
    edgeConfig: params.edgeConfig,
  });

  const finalTraces =
    hybrid && hybrid.traces.length > 0 ? hybrid.traces : baseTraces;

  const resolvedIdealConfig =
    params.idealConfig &&
    params.idealConfig.angle === "side" &&
    !params.idealConfig.sideFacing &&
    hybrid?.sideFacing
      ? { ...params.idealConfig, sideFacing: hybrid.sideFacing }
      : params.idealConfig;

  // Layer 1: Draw Real Segmented Green Contour Shadow (or fallback)
  if (resolvedIdealConfig?.showIdealShadow) {
    const fallbackGeo = buildIdealGeometry(
      finalTraces,
      resolvedIdealConfig,
      vbW,
      vbH
    );
    const silhouettePath =
      hybrid?.silhouettePath || fallbackGeo.silhouettePath;
    const postureLine = hybrid?.silhouettePath
      ? hybrid.postureLine
      : fallbackGeo.postureLine;
    const shoulderBar = hybrid?.silhouettePath
      ? hybrid.shoulderBar
      : {
          x1: fallbackGeo.shoulderBar.x1,
          y1: fallbackGeo.shoulderBar.y,
          x2: fallbackGeo.shoulderBar.x2,
          y2: fallbackGeo.shoulderBar.y,
        };
    const hipBar = hybrid?.silhouettePath
      ? hybrid.hipBar
      : {
          x1: fallbackGeo.hipBar.x1,
          y1: fallbackGeo.hipBar.y,
          x2: fallbackGeo.hipBar.x2,
          y2: fallbackGeo.hipBar.y,
        };
    const postureNodes = hybrid?.silhouettePath
      ? hybrid.postureNodes
      : fallbackGeo.postureNodes;

    ctx.save();
    ctx.scale(scaleX, scaleY);

    const path2d = new Path2D(silhouettePath);
    const grad = ctx.createLinearGradient(0, postureLine.y1, 0, postureLine.y2);
    grad.addColorStop(0, "rgba(34, 197, 94, 0.24)");
    grad.addColorStop(0.5, "rgba(16, 185, 129, 0.16)");
    grad.addColorStop(1, "rgba(16, 185, 129, 0.10)");
    ctx.fillStyle = grad;
    ctx.fill(path2d);

    ctx.strokeStyle = "rgba(5, 46, 22, 0.72)";
    ctx.lineWidth = 8;
    ctx.lineJoin = "round";
    ctx.stroke(path2d);

    ctx.strokeStyle = "#22C55E";
    ctx.lineWidth = 3.8;
    ctx.setLineDash([16, 10]);
    ctx.lineCap = "round";
    ctx.stroke(path2d);

    ctx.beginPath();
    ctx.moveTo(postureLine.x, postureLine.y1);
    ctx.lineTo(postureLine.x, postureLine.y2);
    ctx.strokeStyle = "#34D399";
    ctx.lineWidth = 2.4;
    ctx.setLineDash([10, 8]);
    ctx.stroke();

    for (const bar of [shoulderBar, hipBar]) {
      ctx.beginPath();
      ctx.moveTo(bar.x1, bar.y1);
      ctx.lineTo(bar.x2, bar.y2);
      ctx.strokeStyle = "#34D399";
      ctx.lineWidth = 2.1;
      ctx.setLineDash([6, 6]);
      ctx.stroke();
    }

    ctx.setLineDash([]);
    for (const node of postureNodes) {
      ctx.beginPath();
      ctx.arc(node.x, node.y, 7, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(5, 46, 22, 0.85)";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(node.x, node.y, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = "#4ADE80";
      ctx.fill();
    }

    const fs = 19;
    ctx.font = `700 ${fs}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    const boxW = Math.min(
      vbW - 36,
      Math.max(186, ctx.measureText(fallbackGeo.badgeText).width + 46)
    );
    const boxH = 33;
    ctx.fillStyle = "rgba(5, 46, 22, 0.88)";
    ctx.strokeStyle = "#22C55E";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(16, 14, boxW, boxH, 10);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(33, 14 + boxH / 2, 4.8, 0, Math.PI * 2);
    ctx.fillStyle = "#4ADE80";
    ctx.fill();

    ctx.fillStyle = "#DCFCE7";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(fallbackGeo.badgeText, 46, 14 + boxH / 2 + 1);

    ctx.restore();
  }

  // Layer 2: Draw Landmark-Anchored Circumference Traces (including perpendicular arms)
  const layout = computeTraceLayout(finalTraces, vbW, vbH, false);
  for (const item of layout) {
    const sx1 = item.sx1 * scaleX;
    const sy1 = item.sy1 * scaleY;
    const sx2 = item.sx2 * scaleX;
    const sy2 = item.sy2 * scaleY;
    const labelX = item.labelX * scaleX;
    const labelY = item.labelY * scaleY;
    const anchorX = item.anchorX * scaleX;
    const anchorY = item.anchorY * scaleY;
    const tickLen = Math.max(7, w * 0.011);

    const dx = sx2 - sx1;
    const dy = sy2 - sy1;
    const len = Math.max(1, Math.hypot(dx, dy));
    const nx = (-dy / len) * tickLen;
    const ny = (dx / len) * tickLen;

    ctx.save();
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(sx1, sy1);
    ctx.lineTo(sx2, sy2);
    ctx.strokeStyle = "rgba(11, 11, 13, 0.88)";
    ctx.lineWidth = Math.max(5, w * 0.008);
    ctx.stroke();

    ctx.strokeStyle = item.color;
    ctx.lineWidth = Math.max(2.8, w * 0.0044);
    ctx.setLineDash([8, 5]);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const [px, py] of [
      [sx1, sy1],
      [sx2, sy2],
    ]) {
      ctx.beginPath();
      ctx.moveTo(px - nx, py - ny);
      ctx.lineTo(px + nx, py + ny);
      ctx.strokeStyle = "rgba(11, 11, 13, 0.88)";
      ctx.lineWidth = Math.max(4.5, w * 0.0072);
      ctx.stroke();

      ctx.strokeStyle = item.color;
      ctx.lineWidth = Math.max(2.4, w * 0.0038);
      ctx.stroke();
    }
    ctx.restore();

    const pinR = Math.max(3.5, w * 0.0052);
    for (const [px, py] of [
      [sx1, sy1],
      [sx2, sy2],
    ]) {
      ctx.beginPath();
      ctx.arc(px, py, pinR + 1.8, 0, Math.PI * 2);
      ctx.fillStyle = "#0B0B0D";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(px, py, pinR, 0, Math.PI * 2);
      ctx.fillStyle = item.color;
      ctx.fill();
    }

    const fontSize = Math.round(Math.max(13, w * 0.02));
    ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    const tagText = `${item.trace.label} ${item.trace.cm.toFixed(1)}cm`;
    const textW = ctx.measureText(tagText).width;
    const pillPadX = Math.round(fontSize * 0.55);
    const pillW = textW + pillPadX * 2;
    const pillH = Math.round(fontSize * 1.52);
    const pillX = item.labelSide === "left" ? labelX : labelX - pillW;
    const pillY = labelY - pillH / 2;
    const leaderEndX = item.labelSide === "left" ? pillX + pillW : pillX;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(anchorX, anchorY);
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
