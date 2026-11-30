import React, { useMemo, useState } from "react";
import { motion } from "motion/react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  ArrowRight,
  BarChart3,
  PieChart as PieChartIcon,
  Scale,
} from "lucide-react";
import { useTheme } from "./ErrorBoundary";
import { CircumferenceRadarChart } from "./CircumferenceRadarChart";
import { ExecutiveChartTooltip } from "./ExecutiveChartTooltip";
import { MeasurementsEvolutionChart } from "./MeasurementsEvolutionChart";
import { EXERCISE_MAP } from "../data/exercises";
import { BiancoAppState, MetabolicResult, MuscleGroupId, TabId } from "../types";
import {
  CARD_HOVER_TRANSITION,
  chartCardVariants,
  kpiGridVariants,
  NAV_SPRING,
} from "../utils/motion";

interface DashboardChartsProps {
  state: BiancoAppState;
  metabolism: MetabolicResult;
  onNavigateTab: (tab: TabId) => void;
}

type VolumeMetric = "volume" | "minutes";
type WeightChartPeriod = "30d" | "90d" | "all";
type MuscleAxisKey = "Costas" | "Peito" | "Pernas" | "Ombros" | "Braços" | "Core";

const MUSCLE_AXES: MuscleAxisKey[] = [
  "Costas",
  "Peito",
  "Pernas",
  "Ombros",
  "Braços",
  "Core",
];

const WEEKDAY_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatDayMonth(iso: string): string {
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}`;
}

function formatFullDateBr(iso: string): string {
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function getIsoCutoff(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return toIsoDate(d);
}

function mapMuscleGroupToAxis(group: MuscleGroupId): MuscleAxisKey {
  switch (group) {
    case "costas":
      return "Costas";
    case "peito":
      return "Peito";
    case "quadriceps":
    case "posterior_gluteos":
      return "Pernas";
    case "ombros":
      return "Ombros";
    case "biceps_triceps":
      return "Braços";
    case "abdomen_panturrilha":
    case "lombar_joelho":
      return "Core";
  }
}

function inferAxesFromWorkout(title: string, muscleGroup: string): MuscleAxisKey[] {
  const text = `${title} ${muscleGroup}`
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  const hits = new Set<MuscleAxisKey>();

  if (
    text.includes("costa") ||
    text.includes("puxar") ||
    text.includes("dorsal") ||
    text.includes("upper") ||
    text.includes("superior")
  ) {
    hits.add("Costas");
  }
  if (
    text.includes("peito") ||
    text.includes("empurrar") ||
    text.includes("upper") ||
    text.includes("superior")
  ) {
    hits.add("Peito");
  }
  if (
    text.includes("perna") ||
    text.includes("quadriceps") ||
    text.includes("gluteo") ||
    text.includes("posterior") ||
    text.includes("inferior")
  ) {
    hits.add("Pernas");
  }
  if (
    text.includes("ombro") ||
    text.includes("deltoide") ||
    text.includes("upper") ||
    text.includes("superior")
  ) {
    hits.add("Ombros");
  }
  if (
    text.includes("biceps") ||
    text.includes("triceps") ||
    text.includes("braco") ||
    text.includes("puxar") ||
    text.includes("empurrar") ||
    text.includes("superior")
  ) {
    hits.add("Braços");
  }
  if (
    text.includes("abdomen") ||
    text.includes("core") ||
    text.includes("pilates") ||
    text.includes("funcional") ||
    text.includes("definicao")
  ) {
    hits.add("Core");
  }
  if (text.includes("full body") || text.includes("metabolico")) {
    hits.add("Pernas");
    hits.add("Costas");
    hits.add("Peito");
    hits.add("Core");
  }

  return hits.size > 0 ? Array.from(hits) : ["Core"];
}

export const DashboardCharts: React.FC<DashboardChartsProps> = ({
  state,
  metabolism,
  onNavigateTab,
}) => {
  const { isDark } = useTheme();
  const [volumeMetric, setVolumeMetric] = useState<VolumeMetric>("volume");
  const [weightPeriod, setWeightPeriod] = useState<WeightChartPeriod>("all");

  const chartColors = useMemo(
    () => ({
      gridStroke: isDark ? "#23232A" : "#E2E8F0",
      axisStroke: isDark ? "#52525B" : "#CBD5E1",
      tickFill: isDark ? "#A1A1AA" : "#64748B",
      strongTickFill: isDark ? "#E4E4E7" : "#334155",
      dotStroke: isDark ? "#151518" : "#FFFFFF",
      cursorStroke: isDark ? "#3F3F46" : "#CBD5E1",
      barTrackFill: isDark ? "#1E1E24" : "#F1F5F9",
      fatColor: isDark ? "#64748B" : "#475569",
    }),
    [isDark]
  );

  // 1. Weight Evolution Over Time (Unified Gradient Area-Line Chart)
  const weightChart = useMemo(() => {
    const sorted = [...state.measurements].sort((a, b) =>
      a.date.localeCompare(b.date)
    );
    const targetKg = Number(state.profile.targetWeightKg.toFixed(1));

    const filtered =
      weightPeriod === "all"
        ? sorted
        : (() => {
            const cutoff = getIsoCutoff(weightPeriod === "30d" ? 30 : 90);
            const within = sorted.filter((m) => m.date >= cutoff);
            return within.length > 0 ? within : sorted;
          })();

    const hasRealMeasurements = sorted.length > 0;
    const source = hasRealMeasurements
      ? filtered
      : [
          {
            id: "profile_baseline",
            date: toIsoDate(new Date()),
            weightKg: state.profile.weightKg,
          },
        ];

    const startWeight = source[0]?.weightKg ?? state.profile.weightKg;
    const points = source.map((m, idx) => {
      const peso = Number(m.weightKg.toFixed(1));
      const prevWeight = idx > 0 ? source[idx - 1].weightKg : m.weightKg;
      const deltaPrev = Number((m.weightKg - prevWeight).toFixed(1));
      const diffToMeta = Number((m.weightKg - targetKg).toFixed(1));
      return {
        label: formatDayMonth(m.date),
        fullDate:
          m.id === "profile_baseline"
            ? `${formatFullDateBr(m.date)} (Peso inicial do perfil)`
            : formatFullDateBr(m.date),
        peso,
        meta: targetKg,
        deltaPrev,
        diffToMeta,
      };
    });

    const latestKg = points[points.length - 1]?.peso ?? state.profile.weightKg;
    const periodDelta = Number((latestKg - startWeight).toFixed(1));
    const vals = [...points.map((p) => p.peso), targetKg];
    const minVal = Math.max(0, Math.floor(Math.min(...vals) - 1.5));
    const maxVal = Math.ceil(Math.max(...vals) + 1.5);

    return {
      hasRealMeasurements,
      totalCount: sorted.length,
      data: points,
      latestKg,
      periodDelta,
      targetKg,
      minVal,
      maxVal,
    };
  }, [
    state.measurements,
    state.profile.weightKg,
    state.profile.targetWeightKg,
    weightPeriod,
  ]);

  // 2. Last 7 Days Workout Frequency & Volume (Unified Gradient Bar Chart)
  const weeklyBarChart = useMemo(() => {
    const now = new Date();
    const days: {
      iso: string;
      fullDate: string;
      dayLabel: string;
      volumeKg: number;
      minutes: number;
      sessions: number;
      titles: string[];
    }[] = [];

    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const iso = toIsoDate(d);
      days.push({
        iso,
        fullDate: formatFullDateBr(iso),
        dayLabel: WEEKDAY_SHORT[d.getDay()],
        volumeKg: 0,
        minutes: 0,
        sessions: 0,
        titles: [],
      });
    }

    const dayMap = new Map(days.map((item) => [item.iso, item]));
    let realCount = 0;

    for (const w of state.workoutHistory) {
      const slot = dayMap.get(w.date);
      if (slot) {
        slot.volumeKg += Math.max(0, Math.round(w.totalVolumeKg || 0));
        slot.minutes += Math.max(0, Math.round(w.durationMin || 0));
        slot.sessions += 1;
        slot.titles.push(w.title);
        realCount += 1;
      }
    }

    const buildStats = (rows: typeof days, isPreview: boolean) => {
      const totalVolume = rows.reduce((s, d) => s + d.volumeKg, 0);
      const totalMinutes = rows.reduce((s, d) => s + d.minutes, 0);
      const activeDaysVol = rows.filter((d) => d.volumeKg > 0);
      const activeDaysMin = rows.filter((d) => d.minutes > 0);
      const avgVolume =
        activeDaysVol.length > 0
          ? Math.round(totalVolume / activeDaysVol.length)
          : 0;
      const avgMinutes =
        activeDaysMin.length > 0
          ? Math.round(totalMinutes / activeDaysMin.length)
          : 0;
      return {
        isPreview,
        data: rows,
        totalVolume,
        totalMinutes,
        avgVolume,
        avgMinutes,
      };
    };

    if (realCount > 0) {
      return buildStats(days, false);
    }

    const sampleVol = [4200, 0, 5600, 3850, 0, 6100, 0];
    const sampleMin = [50, 0, 55, 45, 0, 60, 0];
    const sampleTitles = [
      "Costas + Bíceps",
      "Descanso ativo",
      "Pernas Completo",
      "Peito + Tríceps",
      "Descanso ativo",
      "Ombros + Abdômen",
      "Descanso",
    ];
    const previewDays = days.map((d, idx) => ({
      ...d,
      volumeKg: sampleVol[idx],
      minutes: sampleMin[idx],
      sessions: sampleMin[idx] > 0 ? 1 : 0,
      titles: sampleMin[idx] > 0 ? [sampleTitles[idx]] : [],
    }));

    return buildStats(previewDays, true);
  }, [state.workoutHistory]);

  // 3. Nutrition Macro Distribution (Unified Executive Donut Chart)
  const macroChart = useMemo(() => {
    const proteinKcal = metabolism.proteinG * 4;
    const carbsKcal = metabolism.carbsG * 4;
    const fatKcal = metabolism.fatG * 9;
    const sumKcal = Math.max(1, proteinKcal + carbsKcal + fatKcal);

    const pPct = Math.round((proteinKcal / sumKcal) * 100);
    const cPct = Math.round((carbsKcal / sumKcal) * 100);
    const fPct = Math.max(0, 100 - pPct - cPct);

    return [
      {
        name: "Proteínas",
        grams: metabolism.proteinG,
        kcal: proteinKcal,
        pct: pPct,
        color: "#FF6B00",
      },
      {
        name: "Carboidratos",
        grams: metabolism.carbsG,
        kcal: carbsKcal,
        pct: cPct,
        color: "#F59E0B",
      },
      {
        name: "Gorduras",
        grams: metabolism.fatG,
        kcal: fatKcal,
        pct: fPct,
        color: chartColors.fatColor,
      },
    ];
  }, [metabolism, chartColors.fatColor]);

  // 4. Weekly Muscle Balance (Unified Horizontal Gradient Bar Chart)
  const muscleBalance = useMemo(() => {
    const counts: Record<MuscleAxisKey, number> = {
      Costas: 0,
      Peito: 0,
      Pernas: 0,
      Ombros: 0,
      Braços: 0,
      Core: 0,
    };

    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 6);
    const cutoffIso = toIsoDate(cutoff);

    for (const w of state.workoutHistory) {
      if (w.date < cutoffIso) continue;
      const axes = inferAxesFromWorkout(w.title, w.muscleGroup);
      const setsPerAxis = Math.max(
        3,
        Math.round(Math.max(w.setsCompleted || 12, 8) / axes.length)
      );
      for (const axis of axes) {
        counts[axis] += setsPerAxis;
      }
    }

    for (const [exId, log] of Object.entries(state.exerciseLogs)) {
      const doneSets = log.completedSets.filter(Boolean).length;
      if (doneSets <= 0) continue;
      const ex = EXERCISE_MAP[exId];
      if (!ex) continue;
      const axis = mapMuscleGroupToAxis(ex.muscleGroup);
      counts[axis] += doneSets;
    }

    const totalRealSets = Object.values(counts).reduce((a, b) => a + b, 0);
    const isPreview = totalRealSets === 0;

    const finalCounts: Record<MuscleAxisKey, number> = isPreview
      ? {
          Costas: 14,
          Peito: 12,
          Pernas: 16,
          Ombros: 8,
          Braços: 10,
          Core: 6,
        }
      : counts;

    const totalSets = Math.max(
      1,
      Object.values(finalCounts).reduce((a, b) => a + b, 0)
    );

    const data = MUSCLE_AXES.map((axis) => ({
      muscle: axis,
      series: finalCounts[axis],
      sharePct: Math.round((finalCounts[axis] / totalSets) * 100),
    }));

    const lowest = [...data].sort((a, b) => a.series - b.series)[0];
    const maxSeries = Math.max(12, ...data.map((d) => d.series));

    return { isPreview, data, lowest, maxSeries, totalSets };
  }, [state.workoutHistory, state.exerciseLogs]);

  const activeAvg =
    volumeMetric === "volume"
      ? weeklyBarChart.avgVolume
      : weeklyBarChart.avgMinutes;

  return (
    <motion.section
      variants={kpiGridVariants}
      aria-label="Análise gráfica de desempenho e nutrição"
      className="grid grid-cols-1 lg:grid-cols-2 gap-5"
    >
      {/* CHART 1: Evolução de Peso (Unified Gradient Area-Line Chart) */}
      <motion.article
        variants={chartCardVariants}
        whileHover={{ y: -2 }}
        transition={CARD_HOVER_TRANSITION}
        className="group relative overflow-hidden rounded-2xl bg-white dark:bg-[#151518] border border-[#E2E8F0] dark:border-[#26262B] hover:border-[#FF6B00]/40 shadow-sm dark:shadow-none transition-colors duration-200 p-5 flex flex-col justify-between"
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-[#FF6B00]/65 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200"
        />
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#475569] dark:text-[#A1A1AA]">
              <Scale className="w-3.5 h-3.5 text-[#FF6B00]" />
              <span className="font-semibold text-[#FF6B00]">Evolução corporal</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Atual: {weightChart.latestKg.toFixed(1)} kg
              </span>
              {weightChart.data.length >= 2 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      weightChart.periodDelta <= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-[#FF6B00]"
                    }`}
                  >
                    {weightChart.periodDelta > 0
                      ? `+${weightChart.periodDelta.toFixed(1)}`
                      : weightChart.periodDelta.toFixed(1)}{" "}
                    kg
                  </span>
                </>
              )}
            </div>
            <h3 className="mt-1 text-base sm:text-lg font-bold text-[#0F172A] dark:text-white tracking-tight">
              Evolução do peso ao longo do tempo
            </h3>
          </div>

          <div
            role="tablist"
            aria-label="Filtrar período da evolução de peso"
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F1F5F9] dark:bg-[#0B0B0D] border border-[#E2E8F0] dark:border-[#26262B]"
          >
            {(
              [
                { id: "30d", label: "30d" },
                { id: "90d", label: "90d" },
                { id: "all", label: "Tudo" },
              ] as { id: WeightChartPeriod; label: string }[]
            ).map((period) => {
              const active = weightPeriod === period.id;
              return (
                <button
                  key={period.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setWeightPeriod(period.id)}
                  className={`relative min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? "text-white"
                      : "text-[#475569] dark:text-[#A1A1AA] hover:text-[#0F172A] dark:hover:text-white"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="bianco-chart-weight-period-pill"
                      transition={NAV_SPRING}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-lg bg-[#FF6B00]"
                    />
                  )}
                  <span className="relative z-10">{period.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-4 text-[11px] font-semibold text-[#475569] dark:text-[#A1A1AA]">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="w-2.5 h-2.5 rounded-xs bg-[#FF6B00]" />
            <span>Peso registrado</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="w-4 h-0.5 border-t-2 border-dashed border-emerald-500"
            />
            <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
              Meta {weightChart.targetKg.toFixed(1)} kg
            </span>
          </span>
        </div>

        <div className="mt-3 h-[230px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={weightChart.data}
              margin={{ top: 14, right: 14, left: 0, bottom: 2 }}
            >
              <defs>
                <linearGradient
                  id="dashExecWeightGrad"
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop offset="0%" stopColor="#FF6B00" stopOpacity={0.28} />
                  <stop offset="92%" stopColor="#FF6B00" stopOpacity={0.01} />
                </linearGradient>
              </defs>
              <CartesianGrid
                stroke={chartColors.gridStroke}
                strokeDasharray="3 4"
                strokeOpacity={0.65}
                vertical={false}
              />
              <XAxis
                dataKey="label"
                stroke={chartColors.axisStroke}
                tick={{
                  fill: chartColors.tickFill,
                  fontSize: 11,
                  fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                }}
                tickLine={false}
                axisLine={{ stroke: chartColors.gridStroke }}
                dy={5}
              />
              <YAxis
                width={50}
                domain={[weightChart.minVal, weightChart.maxVal]}
                stroke={chartColors.axisStroke}
                tick={{
                  fill: chartColors.tickFill,
                  fontSize: 11,
                  fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v: number) => `${v}kg`}
              />
              <Tooltip
                cursor={{
                  stroke: chartColors.cursorStroke,
                  strokeWidth: 1,
                  strokeDasharray: "3 3",
                }}
                content={({ active, payload }) => {
                  const row = payload?.[0]?.payload;
                  if (!active || !row) return null;
                  const diff = Number(row.diffToMeta);
                  const deltaPrev = Number(row.deltaPrev);
                  return (
                    <ExecutiveChartTooltip
                      active={active}
                      title={row.fullDate}
                      badge={
                        deltaPrev !== 0
                          ? {
                              text: `${deltaPrev > 0 ? "+" : ""}${deltaPrev.toFixed(1)} kg`,
                              tone: deltaPrev < 0 ? "positive" : "negative",
                            }
                          : undefined
                      }
                      rows={[
                        {
                          label: "Peso registrado",
                          value: `${Number(row.peso).toFixed(1)} kg`,
                          color: "#FF6B00",
                        },
                        {
                          label: "Meta",
                          value: `${Number(row.meta).toFixed(1)} kg`,
                          color: "#10B981",
                        },
                      ]}
                      footer={
                        Math.abs(diff) < 0.05
                          ? "Na meta!"
                          : diff > 0
                          ? `Faltam -${diff.toFixed(1)} kg para a meta.`
                          : `${Math.abs(diff).toFixed(1)} kg abaixo da meta.`
                      }
                    />
                  );
                }}
              />
              <ReferenceLine
                y={weightChart.targetKg}
                stroke="#10B981"
                strokeDasharray="5 4"
                strokeWidth={1.75}
                label={{
                  value: `Meta ${weightChart.targetKg.toFixed(1)}kg`,
                  position: "insideTopRight",
                  fill: "#10B981",
                  fontSize: 10,
                  fontWeight: 700,
                  fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                }}
              />
              <Area
                type="monotone"
                dataKey="peso"
                name="peso"
                stroke="#FF6B00"
                strokeWidth={2.75}
                fill="url(#dashExecWeightGrad)"
                dot={{
                  r: 4,
                  fill: "#FF6B00",
                  stroke: chartColors.dotStroke,
                  strokeWidth: 2,
                }}
                activeDot={{
                  r: 6,
                  fill: "#FF6B00",
                  stroke: "#FFFFFF",
                  strokeWidth: 2,
                }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        <div className="mt-3 pt-3 border-t border-[#E2E8F0] dark:border-[#26262B] flex items-center justify-between gap-2 text-xs">
          <span className="text-[#475569] dark:text-[#A1A1AA]">
            {weightChart.totalCount === 0
              ? "Exibindo peso do perfil. Registre pesagens para acompanhar a curva."
              : weightChart.totalCount === 1
              ? "1 medição registrada. Adicione novas pesagens para ver a curva completa."
              : `${weightChart.totalCount} medições registradas · Meta ${weightChart.targetKg.toFixed(1)} kg`}
          </span>
          <button
            type="button"
            onClick={() => onNavigateTab("evolucao")}
            className="text-[#FF6B00] hover:text-[#EA580C] dark:hover:text-orange-300 font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Registrar peso</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </motion.article>

      {/* CHART 2: Frequência e Volume de Treino (Unified Gradient Bar Chart) */}
      <motion.article
        variants={chartCardVariants}
        whileHover={{ y: -2 }}
        transition={CARD_HOVER_TRANSITION}
        className="group relative overflow-hidden rounded-2xl bg-white dark:bg-[#151518] border border-[#E2E8F0] dark:border-[#26262B] hover:border-[#FF6B00]/40 shadow-sm dark:shadow-none transition-colors duration-200 p-5 flex flex-col justify-between"
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-[#FF6B00]/65 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200"
        />
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs text-[#475569] dark:text-[#A1A1AA]">
              <BarChart3 className="w-3.5 h-3.5 text-[#FF6B00]" />
              <span className="font-semibold text-[#FF6B00]">Últimos 7 dias</span>
              {weeklyBarChart.isPreview && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Prévia ilustrativa</span>
                </>
              )}
            </div>
            <h3 className="mt-1 text-base sm:text-lg font-bold text-[#0F172A] dark:text-white tracking-tight">
              Frequência e volume de treino
            </h3>
          </div>

          <div
            role="tablist"
            aria-label="Alternar métrica semanal"
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F1F5F9] dark:bg-[#0B0B0D] border border-[#E2E8F0] dark:border-[#26262B]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={volumeMetric === "volume"}
              onClick={() => setVolumeMetric("volume")}
              className={`relative min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                volumeMetric === "volume"
                  ? "text-white"
                  : "text-[#475569] dark:text-[#A1A1AA] hover:text-[#0F172A] dark:hover:text-white"
              }`}
            >
              {volumeMetric === "volume" && (
                <motion.span
                  layoutId="bianco-chart-volume-pill"
                  transition={NAV_SPRING}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-lg bg-[#FF6B00]"
                />
              )}
              <span className="relative z-10">Volume (kg)</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={volumeMetric === "minutes"}
              onClick={() => setVolumeMetric("minutes")}
              className={`relative min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                volumeMetric === "minutes"
                  ? "text-white"
                  : "text-[#475569] dark:text-[#A1A1AA] hover:text-[#0F172A] dark:hover:text-white"
              }`}
            >
              {volumeMetric === "minutes" && (
                <motion.span
                  layoutId="bianco-chart-volume-pill"
                  transition={NAV_SPRING}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-lg bg-[#FF6B00]"
                />
              )}
              <span className="relative z-10">Minutos</span>
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-4 text-[11px] font-semibold text-[#475569] dark:text-[#A1A1AA]">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="w-2.5 h-2.5 rounded-xs bg-[#FF6B00]" />
            <span>
              {volumeMetric === "volume" ? "Carga total (kg)" : "Duração (min)"}
            </span>
          </span>
          {activeAvg > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="w-4 h-0.5 border-t-2 border-dashed border-[#64748B]"
              />
              <span className="font-mono tabular-nums">
                Média por dia ativo:{" "}
                {volumeMetric === "volume"
                  ? `${activeAvg.toLocaleString("pt-BR")} kg`
                  : `${activeAvg} min`}
              </span>
            </span>
          )}
        </div>

        <div className="mt-3 h-[230px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={weeklyBarChart.data}
              margin={{ top: 14, right: 10, left: 0, bottom: 2 }}
            >
              <defs>
                <linearGradient
                  id="dashExecWorkoutBarGrad"
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop offset="0%" stopColor="#FF6B00" stopOpacity={0.98} />
                  <stop offset="100%" stopColor="#FB923C" stopOpacity={0.62} />
                </linearGradient>
              </defs>
              <CartesianGrid
                stroke={chartColors.gridStroke}
                strokeDasharray="3 4"
                strokeOpacity={0.65}
                vertical={false}
              />
              <XAxis
                dataKey="dayLabel"
                stroke={chartColors.axisStroke}
                tick={{
                  fill: chartColors.tickFill,
                  fontSize: 11,
                  fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                }}
                tickLine={false}
                axisLine={{ stroke: chartColors.gridStroke }}
                dy={5}
              />
              <YAxis
                width={44}
                stroke={chartColors.axisStroke}
                tick={{
                  fill: chartColors.tickFill,
                  fontSize: 11,
                  fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v: number) =>
                  volumeMetric === "volume" && v >= 1000
                    ? `${(v / 1000).toFixed(1)}t`
                    : `${v}`
                }
              />
              <Tooltip
                cursor={{
                  fill: isDark
                    ? "rgba(255, 107, 0, 0.08)"
                    : "rgba(255, 107, 0, 0.06)",
                  radius: 6,
                }}
                content={({ active, payload }) => {
                  const row = payload?.[0]?.payload;
                  if (!active || !row) return null;
                  const val =
                    volumeMetric === "volume"
                      ? `${Number(row.volumeKg).toLocaleString("pt-BR")} kg`
                      : `${Number(row.minutes)} min`;
                  return (
                    <ExecutiveChartTooltip
                      active={active}
                      title={`${row.dayLabel} · ${row.fullDate}`}
                      badge={
                        row.sessions > 0
                          ? {
                              text: `${row.sessions} ${row.sessions === 1 ? "treino" : "treinos"}`,
                              tone: "positive",
                            }
                          : { text: "Descanso", tone: "neutral" }
                      }
                      rows={[
                        {
                          label:
                            volumeMetric === "volume"
                              ? "Volume levantado"
                              : "Tempo de treino",
                          value: val,
                          color: "#FF6B00",
                        },
                      ]}
                      footer={
                        row.titles.length > 0
                          ? row.titles.join(" · ")
                          : "Sem sessão registrada neste dia."
                      }
                    />
                  );
                }}
              />
              {activeAvg > 0 && (
                <ReferenceLine
                  y={activeAvg}
                  stroke={isDark ? "#71717A" : "#94A3B8"}
                  strokeDasharray="4 4"
                  strokeWidth={1.25}
                />
              )}
              <Bar
                dataKey={volumeMetric === "volume" ? "volumeKg" : "minutes"}
                fill="url(#dashExecWorkoutBarGrad)"
                fillOpacity={weeklyBarChart.isPreview ? 0.65 : 1}
                radius={[8, 8, 2, 2]}
                maxBarSize={34}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="mt-3 pt-3 border-t border-[#E2E8F0] dark:border-[#26262B] flex items-center justify-between gap-2 text-xs">
          <span className="text-[#475569] dark:text-[#A1A1AA] font-mono tabular-nums">
            Total 7d:{" "}
            <strong className="text-[#0F172A] dark:text-white">
              {volumeMetric === "volume"
                ? `${weeklyBarChart.totalVolume.toLocaleString("pt-BR")} kg`
                : `${weeklyBarChart.totalMinutes} min`}
            </strong>
          </span>
          <button
            type="button"
            onClick={() => onNavigateTab("treinos")}
            className="text-[#FF6B00] hover:text-[#EA580C] dark:hover:text-orange-300 font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Registrar treino</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </motion.article>

      {/* CHART 3: Distribuição Diária de Macros (Unified Executive Donut Chart) */}
      <motion.article
        variants={chartCardVariants}
        whileHover={{ y: -2 }}
        transition={CARD_HOVER_TRANSITION}
        className="group relative overflow-hidden rounded-2xl bg-white dark:bg-[#151518] border border-[#E2E8F0] dark:border-[#26262B] hover:border-[#FF6B00]/40 shadow-sm dark:shadow-none transition-colors duration-200 p-5 flex flex-col justify-between"
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-[#FF6B00]/65 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200"
        />
        <div>
          <div className="flex items-center gap-2 text-xs text-[#475569] dark:text-[#A1A1AA]">
            <PieChartIcon className="w-3.5 h-3.5 text-[#FF6B00]" />
            <span className="font-semibold text-[#FF6B00]">Nutri IA · Mifflin-St Jeor</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">GET {metabolism.get} kcal</span>
          </div>
          <h3 className="mt-1 text-base sm:text-lg font-bold text-[#0F172A] dark:text-white tracking-tight">
            Distribuição diária de macros
          </h3>
        </div>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 items-center gap-4">
          <div className="relative h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={macroChart}
                  dataKey="kcal"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={64}
                  outerRadius={90}
                  paddingAngle={4}
                  cornerRadius={6}
                  stroke={chartColors.dotStroke}
                  strokeWidth={2}
                >
                  {macroChart.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip
                  content={({ active, payload }) => {
                    const p = payload?.[0]?.payload;
                    if (!active || !p) return null;
                    return (
                      <ExecutiveChartTooltip
                        active={active}
                        title={p.name}
                        badge={{ text: `${p.pct}%`, tone: "neutral" }}
                        rows={[
                          {
                            label: "Meta diária",
                            value: `${p.grams}g`,
                            subvalue: `(${p.kcal} kcal)`,
                            color: p.color,
                          },
                        ]}
                      />
                    );
                  }}
                />
              </PieChart>
            </ResponsiveContainer>

            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center"
            >
              <span className="font-mono text-2xl font-extrabold tabular-nums text-[#0F172A] dark:text-white leading-none">
                {metabolism.calorieTarget}
              </span>
              <span className="mt-1 text-[11px] font-medium text-[#475569] dark:text-[#A1A1AA]">
                kcal / dia
              </span>
            </div>
          </div>

          <div className="space-y-2.5">
            {macroChart.map((macro) => (
              <div
                key={macro.name}
                className="rounded-xl bg-[#F8FAFC] dark:bg-[#101013] border border-[#E2E8F0] dark:border-[#26262B] px-3.5 py-2.5 flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    aria-hidden="true"
                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: macro.color }}
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#0F172A] dark:text-white truncate">
                      {macro.name}
                    </p>
                    <p className="text-[11px] text-[#475569] dark:text-[#A1A1AA] font-mono tabular-nums">
                      {macro.kcal} kcal
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0 font-mono tabular-nums">
                  <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                    {macro.grams}g
                  </p>
                  <p className="text-[11px] font-semibold text-[#FF6B00]">
                    {macro.pct}%
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-3 pt-3 border-t border-[#E2E8F0] dark:border-[#26262B] flex items-center justify-between gap-2 text-xs">
          <span className="text-[#475569] dark:text-[#A1A1AA]">
            Déficit natural de{" "}
            <strong className="text-[#0F172A] dark:text-white font-mono tabular-nums">
              -{metabolism.deficitKcal} kcal/dia
            </strong>
          </span>
          <button
            type="button"
            onClick={() => onNavigateTab("nutri")}
            className="text-[#FF6B00] hover:text-[#EA580C] dark:hover:text-orange-300 font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Montar cardápio</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </motion.article>

      {/* CHART 4: Equilíbrio Muscular Semanal (Unified Horizontal Gradient Bar Chart) */}
      <motion.article
        variants={chartCardVariants}
        whileHover={{ y: -2 }}
        transition={CARD_HOVER_TRANSITION}
        className="group relative overflow-hidden rounded-2xl bg-white dark:bg-[#151518] border border-[#E2E8F0] dark:border-[#26262B] hover:border-[#FF6B00]/40 shadow-sm dark:shadow-none transition-colors duration-200 p-5 flex flex-col justify-between"
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-[#FF6B00]/65 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200"
        />
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs text-[#475569] dark:text-[#A1A1AA]">
              <Activity className="w-3.5 h-3.5 text-[#FF6B00]" />
              <span className="font-semibold text-[#FF6B00]">Séries na semana</span>
              {muscleBalance.isPreview && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Prévia ilustrativa</span>
                </>
              )}
            </div>
            <h3 className="mt-1 text-base sm:text-lg font-bold text-[#0F172A] dark:text-white tracking-tight">
              Equilíbrio muscular
            </h3>
          </div>

          <span className="px-2.5 py-1 rounded-lg bg-[#F8FAFC] dark:bg-[#0B0B0D] border border-[#E2E8F0] dark:border-[#26262B] font-mono text-[11px] font-bold tabular-nums text-[#0F172A] dark:text-white">
            {muscleBalance.totalSets} séries
          </span>
        </div>

        <div className="mt-4 h-[230px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={muscleBalance.data}
              layout="vertical"
              margin={{ top: 4, right: 18, left: 4, bottom: 4 }}
            >
              <defs>
                <linearGradient
                  id="dashExecBalanceBarGrad"
                  x1="0"
                  y1="0"
                  x2="1"
                  y2="0"
                >
                  <stop offset="0%" stopColor="#EA580C" stopOpacity={0.85} />
                  <stop offset="100%" stopColor="#FF6B00" stopOpacity={1} />
                </linearGradient>
              </defs>
              <CartesianGrid
                stroke={chartColors.gridStroke}
                strokeDasharray="3 4"
                strokeOpacity={0.6}
                horizontal={false}
              />
              <XAxis
                type="number"
                domain={[0, muscleBalance.maxSeries]}
                stroke={chartColors.axisStroke}
                tick={{
                  fill: chartColors.tickFill,
                  fontSize: 11,
                  fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                }}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                type="category"
                dataKey="muscle"
                width={64}
                stroke={chartColors.axisStroke}
                tick={{
                  fill: chartColors.strongTickFill,
                  fontSize: 11,
                  fontWeight: 600,
                }}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                cursor={{
                  fill: isDark
                    ? "rgba(255, 107, 0, 0.08)"
                    : "rgba(255, 107, 0, 0.05)",
                }}
                content={({ active, payload }) => {
                  const row = payload?.[0]?.payload;
                  if (!active || !row) return null;
                  return (
                    <ExecutiveChartTooltip
                      active={active}
                      title={row.muscle}
                      badge={{ text: `${row.sharePct}%`, tone: "neutral" }}
                      rows={[
                        {
                          label: "Volume semanal",
                          value: `${row.series} séries`,
                          color: "#FF6B00",
                        },
                      ]}
                    />
                  );
                }}
              />
              <Bar
                dataKey="series"
                fill="url(#dashExecBalanceBarGrad)"
                fillOpacity={muscleBalance.isPreview ? 0.65 : 1}
                radius={[0, 8, 8, 0]}
                barSize={18}
                background={{ fill: chartColors.barTrackFill, radius: 8 }}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="mt-3 pt-3 border-t border-[#E2E8F0] dark:border-[#26262B] flex items-center justify-between gap-2 text-xs">
          <span className="text-[#475569] dark:text-[#A1A1AA] inline-flex items-center gap-1.5 min-w-0 truncate">
            <Activity className="w-3.5 h-3.5 text-[#FF6B00] shrink-0" />
            <span className="truncate">
              Foco sugerido:{" "}
              <strong className="text-[#0F172A] dark:text-white">
                {muscleBalance.lowest.muscle}
              </strong>{" "}
              <span className="font-mono tabular-nums">
                ({muscleBalance.lowest.series} séries)
              </span>
            </span>
          </span>
          <button
            type="button"
            onClick={() => onNavigateTab("treinos")}
            className="text-[#FF6B00] hover:text-[#EA580C] dark:hover:text-orange-300 font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Equilibrar</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </motion.article>

      {/* CHART 5 (Full Width): Radar de Circunferências (Última Medição vs Base Inicial) */}
      <CircumferenceRadarChart
        measurements={state.measurements}
        primaryGoal={state.goals.primary}
        onActionClick={() => onNavigateTab("evolucao")}
        className="lg:col-span-2"
      />

      {/* CHART 6 (Full Width): Evolução de Medidas Corporais (cm) */}
      <MeasurementsEvolutionChart
        measurements={state.measurements}
        onActionClick={() => onNavigateTab("evolucao")}
        actionLabel="Registrar medidas"
        className="lg:col-span-2"
      />
    </motion.section>
  );
};
