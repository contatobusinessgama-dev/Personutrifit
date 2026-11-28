import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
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
  Radar as RadarIcon,
  Scale,
} from "lucide-react";
import { useTheme } from "./ErrorBoundary";
import { ChartTypeSelector } from "./ChartTypeSelector";
import { MeasurementsEvolutionChart } from "./MeasurementsEvolutionChart";
import { EXERCISE_MAP } from "../data/exercises";
import { BiancoAppState, MetabolicResult, MuscleGroupId, TabId } from "../types";
import {
  BIANCO_EASE,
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
type BalanceChartView = "radar" | "bar" | "bar_vertical" | "area";
type WeightChartPeriod = "30d" | "90d" | "all";
type WeightVisualType = "line" | "area" | "bar" | "composed";
type WorkoutVisualType = "bar" | "line" | "area" | "composed";
type MacroVisualType = "donut" | "pie" | "bar" | "radar";

const WEIGHT_TYPE_OPTIONS: { id: WeightVisualType; label: string }[] = [
  { id: "line", label: "Linha" },
  { id: "area", label: "Área" },
  { id: "bar", label: "Barras" },
  { id: "composed", label: "Misto" },
];

const WORKOUT_TYPE_OPTIONS: { id: WorkoutVisualType; label: string }[] = [
  { id: "bar", label: "Barras" },
  { id: "line", label: "Linha" },
  { id: "area", label: "Área" },
  { id: "composed", label: "Misto" },
];

const MACRO_TYPE_OPTIONS: { id: MacroVisualType; label: string }[] = [
  { id: "donut", label: "Rosca" },
  { id: "pie", label: "Pizza" },
  { id: "bar", label: "Barras" },
  { id: "radar", label: "Radar" },
];

const BALANCE_TYPE_OPTIONS: { id: BalanceChartView; label: string }[] = [
  { id: "radar", label: "Radar" },
  { id: "bar", label: "Barras" },
  { id: "bar_vertical", label: "Colunas" },
  { id: "area", label: "Área" },
];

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

  if (text.includes("costa") || text.includes("puxar") || text.includes("dorsal") || text.includes("upper") || text.includes("superior")) {
    hits.add("Costas");
  }
  if (text.includes("peito") || text.includes("empurrar") || text.includes("upper") || text.includes("superior")) {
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
  if (text.includes("ombro") || text.includes("deltoide") || text.includes("upper") || text.includes("superior")) {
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
  const [balanceView, setBalanceView] = useState<BalanceChartView>("radar");
  const [weightPeriod, setWeightPeriod] = useState<WeightChartPeriod>("all");
  const [weightChartType, setWeightChartType] =
    useState<WeightVisualType>("line");
  const [workoutChartType, setWorkoutChartType] =
    useState<WorkoutVisualType>("bar");
  const [macroChartType, setMacroChartType] =
    useState<MacroVisualType>("donut");

  const chartColors = useMemo(
    () => ({
      gridStroke: isDark ? "#26262B" : "#E2E8F0",
      axisStroke: isDark ? "#71717A" : "#94A3B8",
      tickFill: isDark ? "#A1A1AA" : "#475569",
      strongTickFill: isDark ? "#D4D4D8" : "#334155",
      donutStroke: isDark ? "#151518" : "#FFFFFF",
      refLabelFill: isDark ? "#FDBA74" : "#EA580C",
      fatColor: isDark ? "#71717A" : "#64748B",
      metaStroke: isDark ? "#71717A" : "#94A3B8",
      tooltipStyle: {
        backgroundColor: isDark ? "#0B0B0D" : "#FFFFFF",
        border: isDark ? "1px solid #26262B" : "1px solid #E2E8F0",
        borderRadius: "12px",
        fontSize: "12px",
        color: isDark ? "#FFFFFF" : "#0F172A",
        boxShadow: isDark ? undefined : "0 8px 24px rgba(15, 23, 42, 0.08)",
      },
      tooltipLabelStyle: {
        color: isDark ? "#A1A1AA" : "#475569",
        marginBottom: "4px",
      },
    }),
    [isDark]
  );

  // 1. Weight Evolution Over Time Data (Recharts LineChart based on collected measurements)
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
      const deltaStart = Number((m.weightKg - startWeight).toFixed(1));
      return {
        label: formatDayMonth(m.date),
        fullDate:
          m.id === "profile_baseline"
            ? `${formatFullDateBr(m.date)} (Peso inicial do perfil)`
            : formatFullDateBr(m.date),
        peso,
        meta: targetKg,
        deltaPrev,
        deltaStart,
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
  }, [state.measurements, state.profile.weightKg, state.profile.targetWeightKg, weightPeriod]);

  // 2. Last 7 Days Workout Frequency & Volume Data (BarChart)
  const weeklyBarChart = useMemo(() => {
    const now = new Date();
    const days: {
      iso: string;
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

    if (realCount > 0) {
      return {
        isPreview: false,
        data: days,
        totalVolume: days.reduce((s, d) => s + d.volumeKg, 0),
        totalMinutes: days.reduce((s, d) => s + d.minutes, 0),
      };
    }

    // Elegant illustrative 7-day preview when no workouts logged yet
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

    return {
      isPreview: true,
      data: previewDays,
      totalVolume: previewDays.reduce((s, d) => s + d.volumeKg, 0),
      totalMinutes: previewDays.reduce((s, d) => s + d.minutes, 0),
    };
  }, [state.workoutHistory]);

  // 3. Nutrition Macro Distribution Data (Donut PieChart)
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

  // 4. Weekly Muscle Balance Data (RadarChart / Horizontal Bars)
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

    // Also credit any live checked sets in today's active workout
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

    const data = MUSCLE_AXES.map((axis) => ({
      muscle: axis,
      series: finalCounts[axis],
    }));

    const lowest = [...data].sort((a, b) => a.series - b.series)[0];
    const maxSeries = Math.max(12, ...data.map((d) => d.series));

    return { isPreview, data, lowest, maxSeries };
  }, [state.workoutHistory, state.exerciseLogs]);

  return (
    <motion.section
      variants={kpiGridVariants}
      aria-label="Análise gráfica de desempenho e nutrição"
      className="grid grid-cols-1 lg:grid-cols-2 gap-5"
    >
      {/* CHART 1: LineChart — Evolução de Peso ao Longo do Tempo */}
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
            <h3 className="mt-1 text-base sm:text-lg font-bold text-[#0F172A] dark:text-white">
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

        <div className="mt-2.5 flex items-center justify-end">
          <ChartTypeSelector
            value={weightChartType}
            onChange={setWeightChartType}
            options={WEIGHT_TYPE_OPTIONS}
            ariaLabel="Escolher tipo de gráfico de evolução do peso"
          />
        </div>

        <div className="mt-3 h-[230px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            {weightChartType === "line" ? (
              <LineChart
                data={weightChart.data}
                margin={{ top: 12, right: 14, left: 0, bottom: 2 }}
              >
                <CartesianGrid
                  stroke={chartColors.gridStroke}
                  strokeDasharray="3 3"
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                  tickLine={false}
                  axisLine={{ stroke: chartColors.gridStroke }}
                />
                <YAxis
                  width={48}
                  domain={[weightChart.minVal, weightChart.maxVal]}
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  unit="kg"
                />
                <Tooltip
                  contentStyle={chartColors.tooltipStyle}
                  labelStyle={chartColors.tooltipLabelStyle}
                  labelFormatter={(_, payload) => {
                    const row = payload?.[0]?.payload;
                    if (!row) return "";
                    const deltaLabel =
                      row.deltaPrev === 0
                        ? ""
                        : ` (${row.deltaPrev > 0 ? "+" : ""}${row.deltaPrev.toFixed(1)} kg vs anterior)`;
                    return `${row.fullDate}${deltaLabel}`;
                  }}
                  formatter={(value: unknown, name: unknown) => {
                    const kg = Number(value);
                    if (!Number.isFinite(kg)) return ["—", String(name)];
                    if (name === "meta") {
                      return [`${kg.toFixed(1)} kg`, "Peso Meta"];
                    }
                    const diff = Number((kg - weightChart.targetKg).toFixed(1));
                    const diffText =
                      Math.abs(diff) < 0.05
                        ? "Na meta!"
                        : diff > 0
                        ? `+${diff.toFixed(1)} kg da meta`
                        : `${diff.toFixed(1)} kg da meta`;
                    return [`${kg.toFixed(1)} kg (${diffText})`, "Peso Registrado"];
                  }}
                />
                <Legend
                  verticalAlign="top"
                  height={26}
                  iconType="circle"
                  formatter={(value) => (
                    <span className="text-[11px] font-semibold text-[#334155] dark:text-[#D4D4D8]">
                      {value === "meta"
                        ? `Meta (${weightChart.targetKg.toFixed(1)} kg)`
                        : "Peso registrado (kg)"}
                    </span>
                  )}
                />
                <ReferenceLine
                  y={weightChart.targetKg}
                  stroke="#F97316"
                  strokeDasharray="5 5"
                  strokeWidth={1.5}
                  strokeOpacity={0.75}
                />
                <Line
                  type="monotone"
                  dataKey="meta"
                  name="meta"
                  stroke={chartColors.metaStroke}
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                  dot={false}
                  activeDot={false}
                />
                <Line
                  type="monotone"
                  dataKey="peso"
                  name="peso"
                  stroke="#FF6B00"
                  strokeWidth={2.75}
                  dot={{
                    r: 4,
                    fill: "#FF6B00",
                    stroke: chartColors.donutStroke,
                    strokeWidth: 2,
                  }}
                  activeDot={{
                    r: 6,
                    fill: "#FF6B00",
                    stroke: "#FFFFFF",
                    strokeWidth: 2,
                  }}
                />
              </LineChart>
            ) : weightChartType === "area" ? (
              <AreaChart
                data={weightChart.data}
                margin={{ top: 12, right: 14, left: 0, bottom: 2 }}
              >
                <defs>
                  <linearGradient
                    id="dashWeightAreaGrad"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop offset="5%" stopColor="#FF6B00" stopOpacity={0.34} />
                    <stop offset="95%" stopColor="#FF6B00" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  stroke={chartColors.gridStroke}
                  strokeDasharray="3 3"
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                  tickLine={false}
                  axisLine={{ stroke: chartColors.gridStroke }}
                />
                <YAxis
                  width={48}
                  domain={[weightChart.minVal, weightChart.maxVal]}
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  unit="kg"
                />
                <Tooltip
                  contentStyle={chartColors.tooltipStyle}
                  labelStyle={chartColors.tooltipLabelStyle}
                  labelFormatter={(_, payload) =>
                    String(payload?.[0]?.payload?.fullDate || "")
                  }
                  formatter={(value: unknown) => {
                    const kg = Number(value);
                    return [
                      Number.isFinite(kg) ? `${kg.toFixed(1)} kg` : "—",
                      "Peso Registrado",
                    ];
                  }}
                />
                <ReferenceLine
                  y={weightChart.targetKg}
                  stroke="#10B981"
                  strokeDasharray="5 5"
                  strokeWidth={1.75}
                />
                <Area
                  type="monotone"
                  dataKey="peso"
                  name="peso"
                  stroke="#FF6B00"
                  strokeWidth={2.5}
                  fill="url(#dashWeightAreaGrad)"
                  dot={{
                    r: 3.5,
                    fill: "#FF6B00",
                    stroke: chartColors.donutStroke,
                    strokeWidth: 1.5,
                  }}
                />
              </AreaChart>
            ) : weightChartType === "bar" ? (
              <BarChart
                data={weightChart.data}
                margin={{ top: 12, right: 14, left: 0, bottom: 2 }}
              >
                <CartesianGrid
                  stroke={chartColors.gridStroke}
                  strokeDasharray="3 3"
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                  tickLine={false}
                  axisLine={{ stroke: chartColors.gridStroke }}
                />
                <YAxis
                  width={48}
                  domain={[weightChart.minVal, weightChart.maxVal]}
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  unit="kg"
                />
                <Tooltip
                  cursor={{ fill: "rgba(255, 107, 0, 0.08)" }}
                  contentStyle={chartColors.tooltipStyle}
                  labelStyle={chartColors.tooltipLabelStyle}
                  labelFormatter={(_, payload) =>
                    String(payload?.[0]?.payload?.fullDate || "")
                  }
                  formatter={(value: unknown) => {
                    const kg = Number(value);
                    return [
                      Number.isFinite(kg) ? `${kg.toFixed(1)} kg` : "—",
                      "Peso Registrado",
                    ];
                  }}
                />
                <ReferenceLine
                  y={weightChart.targetKg}
                  stroke="#10B981"
                  strokeDasharray="5 5"
                  strokeWidth={1.75}
                />
                <Bar
                  dataKey="peso"
                  name="peso"
                  fill="#FF6B00"
                  radius={[7, 7, 2, 2]}
                  maxBarSize={34}
                />
              </BarChart>
            ) : (
              <ComposedChart
                data={weightChart.data}
                margin={{ top: 12, right: 14, left: 0, bottom: 2 }}
              >
                <CartesianGrid
                  stroke={chartColors.gridStroke}
                  strokeDasharray="3 3"
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                  tickLine={false}
                  axisLine={{ stroke: chartColors.gridStroke }}
                />
                <YAxis
                  width={48}
                  domain={[weightChart.minVal, weightChart.maxVal]}
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  unit="kg"
                />
                <Tooltip
                  cursor={{ fill: "rgba(255, 107, 0, 0.08)" }}
                  contentStyle={chartColors.tooltipStyle}
                  labelStyle={chartColors.tooltipLabelStyle}
                  labelFormatter={(_, payload) =>
                    String(payload?.[0]?.payload?.fullDate || "")
                  }
                  formatter={(value: unknown, name: unknown) => {
                    const kg = Number(value);
                    return [
                      Number.isFinite(kg) ? `${kg.toFixed(1)} kg` : "—",
                      name === "meta" ? "Peso Meta" : "Peso Registrado",
                    ];
                  }}
                />
                <Bar
                  dataKey="peso"
                  name="peso"
                  fill="#FF6B00"
                  fillOpacity={0.28}
                  radius={[6, 6, 0, 0]}
                  maxBarSize={32}
                />
                <Line
                  type="monotone"
                  dataKey="meta"
                  name="meta"
                  stroke="#10B981"
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="peso"
                  name="peso"
                  legendType="none"
                  stroke="#FF6B00"
                  strokeWidth={2.5}
                  dot={{
                    r: 3.5,
                    fill: "#FF6B00",
                    stroke: chartColors.donutStroke,
                    strokeWidth: 1.5,
                  }}
                />
              </ComposedChart>
            )}
          </ResponsiveContainer>
        </div>

        <div className="mt-3 pt-3 border-t border-[#E2E8F0] dark:border-[#26262B] flex items-center justify-between gap-2 text-xs">
          <span className="text-[#475569] dark:text-[#A1A1AA]">
            {weightChart.totalCount === 0
              ? "Exibindo peso do perfil. Registre pesagens para acompanhar a curva."
              : weightChart.totalCount === 1
              ? "1 medição registrada. Adicione novas pesagens para ver a linha de tendência."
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

      {/* CHART 2: BarChart — Frequência e Volume de Treino (Últimos 7 dias) */}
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
            <h3 className="mt-1 text-base sm:text-lg font-bold text-[#0F172A] dark:text-white">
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
              className={`relative min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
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
              className={`relative min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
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

        <div className="mt-2.5 flex items-center justify-end">
          <ChartTypeSelector
            value={workoutChartType}
            onChange={setWorkoutChartType}
            options={WORKOUT_TYPE_OPTIONS}
            ariaLabel="Escolher tipo de gráfico de treino semanal"
          />
        </div>

        <div className="mt-3 h-[230px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            {workoutChartType === "bar" ? (
              <BarChart
                data={weeklyBarChart.data}
                margin={{ top: 14, right: 8, left: 0, bottom: 0 }}
              >
                <CartesianGrid
                  stroke={chartColors.gridStroke}
                  strokeDasharray="3 3"
                  vertical={false}
                />
                <XAxis
                  dataKey="dayLabel"
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  width={42}
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v: number) =>
                    volumeMetric === "volume" && v >= 1000
                      ? `${(v / 1000).toFixed(1)}t`
                      : `${v}`
                  }
                />
                <Tooltip
                  cursor={{ fill: "rgba(255, 107, 0, 0.08)" }}
                  contentStyle={chartColors.tooltipStyle}
                  labelStyle={chartColors.tooltipLabelStyle}
                  formatter={(value: unknown) => {
                    const num = Number(value) || 0;
                    return volumeMetric === "volume"
                      ? [`${num.toLocaleString("pt-BR")} kg`, "Volume levantado"]
                      : [`${num} min`, "Tempo de treino"];
                  }}
                />
                <Bar
                  dataKey={volumeMetric === "volume" ? "volumeKg" : "minutes"}
                  fill="#FF6B00"
                  fillOpacity={weeklyBarChart.isPreview ? 0.55 : 0.95}
                  radius={[8, 8, 2, 2]}
                  maxBarSize={36}
                />
              </BarChart>
            ) : workoutChartType === "line" ? (
              <LineChart
                data={weeklyBarChart.data}
                margin={{ top: 14, right: 12, left: 0, bottom: 0 }}
              >
                <CartesianGrid
                  stroke={chartColors.gridStroke}
                  strokeDasharray="3 3"
                  vertical={false}
                />
                <XAxis
                  dataKey="dayLabel"
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  width={42}
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v: number) =>
                    volumeMetric === "volume" && v >= 1000
                      ? `${(v / 1000).toFixed(1)}t`
                      : `${v}`
                  }
                />
                <Tooltip
                  contentStyle={chartColors.tooltipStyle}
                  labelStyle={chartColors.tooltipLabelStyle}
                  formatter={(value: unknown) => {
                    const num = Number(value) || 0;
                    return volumeMetric === "volume"
                      ? [`${num.toLocaleString("pt-BR")} kg`, "Volume levantado"]
                      : [`${num} min`, "Tempo de treino"];
                  }}
                />
                <Line
                  type="monotone"
                  dataKey={volumeMetric === "volume" ? "volumeKg" : "minutes"}
                  stroke="#FF6B00"
                  strokeWidth={2.75}
                  dot={{
                    r: 4,
                    fill: "#FF6B00",
                    stroke: chartColors.donutStroke,
                    strokeWidth: 2,
                  }}
                  activeDot={{
                    r: 6,
                    fill: "#FF6B00",
                    stroke: "#FFFFFF",
                    strokeWidth: 2,
                  }}
                />
              </LineChart>
            ) : workoutChartType === "area" ? (
              <AreaChart
                data={weeklyBarChart.data}
                margin={{ top: 14, right: 12, left: 0, bottom: 0 }}
              >
                <defs>
                  <linearGradient
                    id="dashWorkoutAreaGrad"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop offset="5%" stopColor="#FF6B00" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#FF6B00" stopOpacity={0.03} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  stroke={chartColors.gridStroke}
                  strokeDasharray="3 3"
                  vertical={false}
                />
                <XAxis
                  dataKey="dayLabel"
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  width={42}
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v: number) =>
                    volumeMetric === "volume" && v >= 1000
                      ? `${(v / 1000).toFixed(1)}t`
                      : `${v}`
                  }
                />
                <Tooltip
                  contentStyle={chartColors.tooltipStyle}
                  labelStyle={chartColors.tooltipLabelStyle}
                  formatter={(value: unknown) => {
                    const num = Number(value) || 0;
                    return volumeMetric === "volume"
                      ? [`${num.toLocaleString("pt-BR")} kg`, "Volume levantado"]
                      : [`${num} min`, "Tempo de treino"];
                  }}
                />
                <Area
                  type="monotone"
                  dataKey={volumeMetric === "volume" ? "volumeKg" : "minutes"}
                  stroke="#FF6B00"
                  strokeWidth={2.5}
                  fill="url(#dashWorkoutAreaGrad)"
                  dot={{
                    r: 3.5,
                    fill: "#FF6B00",
                    stroke: chartColors.donutStroke,
                    strokeWidth: 1.5,
                  }}
                />
              </AreaChart>
            ) : (
              <ComposedChart
                data={weeklyBarChart.data}
                margin={{ top: 14, right: 12, left: 0, bottom: 0 }}
              >
                <CartesianGrid
                  stroke={chartColors.gridStroke}
                  strokeDasharray="3 3"
                  vertical={false}
                />
                <XAxis
                  dataKey="dayLabel"
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  width={42}
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v: number) =>
                    volumeMetric === "volume" && v >= 1000
                      ? `${(v / 1000).toFixed(1)}t`
                      : `${v}`
                  }
                />
                <Tooltip
                  cursor={{ fill: "rgba(255, 107, 0, 0.08)" }}
                  contentStyle={chartColors.tooltipStyle}
                  labelStyle={chartColors.tooltipLabelStyle}
                  formatter={(value: unknown) => {
                    const num = Number(value) || 0;
                    return volumeMetric === "volume"
                      ? [`${num.toLocaleString("pt-BR")} kg`, "Volume levantado"]
                      : [`${num} min`, "Tempo de treino"];
                  }}
                />
                <Bar
                  dataKey={volumeMetric === "volume" ? "volumeKg" : "minutes"}
                  fill="#FF6B00"
                  fillOpacity={0.32}
                  radius={[7, 7, 2, 2]}
                  maxBarSize={34}
                />
                <Line
                  type="monotone"
                  dataKey={volumeMetric === "volume" ? "volumeKg" : "minutes"}
                  stroke="#FF6B00"
                  strokeWidth={2.5}
                  dot={{
                    r: 3.5,
                    fill: "#FF6B00",
                    stroke: chartColors.donutStroke,
                    strokeWidth: 1.5,
                  }}
                />
              </ComposedChart>
            )}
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

      {/* CHART 3: Donut PieChart — Distribuição de Macros (Nutrição) */}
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
              <PieChartIcon className="w-3.5 h-3.5 text-[#FF6B00]" />
              <span className="font-semibold text-[#FF6B00]">Nutri IA · Mifflin-St Jeor</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">GET {metabolism.get} kcal</span>
            </div>
            <h3 className="mt-1 text-base sm:text-lg font-bold text-[#0F172A] dark:text-white">
              Distribuição diária de macros
            </h3>
          </div>

          <ChartTypeSelector
            value={macroChartType}
            onChange={setMacroChartType}
            options={MACRO_TYPE_OPTIONS}
            ariaLabel="Escolher tipo de gráfico de distribuição de macros"
          />
        </div>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 items-center gap-4">
          {/* Interactive Macro Visual (Donut / Pie / Bars / Radar) */}
          <div className="relative h-[215px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              {macroChartType === "donut" || macroChartType === "pie" ? (
                <PieChart>
                  <Pie
                    data={macroChart}
                    dataKey="kcal"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={macroChartType === "donut" ? 62 : 0}
                    outerRadius={88}
                    paddingAngle={macroChartType === "donut" ? 3 : 1}
                    stroke={chartColors.donutStroke}
                    strokeWidth={2}
                  >
                    {macroChart.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={chartColors.tooltipStyle}
                    formatter={(
                      _value: unknown,
                      _name: unknown,
                      props: {
                        payload?: {
                          grams: number;
                          pct: number;
                          kcal: number;
                          name: string;
                        };
                      }
                    ) => {
                      const p = props?.payload;
                      if (!p) return ["", ""];
                      return [`${p.grams}g (${p.pct}% · ${p.kcal} kcal)`, p.name];
                    }}
                  />
                </PieChart>
              ) : macroChartType === "bar" ? (
                <BarChart
                  data={macroChart}
                  layout="vertical"
                  margin={{ top: 10, right: 16, left: 6, bottom: 10 }}
                >
                  <CartesianGrid
                    stroke={chartColors.gridStroke}
                    strokeDasharray="3 3"
                    horizontal={false}
                  />
                  <XAxis
                    type="number"
                    stroke={chartColors.axisStroke}
                    tick={{ fill: chartColors.tickFill, fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                    unit="%"
                    domain={[0, 100]}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={78}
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
                    cursor={{ fill: "rgba(255, 107, 0, 0.08)" }}
                    contentStyle={chartColors.tooltipStyle}
                    formatter={(
                      _value: unknown,
                      _name: unknown,
                      props: {
                        payload?: {
                          grams: number;
                          pct: number;
                          kcal: number;
                          name: string;
                        };
                      }
                    ) => {
                      const p = props?.payload;
                      if (!p) return ["", ""];
                      return [`${p.grams}g (${p.pct}% · ${p.kcal} kcal)`, p.name];
                    }}
                  />
                  <Bar dataKey="pct" radius={[0, 6, 6, 0]} barSize={22}>
                    {macroChart.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              ) : (
                <RadarChart
                  cx="50%"
                  cy="52%"
                  outerRadius="68%"
                  data={macroChart}
                >
                  <PolarGrid stroke={chartColors.gridStroke} />
                  <PolarAngleAxis
                    dataKey="name"
                    tick={{
                      fill: chartColors.strongTickFill,
                      fontSize: 11,
                      fontWeight: 600,
                    }}
                  />
                  <PolarRadiusAxis
                    domain={[0, 70]}
                    tick={false}
                    axisLine={false}
                  />
                  <Tooltip
                    contentStyle={chartColors.tooltipStyle}
                    formatter={(
                      _value: unknown,
                      _name: unknown,
                      props: {
                        payload?: {
                          grams: number;
                          pct: number;
                          kcal: number;
                          name: string;
                        };
                      }
                    ) => {
                      const p = props?.payload;
                      if (!p) return ["", ""];
                      return [`${p.grams}g (${p.pct}% · ${p.kcal} kcal)`, p.name];
                    }}
                  />
                  <Radar
                    name="% Calorias"
                    dataKey="pct"
                    stroke="#FF6B00"
                    strokeWidth={2}
                    fill="#FF6B00"
                    fillOpacity={0.34}
                  />
                </RadarChart>
              )}
            </ResponsiveContainer>

            {/* Centered Kcal readout (only in Donut mode) */}
            {macroChartType === "donut" && (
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
            )}
          </div>

          {/* Accessible Macro Legend Breakdown */}
          <div className="space-y-3">
            {macroChart.map((macro) => (
              <div
                key={macro.name}
                className="rounded-xl bg-[#F8FAFC] dark:bg-[#101013] border border-[#E2E8F0] dark:border-[#26262B] px-3.5 py-2.5 flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    aria-hidden="true"
                    className="w-2.5 h-2.5 rounded-sm shrink-0"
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

      {/* CHART 4: RadarChart / Horizontal Bar — Equilíbrio Muscular Semanal */}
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
              <RadarIcon className="w-3.5 h-3.5 text-[#FF6B00]" />
              <span className="font-semibold text-[#FF6B00]">Séries na semana</span>
              {muscleBalance.isPreview && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Prévia ilustrativa</span>
                </>
              )}
            </div>
            <h3 className="mt-1 text-base sm:text-lg font-bold text-[#0F172A] dark:text-white">
              Equilíbrio muscular
            </h3>
          </div>

          <ChartTypeSelector
            value={balanceView}
            onChange={setBalanceView}
            options={BALANCE_TYPE_OPTIONS}
            ariaLabel="Escolher tipo de gráfico de equilíbrio muscular"
          />
        </div>

        <div className="mt-4 h-[230px] w-full">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={balanceView}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16, ease: BIANCO_EASE }}
              className="h-full w-full"
            >
              {balanceView === "radar" ? (
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart
                    cx="50%"
                    cy="50%"
                    outerRadius="68%"
                    data={muscleBalance.data}
                  >
                    <PolarGrid stroke={chartColors.gridStroke} />
                    <PolarAngleAxis
                      dataKey="muscle"
                      tick={{
                        fill: chartColors.strongTickFill,
                        fontSize: 11,
                        fontWeight: 600,
                      }}
                    />
                    <PolarRadiusAxis
                      angle={30}
                      domain={[0, muscleBalance.maxSeries]}
                      tick={false}
                      axisLine={false}
                    />
                    <Tooltip
                      contentStyle={chartColors.tooltipStyle}
                      formatter={(val: unknown) => [
                        `${Number(val) || 0} séries`,
                        "Volume semanal",
                      ]}
                    />
                    <Radar
                      name="Séries"
                      dataKey="series"
                      stroke="#FF6B00"
                      strokeWidth={2}
                      fill="#FF6B00"
                      fillOpacity={muscleBalance.isPreview ? 0.22 : 0.34}
                    />
                  </RadarChart>
                </ResponsiveContainer>
              ) : balanceView === "bar" ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={muscleBalance.data}
                    layout="vertical"
                    margin={{ top: 4, right: 20, left: 6, bottom: 4 }}
                  >
                    <CartesianGrid
                      stroke={chartColors.gridStroke}
                      strokeDasharray="3 3"
                      horizontal={false}
                    />
                    <XAxis
                      type="number"
                      stroke={chartColors.axisStroke}
                      tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="muscle"
                      width={60}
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
                      cursor={{ fill: "rgba(255, 107, 0, 0.08)" }}
                      contentStyle={chartColors.tooltipStyle}
                      formatter={(val: unknown) => [
                        `${Number(val) || 0} séries`,
                        "Na semana",
                      ]}
                    />
                    <Bar
                      dataKey="series"
                      fill="#FF6B00"
                      fillOpacity={muscleBalance.isPreview ? 0.55 : 0.95}
                      radius={[0, 6, 6, 0]}
                      barSize={18}
                    />
                  </BarChart>
                </ResponsiveContainer>
              ) : balanceView === "bar_vertical" ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={muscleBalance.data}
                    margin={{ top: 10, right: 12, left: 0, bottom: 2 }}
                  >
                    <CartesianGrid
                      stroke={chartColors.gridStroke}
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="muscle"
                      stroke={chartColors.axisStroke}
                      tick={{ fill: chartColors.strongTickFill, fontSize: 11 }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      width={34}
                      stroke={chartColors.axisStroke}
                      tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: "rgba(255, 107, 0, 0.08)" }}
                      contentStyle={chartColors.tooltipStyle}
                      formatter={(val: unknown) => [
                        `${Number(val) || 0} séries`,
                        "Na semana",
                      ]}
                    />
                    <Bar
                      dataKey="series"
                      fill="#FF6B00"
                      fillOpacity={muscleBalance.isPreview ? 0.55 : 0.95}
                      radius={[7, 7, 2, 2]}
                      maxBarSize={36}
                    />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={muscleBalance.data}
                    margin={{ top: 10, right: 14, left: 0, bottom: 2 }}
                  >
                    <defs>
                      <linearGradient
                        id="dashBalanceAreaGrad"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop offset="5%" stopColor="#FF6B00" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#FF6B00" stopOpacity={0.03} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      stroke={chartColors.gridStroke}
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="muscle"
                      stroke={chartColors.axisStroke}
                      tick={{ fill: chartColors.strongTickFill, fontSize: 11 }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      width={34}
                      stroke={chartColors.axisStroke}
                      tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      contentStyle={chartColors.tooltipStyle}
                      formatter={(val: unknown) => [
                        `${Number(val) || 0} séries`,
                        "Na semana",
                      ]}
                    />
                    <Area
                      type="monotone"
                      dataKey="series"
                      stroke="#FF6B00"
                      strokeWidth={2.5}
                      fill="url(#dashBalanceAreaGrad)"
                      dot={{
                        r: 4,
                        fill: "#FF6B00",
                        stroke: chartColors.donutStroke,
                        strokeWidth: 2,
                      }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </motion.div>
          </AnimatePresence>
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

      {/* CHART 5 (Full Width): Evolução de Medidas Corporais (cm) */}
      <MeasurementsEvolutionChart
        measurements={state.measurements}
        onActionClick={() => onNavigateTab("evolucao")}
        actionLabel="Registrar medidas"
        className="lg:col-span-2"
      />
    </motion.section>
  );
};
