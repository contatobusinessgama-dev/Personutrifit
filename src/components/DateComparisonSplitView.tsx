import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Grid2x2,
  Move,
  RotateCcw,
  Ruler,
  SlidersHorizontal,
} from "lucide-react";
import { EdgeDetectionConfig } from "../utils/bodyEdgeDetection";
import {
  CircumferenceKey,
  CircumferenceTraceLine,
  PhotoAngle,
  WeeklyPhotoRecord,
} from "../utils/weeklyPhotoStorage";
import {
  AnnotatedProgressPhoto,
  getCircumferenceColor,
  IdealBodyOverlayConfig,
} from "./AnnotatedProgressPhoto";

interface CircumferenceFieldMeta {
  key: CircumferenceKey;
  label: string;
  shortLabel: string;
  preferLower?: boolean;
}

interface DateComparisonSplitViewProps {
  beforeRecord: WeeklyPhotoRecord;
  afterRecord: WeeklyPhotoRecord;
  angle: PhotoAngle;
  angleLabel: string;
  heightCm: number;
  beforeTraces: CircumferenceTraceLine[];
  afterTraces: CircumferenceTraceLine[];
  beforeUsingFallback: boolean;
  afterUsingFallback: boolean;
  showTraces: boolean;
  beforeIdealConfig: IdealBodyOverlayConfig;
  afterIdealConfig: IdealBodyOverlayConfig;
  edgeConfig: EdgeDetectionConfig;
  highlightedKey: CircumferenceKey | null;
  onHighlightKey: (key: CircumferenceKey | null) => void;
  circumferenceFields: CircumferenceFieldMeta[];
  formatDateBr: (iso: string) => string;
  formatShortDateBr: (iso: string) => string;
  onSwapDates: () => void;
}

const DEFAULT_RULER_ZONES: Array<{
  key: CircumferenceKey;
  label: string;
  yNorm: number;
}> = [
  { key: "chestCm", label: "Peito", yNorm: 295 },
  { key: "waistCm", label: "Cintura", yNorm: 410 },
  { key: "abdomenCm", label: "Abdômen", yNorm: 472 },
  { key: "hipCm", label: "Quadril", yNorm: 550 },
  { key: "thighRightCm", label: "Coxa", yNorm: 660 },
  { key: "calfCm", label: "Panturrilha", yNorm: 760 },
];

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function diffDaysBetweenIso(isoA: string, isoB: string): number | null {
  const a = new Date(`${isoA}T12:00:00`);
  const b = new Date(`${isoB}T12:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
  return Math.round((b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24));
}

export const DateComparisonSplitView: React.FC<DateComparisonSplitViewProps> = ({
  beforeRecord,
  afterRecord,
  angle,
  angleLabel,
  heightCm,
  beforeTraces,
  afterTraces,
  beforeUsingFallback,
  afterUsingFallback,
  showTraces,
  beforeIdealConfig,
  afterIdealConfig,
  edgeConfig,
  highlightedKey,
  onHighlightKey,
  circumferenceFields,
  formatDateBr,
  formatShortDateBr,
  onSwapDates,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [splitPct, setSplitPct] = useState<number>(50);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [showCenterRuler, setShowCenterRuler] = useState<boolean>(true);
  const [showMeasureGrid, setShowMeasureGrid] = useState<boolean>(false);
  const [showAlignTools, setShowAlignTools] = useState<boolean>(false);

  // Fine alignment controls for the "Depois" layer in case camera distance/framing shifted between dates
  const [afterScalePct, setAfterScalePct] = useState<number>(100);
  const [afterOffsetY, setAfterOffsetY] = useState<number>(0);
  const [afterOffsetX, setAfterOffsetX] = useState<number>(0);

  // Live MediaPipe measured traces for both dates so comparison works seamlessly on ALL dates (even without Gemini AI)
  const [autoBeforeTraces, setAutoBeforeTraces] = useState<
    CircumferenceTraceLine[]
  >([]);
  const [autoAfterTraces, setAutoAfterTraces] = useState<
    CircumferenceTraceLine[]
  >([]);

  useEffect(() => {
    setAutoBeforeTraces([]);
  }, [beforeRecord.id, angle]);

  useEffect(() => {
    setAutoAfterTraces([]);
  }, [afterRecord.id, angle]);

  const effectiveBeforeTraces =
    autoBeforeTraces.length > 0 ? autoBeforeTraces : beforeTraces;
  const effectiveAfterTraces =
    autoAfterTraces.length > 0 ? autoAfterTraces : afterTraces;

  const beforeImg = beforeRecord.photos[angle];
  const afterImg = afterRecord.photos[angle];
  const safeHeightCm = clamp(Number(heightCm) || 175, 130, 225);

  const daysDiff = useMemo(
    () => diffDaysBetweenIso(beforeRecord.date, afterRecord.date),
    [beforeRecord.date, afterRecord.date]
  );

  const weightDelta = useMemo(() => {
    if (
      typeof beforeRecord.weightKg === "number" &&
      typeof afterRecord.weightKg === "number"
    ) {
      return Number((afterRecord.weightKg - beforeRecord.weightKg).toFixed(1));
    }
    return null;
  }, [beforeRecord.weightKg, afterRecord.weightKg]);

  // Unified cm lookup per date: prefers saved AI/calibrated measurements, falls back to live MediaPipe visual trace cm
  const { beforeCmMap, afterCmMap, isUsingVisualMediaPipeCm } = useMemo(() => {
    const buildMap = (
      record: WeeklyPhotoRecord,
      tracesList: CircumferenceTraceLine[]
    ): Partial<Record<CircumferenceKey, number>> => {
      const map: Partial<Record<CircumferenceKey, number>> = {};
      if (record.aiMeasurements) {
        for (const f of circumferenceFields) {
          const v = record.aiMeasurements[f.key];
          if (typeof v === "number" && Number.isFinite(v) && v > 0) {
            map[f.key] = v;
          }
        }
      }
      const calfVals: number[] = [];
      for (const tr of tracesList) {
        if (tr.cm <= 0) continue;
        if (tr.key === "calfCm") {
          calfVals.push(tr.cm);
        } else if (typeof map[tr.key] !== "number") {
          map[tr.key] = tr.cm;
        }
      }
      if (typeof map.calfCm !== "number" && calfVals.length > 0) {
        map.calfCm = Number(
          (calfVals.reduce((a, b) => a + b, 0) / calfVals.length).toFixed(1)
        );
      }
      return map;
    };

    const bMap = buildMap(beforeRecord, effectiveBeforeTraces);
    const aMap = buildMap(afterRecord, effectiveAfterTraces);
    const usingVisual =
      !beforeRecord.aiMeasurements || !afterRecord.aiMeasurements;
    return {
      beforeCmMap: bMap,
      afterCmMap: aMap,
      isUsingVisualMediaPipeCm: usingVisual,
    };
  }, [
    beforeRecord,
    afterRecord,
    effectiveBeforeTraces,
    effectiveAfterTraces,
    circumferenceFields,
  ]);

  const comparableFields = useMemo(
    () =>
      circumferenceFields.filter(
        (f) =>
          typeof beforeCmMap[f.key] === "number" &&
          typeof afterCmMap[f.key] === "number"
      ),
    [circumferenceFields, beforeCmMap, afterCmMap]
  );

  // Build anatomical ruler reference lines using real trace Y coordinates when present
  const rulerReferenceZones = useMemo(() => {
    const byKey = new Map<CircumferenceKey, number>();
    for (const t of effectiveAfterTraces) {
      byKey.set(t.key, t.y);
    }
    for (const t of effectiveBeforeTraces) {
      if (!byKey.has(t.key)) {
        byKey.set(t.key, t.y);
      } else {
        byKey.set(t.key, Math.round((byKey.get(t.key)! + t.y) / 2));
      }
    }

    return DEFAULT_RULER_ZONES.map((z) => {
      const yNorm = clamp(byKey.get(z.key) ?? z.yNorm, 120, 880);
      const beforeCm = beforeCmMap[z.key];
      const afterCm = afterCmMap[z.key];
      const deltaCm =
        typeof beforeCm === "number" && typeof afterCm === "number"
          ? Number((afterCm - beforeCm).toFixed(1))
          : null;
      return {
        ...z,
        yPct: (yNorm / 1000) * 100,
        beforeCm,
        afterCm,
        deltaCm,
        color: getCircumferenceColor(z.key),
      };
    });
  }, [
    effectiveBeforeTraces,
    effectiveAfterTraces,
    beforeCmMap,
    afterCmMap,
  ]);

  // Calibrated vertical centimeter ticks along the central measuring ruler (0 cm at head top -> heightCm at feet)
  const rulerTicks = useMemo(() => {
    const topPct = 6;
    const bottomPct = 94;
    const spanPct = bottomPct - topPct;
    const ticks: Array<{
      cmFromTop: number;
      yPct: number;
      isMajor: boolean;
      isMedium: boolean;
    }> = [];
    const totalCm = Math.round(safeHeightCm);
    for (let cm = 0; cm <= totalCm; cm += 5) {
      const yPct = topPct + (cm / totalCm) * spanPct;
      ticks.push({
        cmFromTop: cm,
        yPct,
        isMajor: cm % 20 === 0,
        isMedium: cm % 10 === 0 && cm % 20 !== 0,
      });
    }
    return ticks;
  }, [safeHeightCm]);

  // Summary of core torso reduction/gain when both dates have waist, abdomen & hip readings (AI or MediaPipe visual)
  const torsoSummary = useMemo(() => {
    const bw = beforeCmMap.waistCm;
    const aw = afterCmMap.waistCm;
    const ba = beforeCmMap.abdomenCm;
    const aa = afterCmMap.abdomenCm;
    const bh = beforeCmMap.hipCm;
    const ah = afterCmMap.hipCm;
    if (
      typeof bw !== "number" ||
      typeof aw !== "number" ||
      typeof bh !== "number" ||
      typeof ah !== "number"
    ) {
      return null;
    }
    const abdDelta =
      typeof ba === "number" && typeof aa === "number" ? aa - ba : 0;
    const coreDelta = Number((aw - bw + abdDelta + (ah - bh)).toFixed(1));
    return {
      coreDelta,
      waistDelta: Number((aw - bw).toFixed(1)),
      abdomenDelta: Number(abdDelta.toFixed(1)),
    };
  }, [beforeCmMap, afterCmMap]);

  const updateSplitFromClientX = (clientX: number) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = clamp(((clientX - rect.left) / rect.width) * 100, 2, 98);
    setSplitPct(pct);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    updateSplitFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    updateSplitFromClientX(e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDragging(false);
  };

  const handleResetAlignment = () => {
    setAfterScalePct(100);
    setAfterOffsetX(0);
    setAfterOffsetY(0);
  };

  const hasCustomAlignment =
    afterScalePct !== 100 || afterOffsetX !== 0 || afterOffsetY !== 0;

  const activeHighlightedZone = highlightedKey
    ? rulerReferenceZones.find((z) => z.key === highlightedKey) || null
    : null;

  return (
    <div className="space-y-4">
      {/* Split-View Control Toolbar */}
      <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#111114] border border-[#E2E8F0] dark:border-[#26262B] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#475569] dark:text-[#A1A1AA]">
          <span className="font-bold text-[#0F172A] dark:text-white">
            Sobreposição Dinâmica ({angleLabel})
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            Régua calibrada em {safeHeightCm} cm
          </span>
          {daysDiff !== null && daysDiff !== 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-[#FF6B00] font-semibold">
                {Math.abs(daysDiff)} {Math.abs(daysDiff) === 1 ? "dia" : "dias"} entre fotos
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowCenterRuler((prev) => !prev)}
            className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold border inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              showCenterRuler
                ? "bg-[#FF6B00] text-white border-[#FF6B00]"
                : "bg-white dark:bg-[#151518] text-[#475569] dark:text-[#A1A1AA] border-[#E2E8F0] dark:border-[#26262B]"
            }`}
          >
            <Ruler className="w-3.5 h-3.5" />
            <span>Régua central: {showCenterRuler ? "ON" : "OFF"}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowMeasureGrid((prev) => !prev)}
            className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold border inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              showMeasureGrid
                ? "bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] border-[#0F172A] dark:border-white"
                : "bg-white dark:bg-[#151518] text-[#475569] dark:text-[#A1A1AA] border-[#E2E8F0] dark:border-[#26262B]"
            }`}
          >
            <Grid2x2 className="w-3.5 h-3.5" />
            <span>Grade: {showMeasureGrid ? "ON" : "OFF"}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAlignTools((prev) => !prev)}
            className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold border inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              showAlignTools || hasCustomAlignment
                ? "bg-sky-600 text-white border-sky-600"
                : "bg-white dark:bg-[#151518] text-[#475569] dark:text-[#A1A1AA] border-[#E2E8F0] dark:border-[#26262B]"
            }`}
          >
            <Move className="w-3.5 h-3.5" />
            <span>Alinhar fotos</span>
          </button>

          <button
            type="button"
            onClick={onSwapDates}
            title="Inverter Antes e Depois"
            className="min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold border border-[#E2E8F0] dark:border-[#26262B] bg-white dark:bg-[#151518] hover:border-[#FF6B00] text-[#0F172A] dark:text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeftRight className="w-3.5 h-3.5 text-[#FF6B00]" />
            <span>Inverter</span>
          </button>
        </div>
      </div>

      {/* Optional Photo Framing Alignment Drawer (helps match camera distance between two dates) */}
      {showAlignTools && (
        <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#111114] border border-[#E2E8F0] dark:border-[#26262B] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A] dark:text-white">
              <SlidersHorizontal className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              <span>Enquadramento da foto Depois (para sobreposição exata)</span>
            </div>
            <button
              type="button"
              onClick={handleResetAlignment}
              disabled={!hasCustomAlignment}
              className="min-h-[30px] px-2.5 py-1 rounded-lg text-[11px] font-bold border border-[#E2E8F0] dark:border-[#26262B] bg-white dark:bg-[#151518] disabled:opacity-45 text-[#475569] dark:text-[#D4D4D8] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Centralizar</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label className="rounded-lg bg-white dark:bg-[#151518] border border-[#E2E8F0] dark:border-[#26262B] p-2.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#0F172A] dark:text-white">
                  Escala (zoom)
                </span>
                <span className="font-mono font-bold tabular-nums text-[#FF6B00]">
                  {afterScalePct}%
                </span>
              </div>
              <input
                type="range"
                min={85}
                max={115}
                step={1}
                value={afterScalePct}
                onChange={(e) => setAfterScalePct(Number(e.target.value))}
                className="w-full accent-[#FF6B00] cursor-pointer"
              />
            </label>

            <label className="rounded-lg bg-white dark:bg-[#151518] border border-[#E2E8F0] dark:border-[#26262B] p-2.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#0F172A] dark:text-white">
                  Altura (Y)
                </span>
                <span className="font-mono font-bold tabular-nums text-[#FF6B00]">
                  {afterOffsetY > 0 ? `+${afterOffsetY}%` : `${afterOffsetY}%`}
                </span>
              </div>
              <input
                type="range"
                min={-12}
                max={12}
                step={0.5}
                value={afterOffsetY}
                onChange={(e) => setAfterOffsetY(Number(e.target.value))}
                className="w-full accent-[#FF6B00] cursor-pointer"
              />
            </label>

            <label className="rounded-lg bg-white dark:bg-[#151518] border border-[#E2E8F0] dark:border-[#26262B] p-2.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#0F172A] dark:text-white">
                  Lateral (X)
                </span>
                <span className="font-mono font-bold tabular-nums text-[#FF6B00]">
                  {afterOffsetX > 0 ? `+${afterOffsetX}%` : `${afterOffsetX}%`}
                </span>
              </div>
              <input
                type="range"
                min={-12}
                max={12}
                step={0.5}
                value={afterOffsetX}
                onChange={(e) => setAfterOffsetX(Number(e.target.value))}
                className="w-full accent-[#FF6B00] cursor-pointer"
              />
            </label>
          </div>
        </div>
      )}

      {/* Main 2-Column Split-View Workspace: Interactive Curtain + Live Circumference Evolution */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left / Primary Anchor: Interactive Split-View Canvas with Central Measuring Ruler */}
        <div className="lg:col-span-7 space-y-3">
          {!beforeImg || !afterImg ? (
            <div className="aspect-[3/4] max-h-[580px] w-full rounded-xl border border-[#E2E8F0] dark:border-[#26262B] bg-[#0B0B0D] flex flex-col items-center justify-center text-center p-6 gap-2">
              <Ruler className="w-7 h-7 text-[#FF6B00]" />
              <p className="text-sm font-bold text-white">
                Faltam fotos do ângulo {angleLabel} em uma das datas
              </p>
              <p className="text-xs text-[#A1A1AA] max-w-sm leading-relaxed">
                {!beforeImg && !afterImg
                  ? `Nenhuma das duas datas selecionadas possui foto de ${angleLabel}. Troque o ângulo acima ou envie a foto.`
                  : !beforeImg
                  ? `A data anterior (${formatDateBr(beforeRecord.date)}) ainda não possui foto de ${angleLabel}.`
                  : `A data atual (${formatDateBr(afterRecord.date)}) ainda não possui foto de ${angleLabel}.`}
              </p>
            </div>
          ) : (
            <>
              <div
                ref={stageRef}
                role="slider"
                tabIndex={0}
                aria-label="Divisória interativa do comparativo de datas"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(splitPct)}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onKeyDown={(e) => {
                  if (e.key === "ArrowLeft") {
                    e.preventDefault();
                    setSplitPct((p) => clamp(p - 4, 2, 98));
                  } else if (e.key === "ArrowRight") {
                    e.preventDefault();
                    setSplitPct((p) => clamp(p + 4, 2, 98));
                  } else if (e.key === "Home") {
                    e.preventDefault();
                    setSplitPct(50);
                  }
                }}
                className="relative aspect-[3/4] max-h-[600px] w-full mx-auto rounded-xl overflow-hidden border border-[#E2E8F0] dark:border-[#26262B] bg-[#0B0B0D] select-none touch-none cursor-ew-resize focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6B00]"
              >
                {/* LAYER A (Right / Base): Data Atual (DEPOIS) */}
                <div
                  className="absolute inset-0 w-full h-full"
                  style={{
                    transform: hasCustomAlignment
                      ? `translate(${afterOffsetX}%, ${afterOffsetY}%) scale(${
                          afterScalePct / 100
                        })`
                      : undefined,
                    transformOrigin: "center center",
                  }}
                >
                  <AnnotatedProgressPhoto
                    key={`split_after_${afterRecord.id}_${angle}`}
                    src={afterImg}
                    alt={`Depois - ${angleLabel} (${formatDateBr(afterRecord.date)})`}
                    traces={afterTraces}
                    usingFallbackTraces={afterUsingFallback}
                    showTraces={showTraces}
                    idealConfig={afterIdealConfig}
                    aiMeasurements={afterRecord.aiMeasurements}
                    edgeConfig={edgeConfig}
                    onAutoTracesMeasured={setAutoAfterTraces}
                    highlightedKey={highlightedKey}
                    compact
                  />
                </div>

                {/* LAYER B (Left / Clipped Overlay): Data Anterior (ANTES) */}
                <div
                  className="absolute inset-0 w-full h-full pointer-events-none"
                  style={{
                    clipPath: `inset(0 ${100 - splitPct}% 0 0)`,
                  }}
                >
                  <AnnotatedProgressPhoto
                    key={`split_before_${beforeRecord.id}_${angle}`}
                    src={beforeImg}
                    alt={`Antes - ${angleLabel} (${formatDateBr(beforeRecord.date)})`}
                    traces={beforeTraces}
                    usingFallbackTraces={beforeUsingFallback}
                    showTraces={showTraces}
                    idealConfig={beforeIdealConfig}
                    aiMeasurements={beforeRecord.aiMeasurements}
                    edgeConfig={edgeConfig}
                    onAutoTracesMeasured={setAutoBeforeTraces}
                    highlightedKey={highlightedKey}
                    compact
                  />
                </div>

                {/* LAYER C: Optional Precision Measurement Grid */}
                {showMeasureGrid && (
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    className="absolute inset-0 z-20 w-full h-full pointer-events-none"
                  >
                    {[10, 20, 30, 40, 60, 70, 80, 90].map((v) => (
                      <React.Fragment key={v}>
                        <line
                          x1={v}
                          y1={0}
                          x2={v}
                          y2={100}
                          stroke="rgba(255,255,255,0.16)"
                          strokeWidth="0.22"
                          strokeDasharray="1 1"
                        />
                        <line
                          x1={0}
                          y1={v}
                          x2={100}
                          y2={v}
                          stroke="rgba(255,255,255,0.16)"
                          strokeWidth="0.22"
                          strokeDasharray="1 1"
                        />
                      </React.Fragment>
                    ))}
                  </svg>
                )}

                {/* LAYER D: Central Calibrated Anthropometric Measuring Ruler */}
                {showCenterRuler && (
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 z-20 pointer-events-none"
                  >
                    {/* Subtle translucent vertical ruler spine along the 50% anatomical center axis */}
                    <div
                      className="absolute top-[5%] bottom-[5%] left-1/2 -translate-x-1/2 w-[30px] bg-black/38 border-x border-white/20"
                    />

                    {/* Calibrated cm tick marks along the central axis */}
                    {rulerTicks.map((tick) => (
                      <div
                        key={tick.cmFromTop}
                        style={{ top: `${tick.yPct}%` }}
                        className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center"
                      >
                        <div
                          className={`h-[1px] ${
                            tick.isMajor
                              ? "w-[26px] bg-white/85"
                              : tick.isMedium
                              ? "w-[16px] bg-white/55"
                              : "w-[9px] bg-white/35"
                          }`}
                        />
                        {tick.isMajor && tick.cmFromTop > 0 && tick.cmFromTop < safeHeightCm && (
                          <span className="absolute left-[18px] font-mono text-[9px] font-bold tabular-nums text-white/90 bg-black/65 px-1 rounded-xs leading-tight">
                            {tick.cmFromTop}
                          </span>
                        )}
                      </div>
                    ))}

                    {/* Horizontal Anatomical Reference Hairlines across both Before & After photos */}
                    {rulerReferenceZones.map((zone) => {
                      const isActive = highlightedKey === zone.key;
                      return (
                        <div
                          key={zone.key}
                          style={{ top: `${zone.yPct}%` }}
                          className="absolute inset-x-0 -translate-y-1/2"
                        >
                          <div
                            className="w-full border-t transition-opacity"
                            style={{
                              borderColor: isActive
                                ? zone.color
                                : "rgba(255, 255, 255, 0.28)",
                              borderStyle: isActive ? "solid" : "dashed",
                              borderWidth: isActive ? "1.5px" : "1px",
                              opacity:
                                highlightedKey && !isActive ? 0.25 : 0.95,
                            }}
                          />
                          {isActive && (
                            <div
                              className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 px-2 py-0.5 rounded-md bg-[#0B0B0D]/92 border text-[10px] font-mono font-bold tabular-nums text-white whitespace-nowrap shadow-md"
                              style={{ borderColor: zone.color }}
                            >
                              {zone.label}
                              {typeof zone.beforeCm === "number" &&
                                typeof zone.afterCm === "number" && (
                                  <>
                                    {" "}
                                    {zone.beforeCm.toFixed(1)} →{" "}
                                    {zone.afterCm.toFixed(1)} cm
                                    {zone.deltaCm !== null && (
                                      <span
                                        className={
                                          zone.deltaCm <= 0
                                            ? " text-emerald-400"
                                            : " text-[#FF6B00]"
                                        }
                                      >
                                        {" "}
                                        ({zone.deltaCm > 0 ? "+" : ""}
                                        {zone.deltaCm.toFixed(1)})
                                      </span>
                                    )}
                                  </>
                                )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* LAYER E: Draggable Split-View Curtain Divider & Tactile Handle */}
                <div
                  style={{ left: `${splitPct}%` }}
                  className="absolute inset-y-0 z-30 -translate-x-1/2 pointer-events-none"
                >
                  <div className="h-full w-[2.5px] bg-[#FF6B00] shadow-[0_0_10px_rgba(0,0,0,0.85)]" />
                  <div
                    className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-[#0B0B0D]/92 border-2 border-[#FF6B00] text-white shadow-lg flex items-center justify-center transition-transform ${
                      isDragging ? "scale-110" : "scale-100"
                    }`}
                  >
                    <ChevronLeft className="w-4 h-4 -mr-1 text-[#FF6B00]" />
                    <ChevronRight className="w-4 h-4 -ml-1 text-[#FF6B00]" />
                  </div>
                </div>

                {/* LAYER F: High-Contrast Scrim Corner Date Stamps */}
                <div className="absolute top-0 inset-x-0 z-30 p-3 flex items-start justify-between gap-2 pointer-events-none bg-gradient-to-b from-black/75 via-black/30 to-transparent">
                  <div className="text-left">
                    <span className="block text-[10px] font-bold tracking-wide text-white/80">
                      ANTES · {beforeRecord.weekLabel}
                    </span>
                    <span className="font-mono text-xs font-bold tabular-nums text-white">
                      {formatDateBr(beforeRecord.date)}
                      {beforeRecord.weightKg
                        ? ` · ${beforeRecord.weightKg.toFixed(1)} kg`
                        : ""}
                    </span>
                  </div>

                  <div className="text-right">
                    <span className="block text-[10px] font-bold tracking-wide text-[#FF6B00]">
                      DEPOIS · {afterRecord.weekLabel}
                    </span>
                    <span className="font-mono text-xs font-bold tabular-nums text-white">
                      {formatDateBr(afterRecord.date)}
                      {afterRecord.weightKg
                        ? ` · ${afterRecord.weightKg.toFixed(1)} kg`
                        : ""}
                    </span>
                  </div>
                </div>

                {/* Bottom subtle split percentage indicator */}
                <div className="absolute bottom-0 inset-x-0 z-30 px-3 py-2 flex items-center justify-between text-[11px] font-mono tabular-nums text-white/90 pointer-events-none bg-gradient-to-t from-black/80 via-black/35 to-transparent">
                  <span>Antes ({Math.round(splitPct)}%)</span>
                  <span className="text-white/75 font-sans text-[11px]">
                    Arraste para comparar
                  </span>
                  <span>Depois ({Math.round(100 - splitPct)}%)</span>
                </div>
              </div>

              {/* Quick Split Position Slider & Jump Buttons */}
              <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#111114] border border-[#E2E8F0] dark:border-[#26262B] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 flex-1 min-w-[180px]">
                  <span className="text-[11px] font-bold text-[#475569] dark:text-[#A1A1AA] whitespace-nowrap">
                    Divisória
                  </span>
                  <input
                    type="range"
                    min={2}
                    max={98}
                    step={1}
                    aria-label="Posição da divisória do comparativo"
                    value={Math.round(splitPct)}
                    onChange={(e) => setSplitPct(Number(e.target.value))}
                    className="w-full accent-[#FF6B00] cursor-pointer"
                  />
                  <span className="font-mono text-xs font-bold tabular-nums text-[#FF6B00] w-9 text-right">
                    {Math.round(splitPct)}%
                  </span>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {[
                    { label: "Antes", pct: 95 },
                    { label: "50/50", pct: 50 },
                    { label: "Depois", pct: 5 },
                  ].map((btn) => (
                    <button
                      key={btn.label}
                      type="button"
                      onClick={() => setSplitPct(btn.pct)}
                      className={`min-h-[30px] px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                        Math.abs(splitPct - btn.pct) <= 4
                          ? "bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] border-[#0F172A] dark:border-white"
                          : "bg-white dark:bg-[#151518] text-[#475569] dark:text-[#D4D4D8] border-[#E2E8F0] dark:border-[#26262B] hover:border-[#FF6B00]"
                      }`}
                    >
                      {btn.label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Right Column: Live Circumference Evolution & Body Change Readout linked to Central Ruler */}
        <div className="lg:col-span-5 space-y-4">
          {/* Top Summary Metrics Strip */}
          <div className="grid grid-cols-2 gap-px rounded-xl overflow-hidden bg-[#E2E8F0] dark:bg-[#26262B] border border-[#E2E8F0] dark:border-[#26262B]">
            <div className="bg-white dark:bg-[#111114] p-3.5">
              <span className="text-[11px] font-medium text-[#64748B] dark:text-[#A1A1AA] block">
                Variação de Peso
              </span>
              {weightDelta !== null ? (
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span
                    className={`font-mono text-lg font-extrabold tabular-nums ${
                      weightDelta <= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-[#FF6B00]"
                    }`}
                  >
                    {weightDelta > 0 ? `+${weightDelta.toFixed(1)}` : weightDelta.toFixed(1)} kg
                  </span>
                  <span className="text-[11px] text-[#64748B] dark:text-[#A1A1AA]">
                    {weightDelta < 0 ? "redução" : weightDelta > 0 ? "ganho" : "estável"}
                  </span>
                </div>
              ) : (
                <span className="mt-1 font-mono text-sm font-semibold text-[#64748B] dark:text-[#A1A1AA] block">
                  Peso não informado
                </span>
              )}
            </div>

            <div className="bg-white dark:bg-[#111114] p-3.5">
              <span className="text-[11px] font-medium text-[#64748B] dark:text-[#A1A1AA] block">
                Tronco (Cint. + Abd. + Quad.)
              </span>
              {torsoSummary ? (
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span
                    className={`font-mono text-lg font-extrabold tabular-nums ${
                      torsoSummary.coreDelta <= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-[#FF6B00]"
                    }`}
                  >
                    {torsoSummary.coreDelta > 0
                      ? `+${torsoSummary.coreDelta.toFixed(1)}`
                      : torsoSummary.coreDelta.toFixed(1)}{" "}
                    cm
                  </span>
                  <span className="text-[11px] text-[#64748B] dark:text-[#A1A1AA]">
                    total
                  </span>
                </div>
              ) : (
                <span className="mt-1 text-xs text-[#64748B] dark:text-[#A1A1AA] block">
                  Meça ambas as datas com IA
                </span>
              )}
            </div>
          </div>

          {/* Interactive Circumference Comparison Table synced with the Split-View & Central Ruler */}
          <div className="rounded-xl border border-[#E2E8F0] dark:border-[#26262B] bg-white dark:bg-[#111114] overflow-hidden">
            <div className="px-4 py-3 bg-[#F8FAFC] dark:bg-[#151518] border-b border-[#E2E8F0] dark:border-[#26262B] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-xs font-bold text-[#0F172A] dark:text-white flex items-center gap-1.5">
                  <Ruler className="w-3.5 h-3.5 text-[#FF6B00] shrink-0" />
                  <span>Circunferências na Régua</span>
                  {isUsingVisualMediaPipeCm && comparableFields.length > 0 && (
                    <span className="text-[10px] font-medium text-[#64748B] dark:text-[#A1A1AA]">
                      · Leitura visual MediaPipe
                    </span>
                  )}
                </h3>
                <p className="text-[11px] text-[#64748B] dark:text-[#A1A1AA]">
                  Toque em uma região para destacar a linha de medição sobre as duas fotos.
                </p>
              </div>
              {highlightedKey && (
                <button
                  type="button"
                  onClick={() => onHighlightKey(null)}
                  className="text-[11px] font-bold text-[#FF6B00] hover:underline whitespace-nowrap cursor-pointer"
                >
                  Limpar foco
                </button>
              )}
            </div>

            {comparableFields.length > 0 ? (
              <div className="divide-y divide-[#E2E8F0] dark:divide-[#26262B]">
                {comparableFields.map((field) => {
                  const beforeVal = beforeCmMap[field.key]!;
                  const afterVal = afterCmMap[field.key]!;
                  const delta = Number((afterVal - beforeVal).toFixed(1));
                  const isGood = field.preferLower ? delta < 0 : delta > 0;
                  const isSelected = highlightedKey === field.key;
                  const color = getCircumferenceColor(field.key);

                  return (
                    <button
                      key={field.key}
                      type="button"
                      onMouseEnter={() => onHighlightKey(field.key)}
                      onMouseLeave={() => onHighlightKey(null)}
                      onClick={() =>
                        onHighlightKey(isSelected ? null : field.key)
                      }
                      className={`w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-[#FFF7ED] dark:bg-[#1E140D]"
                          : "hover:bg-[#F8FAFC] dark:hover:bg-[#18181D]"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          aria-hidden="true"
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: color }}
                        />
                        <span className="text-xs font-semibold text-[#0F172A] dark:text-white truncate">
                          {field.label}
                        </span>
                      </div>

                      <div className="flex items-center gap-3 shrink-0 font-mono text-xs tabular-nums">
                        <span className="text-[#64748B] dark:text-[#A1A1AA]">
                          {beforeVal.toFixed(1)}
                        </span>
                        <span className="text-[#94A3B8]" aria-hidden="true">
                          →
                        </span>
                        <span className="font-bold text-[#0F172A] dark:text-white">
                          {afterVal.toFixed(1)} cm
                        </span>
                        <span
                          className={`min-w-[54px] text-right font-bold ${
                            delta === 0
                              ? "text-[#64748B] dark:text-[#A1A1AA]"
                              : isGood
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-[#FF6B00]"
                          }`}
                        >
                          {delta > 0
                            ? `↑ +${delta.toFixed(1)}`
                            : delta < 0
                            ? `↓ ${delta.toFixed(1)}`
                            : "0.0"}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="p-4 space-y-2 text-xs text-[#475569] dark:text-[#A1A1AA]">
                <p className="font-semibold text-[#0F172A] dark:text-white">
                  Comparação visual pronta na régua central
                </p>
                <p className="leading-relaxed">
                  Para exibir os valores em centímetros ({formatShortDateBr(beforeRecord.date)} vs{" "}
                  {formatShortDateBr(afterRecord.date)}) lado a lado nesta lista, execute{" "}
                  <strong className="text-[#0F172A] dark:text-white">
                    Medir e Traçar Circunferências com IA
                  </strong>{" "}
                  nas duas datas. Enquanto isso, clique nas zonas abaixo para acender a linha horizontal na régua:
                </p>
                <div className="pt-1 flex flex-wrap gap-1.5">
                  {rulerReferenceZones.map((zone) => {
                    const active = highlightedKey === zone.key;
                    return (
                      <button
                        key={zone.key}
                        type="button"
                        onClick={() =>
                          onHighlightKey(active ? null : zone.key)
                        }
                        className={`min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? "bg-[#FF6B00] text-white border-[#FF6B00]"
                            : "bg-[#F8FAFC] dark:bg-[#151518] text-[#0F172A] dark:text-white border-[#E2E8F0] dark:border-[#26262B] hover:border-[#FF6B00]"
                        }`}
                      >
                        {zone.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Active Highlighted Zone Tip */}
          {activeHighlightedZone && (
            <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#151518] border border-[#E2E8F0] dark:border-[#26262B] px-3.5 py-2.5 text-xs text-[#475569] dark:text-[#A1A1AA] flex items-center justify-between gap-2">
              <span>
                Linha ativa na régua:{" "}
                <strong className="text-[#0F172A] dark:text-white">
                  {activeHighlightedZone.label}
                </strong>
              </span>
              <span className="font-mono font-semibold tabular-nums text-[#FF6B00]">
                {Math.round(
                  (activeHighlightedZone.yPct / 100) * safeHeightCm
                )}{" "}
                cm do topo
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
