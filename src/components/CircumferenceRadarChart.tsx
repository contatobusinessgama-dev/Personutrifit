import React, { useMemo, useState } from "react";
import { motion } from "motion/react";
import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Minus,
  Radar as RadarIcon,
  Ruler,
} from "lucide-react";
import { BodyMeasurement } from "../types";
import { useTheme } from "./ErrorBoundary";
import { ExecutiveChartTooltip } from "./ExecutiveChartTooltip";
import {
  CARD_HOVER_TRANSITION,
  chartCardVariants,
  NAV_SPRING,
} from "../utils/motion";

type RadarViewMode = "relative" | "cm";

type RegionKey = "arms" | "chest" | "waist" | "hip" | "thighs" | "calves";

interface RegionDefinition {
  key: RegionKey;
  label: string;
  axisLabel: string;
  preferLowerOnCut: boolean;
  extract: (m: BodyMeasurement) => number | undefined;
}

const RADAR_REGIONS: RegionDefinition[] = [
  {
    key: "arms",
    label: "Braços",
    axisLabel: "Braços",
    preferLowerOnCut: false,
    extract: (m) => {
      const right =
        typeof m.armRightCm === "number" && m.armRightCm > 0 ? m.armRightCm : undefined;
      const left =
        typeof m.armLeftCm === "number" && m.armLeftCm > 0 ? m.armLeftCm : undefined;
      if (right !== undefined && left !== undefined) {
        return Number(((right + left) / 2).toFixed(1));
      }
      if (right !== undefined) return Number(right.toFixed(1));
      if (left !== undefined) return Number(left.toFixed(1));
      if (typeof m.armCm === "number" && m.armCm > 0) return Number(m.armCm.toFixed(1));
      return undefined;
    },
  },
  {
    key: "chest",
    label: "Peito",
    axisLabel: "Peito",
    preferLowerOnCut: false,
    extract: (m) =>
      typeof m.chestCm === "number" && m.chestCm > 0
        ? Number(m.chestCm.toFixed(1))
        : undefined,
  },
  {
    key: "waist",
    label: "Cintura",
    axisLabel: "Cintura",
    preferLowerOnCut: true,
    extract: (m) => {
      if (typeof m.waistCm === "number" && m.waistCm > 0) {
        return Number(m.waistCm.toFixed(1));
      }
      if (typeof m.abdomenCm === "number" && m.abdomenCm > 0) {
        return Number(m.abdomenCm.toFixed(1));
      }
      return undefined;
    },
  },
  {
    key: "hip",
    label: "Quadril",
    axisLabel: "Quadril",
    preferLowerOnCut: true,
    extract: (m) =>
      typeof m.hipCm === "number" && m.hipCm > 0
        ? Number(m.hipCm.toFixed(1))
        : undefined,
  },
  {
    key: "thighs",
    label: "Coxas",
    axisLabel: "Coxas",
    preferLowerOnCut: false,
    extract: (m) => {
      const right =
        typeof m.thighRightCm === "number" && m.thighRightCm > 0
          ? m.thighRightCm
          : undefined;
      const left =
        typeof m.thighLeftCm === "number" && m.thighLeftCm > 0
          ? m.thighLeftCm
          : undefined;
      if (right !== undefined && left !== undefined) {
        return Number(((right + left) / 2).toFixed(1));
      }
      if (right !== undefined) return Number(right.toFixed(1));
      if (left !== undefined) return Number(left.toFixed(1));
      if (typeof m.thighCm === "number" && m.thighCm > 0) {
        return Number(m.thighCm.toFixed(1));
      }
      return undefined;
    },
  },
  {
    key: "calves",
    label: "Panturrilhas",
    axisLabel: "Panturrilhas",
    preferLowerOnCut: false,
    extract: (m) =>
      typeof m.calfCm === "number" && m.calfCm > 0
        ? Number(m.calfCm.toFixed(1))
        : undefined,
  },
];

interface RadarDatum {
  key: RegionKey;
  region: string;
  axisLabel: string;
  preferLowerOnCut: boolean;
  baselineCm: number | null;
  latestCm: number | null;
  baselineDate: string | null;
  latestDate: string | null;
  sampleCount: number;
  deltaCm: number | null;
  deltaPct: number | null;
  baselinePlot: number;
  latestPlot: number;
}

interface CircumferenceRadarChartProps {
  measurements: BodyMeasurement[];
  primaryGoal?: string;
  onActionClick?: () => void;
  className?: string;
}

function formatFullDateBr(iso: string): string {
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function isCutGoal(primaryGoal?: string): boolean {
  const norm = (primaryGoal || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  return (
    norm.includes("perder") ||
    norm.includes("emagrec") ||
    norm.includes("secar") ||
    norm.includes("gordura") ||
    norm.includes("definir")
  );
}

export const CircumferenceRadarChart: React.FC<CircumferenceRadarChartProps> = ({
  measurements,
  primaryGoal,
  onActionClick,
  className = "",
}) => {
  const { isDark } = useTheme();
  const [viewMode, setViewMode] = useState<RadarViewMode>("relative");

  const cutGoal = useMemo(() => isCutGoal(primaryGoal), [primaryGoal]);

  const colors = useMemo(
    () => ({
      gridStroke: isDark ? "#2A2A32" : "#CBD5E1",
      axisTick: isDark ? "#D4D4D8" : "#334155",
      radiusTick: isDark ? "#71717A" : "#94A3B8",
      baselineStroke: isDark ? "#94A3B8" : "#64748B",
      baselineFill: isDark ? "#94A3B8" : "#64748B",
      latestStroke: "#FF6B00",
      latestFill: "#FF6B00",
      dotStroke: isDark ? "#151518" : "#FFFFFF",
    }),
    [isDark]
  );

  const analysis = useMemo(() => {
    const sorted = [...measurements].sort((a, b) => a.date.localeCompare(b.date));

    const rawRows = RADAR_REGIONS.map((def) => {
      const entries: { date: string; value: number }[] = [];
      for (const m of sorted) {
        const val = def.extract(m);
        if (typeof val === "number" && Number.isFinite(val) && val > 0) {
          entries.push({ date: m.date, value: val });
        }
      }

      const first = entries[0] ?? null;
      const last = entries.length > 0 ? entries[entries.length - 1] : null;
      const hasComparison = entries.length >= 2 && first !== null && last !== null;
      const deltaCm =
        hasComparison && first && last
          ? Number((last.value - first.value).toFixed(1))
          : null;
      const deltaPct =
        hasComparison && first && last && first.value > 0
          ? Number((((last.value - first.value) / first.value) * 100).toFixed(1))
          : null;

      return {
        key: def.key,
        region: def.label,
        axisLabel: def.axisLabel,
        preferLowerOnCut: def.preferLowerOnCut,
        baselineCm: first?.value ?? null,
        latestCm: last?.value ?? null,
        baselineDate: first?.date ?? null,
        latestDate: last?.date ?? null,
        sampleCount: entries.length,
        deltaCm,
        deltaPct,
      };
    });

    const recordedRows = rawRows.filter((r) => r.baselineCm !== null);
    const comparedRows = rawRows.filter((r) => r.deltaCm !== null);

    // Compute clean symmetric domain for relative mode around 100%
    const relativeVals = rawRows
      .filter((r) => r.baselineCm !== null && r.latestCm !== null && r.baselineCm > 0)
      .map((r) => ((r.latestCm as number) / (r.baselineCm as number)) * 100);

    const maxDev = relativeVals.reduce(
      (max, v) => Math.max(max, Math.abs(v - 100)),
      0
    );
    const relSpan = Math.min(35, Math.max(10, Math.ceil((maxDev + 4) / 5) * 5));
    const relMin = Math.max(50, 100 - relSpan);
    const relMax = 100 + relSpan;

    // Max cm for absolute mode
    const allCm = rawRows.flatMap((r) =>
      [r.baselineCm, r.latestCm].filter(
        (v): v is number => typeof v === "number" && Number.isFinite(v)
      )
    );
    const cmMax =
      allCm.length > 0 ? Math.ceil((Math.max(...allCm) + 8) / 10) * 10 : 120;

    const data: RadarDatum[] = rawRows.map((r) => {
      if (viewMode === "cm") {
        return {
          ...r,
          baselinePlot: r.baselineCm ?? 0,
          latestPlot: r.latestCm ?? 0,
        };
      }

      const relLatest =
        r.baselineCm !== null && r.latestCm !== null && r.baselineCm > 0
          ? Number(((r.latestCm / r.baselineCm) * 100).toFixed(1))
          : r.baselineCm !== null
          ? 100
          : relMin;

      return {
        ...r,
        baselinePlot: r.baselineCm !== null ? 100 : relMin,
        latestPlot: Math.max(relMin, Math.min(relMax, relLatest)),
      };
    });

    const earliestDate = recordedRows
      .map((r) => r.baselineDate)
      .filter((d): d is string => Boolean(d))
      .sort()[0] ?? null;

    const latestDate = recordedRows
      .map((r) => r.latestDate)
      .filter((d): d is string => Boolean(d))
      .sort()
      .slice(-1)[0] ?? null;

    const totalGainsCount = comparedRows.filter((r) => (r.deltaCm ?? 0) > 0).length;
    const totalLossesCount = comparedRows.filter((r) => (r.deltaCm ?? 0) < 0).length;
    const netDeltaCm = Number(
      comparedRows.reduce((acc, r) => acc + (r.deltaCm ?? 0), 0).toFixed(1)
    );

    return {
      data,
      hasAnyData: recordedRows.length > 0,
      hasComparison: comparedRows.length > 0,
      recordedCount: recordedRows.length,
      comparedCount: comparedRows.length,
      earliestDate,
      latestDate,
      relDomain: [relMin, relMax] as [number, number],
      cmDomain: [0, cmMax] as [number, number],
      totalGainsCount,
      totalLossesCount,
      netDeltaCm,
    };
  }, [measurements, viewMode]);

  return (
    <motion.article
      variants={chartCardVariants}
      whileHover={{ y: -2 }}
      transition={CARD_HOVER_TRANSITION}
      aria-label="Gráfico de radar de circunferências corporais"
      className={`group relative overflow-hidden rounded-2xl bg-white dark:bg-[#151518] border border-[#E2E8F0] dark:border-[#26262B] hover:border-[#FF6B00]/40 shadow-sm dark:shadow-none transition-colors duration-200 p-5 flex flex-col justify-between gap-4 ${className}`}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-[#FF6B00]/65 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200"
      />

      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#475569] dark:text-[#A1A1AA]">
            <RadarIcon className="w-3.5 h-3.5 text-[#FF6B00] shrink-0" />
            <span className="font-semibold text-[#FF6B00]">
              Radar de Circunferências
            </span>
            {analysis.earliestDate && analysis.latestDate && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {analysis.hasComparison &&
                  analysis.earliestDate !== analysis.latestDate
                    ? `${formatFullDateBr(analysis.earliestDate)} → ${formatFullDateBr(
                        analysis.latestDate
                      )}`
                    : `Base: ${formatFullDateBr(analysis.earliestDate)}`}
                </span>
              </>
            )}
            {analysis.hasComparison && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  Saldo: {analysis.netDeltaCm > 0 ? "+" : ""}
                  {analysis.netDeltaCm.toFixed(1)} cm
                </span>
              </>
            )}
          </div>
          <h3 className="mt-1 text-base sm:text-lg font-bold text-[#0F172A] dark:text-white tracking-tight">
            Ganhos e Perdas por Região Corporal
          </h3>
          <p className="text-xs text-[#475569] dark:text-[#A1A1AA]">
            Comparativo entre o valor base inicial e a última medição em braços, peito, cintura, quadril, coxas e panturrilhas.
          </p>
        </div>

        {/* Interactive Scale Mode Switcher */}
        {analysis.hasAnyData && (
          <div
            role="tablist"
            aria-label="Alternar escala do gráfico de radar"
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F1F5F9] dark:bg-[#0B0B0D] border border-[#E2E8F0] dark:border-[#26262B] self-start shrink-0"
          >
            {(
              [
                { id: "relative", label: "Variação (%)" },
                { id: "cm", label: "Real (cm)" },
              ] as { id: RadarViewMode; label: string }[]
            ).map((opt) => {
              const active = viewMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setViewMode(opt.id)}
                  className={`relative min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? "text-white"
                      : "text-[#475569] dark:text-[#A1A1AA] hover:text-[#0F172A] dark:hover:text-white"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="bianco-radar-scale-pill"
                      transition={NAV_SPRING}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-lg bg-[#FF6B00]"
                    />
                  )}
                  <span className="relative z-10">{opt.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Empty State vs Populated Radar + Breakdown */}
      {!analysis.hasAnyData ? (
        <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#0B0B0D] border border-dashed border-[#CBD5E1] dark:border-[#26262B] px-5 py-10 text-center space-y-2.5">
          <div className="w-10 h-10 mx-auto rounded-xl bg-[#FF6B00]/12 border border-[#FF6B00]/30 text-[#FF6B00] flex items-center justify-center">
            <Ruler className="w-5 h-5" />
          </div>
          <p className="text-sm font-bold text-[#0F172A] dark:text-white">
            Registre suas circunferências para ativar o radar
          </p>
          <p className="text-xs text-[#475569] dark:text-[#A1A1AA] max-w-md mx-auto leading-relaxed">
            Informe as medidas de braços, peito, cintura, quadril, coxas e panturrilhas na aba{" "}
            <strong className="text-[#0F172A] dark:text-white">Evolução</strong> para visualizar seus ganhos e perdas frente ao valor base inicial.
          </p>
          {onActionClick && (
            <button
              type="button"
              onClick={onActionClick}
              className="mt-1 min-h-[38px] px-4 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#F97316] text-xs font-bold text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <span>Registrar medidas iniciais</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
          {/* Left: Recharts Radar Chart */}
          <div className="lg:col-span-6 flex flex-col">
            <div className="flex flex-wrap items-center gap-4 text-[11px] font-semibold text-[#475569] dark:text-[#A1A1AA]">
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="w-4 h-0.5 border-t-2 border-dashed border-[#64748B] dark:border-[#94A3B8]"
                />
                <span>
                  Base inicial{viewMode === "relative" ? " (100%)" : " (cm)"}
                </span>
              </span>
              {analysis.hasComparison && (
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="w-2.5 h-2.5 rounded-xs bg-[#FF6B00]"
                  />
                  <span>Última medição</span>
                </span>
              )}
            </div>

            <div className="mt-1 h-[290px] sm:h-[310px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart
                  data={analysis.data}
                  cx="50%"
                  cy="50%"
                  outerRadius="74%"
                >
                  <PolarGrid
                    stroke={colors.gridStroke}
                    strokeDasharray="3 3"
                    strokeOpacity={0.85}
                  />
                  <PolarAngleAxis
                    dataKey="axisLabel"
                    tick={{
                      fill: colors.axisTick,
                      fontSize: 12,
                      fontWeight: 600,
                    }}
                  />
                  <PolarRadiusAxis
                    angle={90}
                    domain={
                      viewMode === "relative"
                        ? analysis.relDomain
                        : analysis.cmDomain
                    }
                    tickCount={4}
                    tick={{
                      fill: colors.radiusTick,
                      fontSize: 10,
                      fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                    }}
                    tickFormatter={(v: number) =>
                      viewMode === "relative" ? `${Math.round(v)}%` : `${Math.round(v)}`
                    }
                    axisLine={false}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      const row = payload?.[0]?.payload as RadarDatum | undefined;
                      if (!active || !row) return null;

                      if (row.baselineCm === null) {
                        return (
                          <ExecutiveChartTooltip
                            active={active}
                            title={row.region}
                            rows={[
                              {
                                label: "Status",
                                value: "Sem registro",
                                color: colors.baselineStroke,
                              },
                            ]}
                          />
                        );
                      }

                      const delta = row.deltaCm;
                      const deltaPct = row.deltaPct;
                      const isPositiveChange =
                        delta !== null && delta !== 0
                          ? cutGoal && row.preferLowerOnCut
                            ? delta < 0
                            : delta > 0
                          : false;

                      const badge =
                        delta !== null
                          ? {
                              text: `${delta > 0 ? "+" : ""}${delta.toFixed(1)} cm${
                                deltaPct !== null
                                  ? ` (${deltaPct > 0 ? "+" : ""}${deltaPct.toFixed(1)}%)`
                                  : ""
                              }`,
                              tone:
                                delta === 0
                                  ? ("neutral" as const)
                                  : isPositiveChange
                                  ? ("positive" as const)
                                  : ("negative" as const),
                            }
                          : { text: "Base inicial", tone: "neutral" as const };

                      return (
                        <ExecutiveChartTooltip
                          active={active}
                          title={row.region}
                          subtitle={
                            row.baselineDate && row.latestDate && row.deltaCm !== null
                              ? `${formatFullDateBr(row.baselineDate)} → ${formatFullDateBr(
                                  row.latestDate
                                )}`
                              : row.baselineDate
                              ? `Registrado em ${formatFullDateBr(row.baselineDate)}`
                              : undefined
                          }
                          badge={badge}
                          rows={[
                            {
                              label: "Base inicial",
                              value: `${row.baselineCm.toFixed(1)} cm`,
                              color: colors.baselineStroke,
                            },
                            ...(row.latestCm !== null && row.deltaCm !== null
                              ? [
                                  {
                                    label: "Última medição",
                                    value: `${row.latestCm.toFixed(1)} cm`,
                                    color: colors.latestStroke,
                                  },
                                ]
                              : []),
                          ]}
                          footer={
                            delta === null
                              ? "Registre uma nova medição para calcular ganho ou perda."
                              : delta === 0
                              ? "Medida estável em relação à base inicial."
                              : delta > 0
                              ? `Ganho de +${delta.toFixed(1)} cm frente à base.`
                              : `Redução de ${delta.toFixed(1)} cm frente à base.`
                          }
                        />
                      );
                    }}
                  />
                  <Radar
                    name="Base inicial"
                    dataKey="baselinePlot"
                    stroke={colors.baselineStroke}
                    strokeWidth={1.75}
                    strokeDasharray="5 4"
                    fill={colors.baselineFill}
                    fillOpacity={isDark ? 0.14 : 0.12}
                    dot={{
                      r: 3,
                      fill: colors.baselineStroke,
                      stroke: colors.dotStroke,
                      strokeWidth: 1.5,
                    }}
                  />
                  {analysis.hasComparison && (
                    <Radar
                      name="Última medição"
                      dataKey="latestPlot"
                      stroke={colors.latestStroke}
                      strokeWidth={2.5}
                      fill={colors.latestFill}
                      fillOpacity={isDark ? 0.28 : 0.22}
                      dot={{
                        r: 4,
                        fill: colors.latestStroke,
                        stroke: colors.dotStroke,
                        strokeWidth: 2,
                      }}
                      activeDot={{
                        r: 6,
                        fill: colors.latestStroke,
                        stroke: "#FFFFFF",
                        strokeWidth: 2,
                      }}
                    />
                  )}
                </RadarChart>
              </ResponsiveContainer>
            </div>

            {viewMode === "relative" && (
              <p className="text-[11px] text-[#64748B] dark:text-[#71717A] text-center">
                Linha tracejada = 100% (base inicial). Para fora = ganho de cm · Para dentro = redução de cm.
              </p>
            )}
          </div>

          {/* Right: Clean Hairline-Divided Regional Breakdown Table */}
          <div className="lg:col-span-6">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E8F0] dark:border-[#26262B] text-[11px] font-semibold text-[#64748B] dark:text-[#A1A1AA]">
                    <th className="py-2 pr-3 font-semibold">Região</th>
                    <th className="py-2 px-2 text-right font-semibold">Base</th>
                    <th className="py-2 px-2 text-right font-semibold">Última</th>
                    <th className="py-2 pl-2 text-right font-semibold">Variação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]/80 dark:divide-[#26262B]/80 text-xs">
                  {analysis.data.map((row) => {
                    const delta = row.deltaCm;
                    const deltaPct = row.deltaPct;
                    const hasVal = row.baselineCm !== null;
                    const isFavorable =
                      delta !== null && delta !== 0
                        ? cutGoal && row.preferLowerOnCut
                          ? delta < 0
                          : delta > 0
                        : false;

                    const deltaColorClass =
                      delta === null || delta === 0
                        ? "text-[#64748B] dark:text-[#A1A1AA]"
                        : isFavorable
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-[#FF6B00]";

                    return (
                      <tr
                        key={row.key}
                        className="hover:bg-[#F8FAFC] dark:hover:bg-[#1C1C21]/60 transition-colors"
                      >
                        <td className="py-2.5 pr-3 font-semibold text-[#0F172A] dark:text-white whitespace-nowrap">
                          {row.region}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#64748B] dark:text-[#A1A1AA] whitespace-nowrap">
                          {hasVal ? `${(row.baselineCm as number).toFixed(1)} cm` : "—"}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono font-bold tabular-nums text-[#0F172A] dark:text-white whitespace-nowrap">
                          {row.latestCm !== null
                            ? `${row.latestCm.toFixed(1)} cm`
                            : "—"}
                        </td>
                        <td className="py-2.5 pl-2 text-right font-mono tabular-nums whitespace-nowrap">
                          {delta === null ? (
                            <span className="text-[11px] font-sans text-[#64748B] dark:text-[#71717A]">
                              {hasVal ? "Base" : "Pendente"}
                            </span>
                          ) : delta === 0 ? (
                            <span className="inline-flex items-center justify-end gap-1 text-[#64748B] dark:text-[#A1A1AA] font-semibold">
                              <Minus className="w-3 h-3" />
                              <span>0,0 cm · Estável</span>
                            </span>
                          ) : (
                            <span
                              className={`inline-flex items-center justify-end gap-0.5 font-bold ${deltaColorClass}`}
                            >
                              {delta > 0 ? (
                                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                              ) : (
                                <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <span>
                                {delta > 0 ? "+" : ""}
                                {delta.toFixed(1)} cm
                              </span>
                              {deltaPct !== null && (
                                <span className="text-[10px] font-medium opacity-80 ml-0.5 hidden sm:inline">
                                  ({deltaPct > 0 ? "+" : ""}
                                  {deltaPct.toFixed(1)}%)
                                </span>
                              )}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {!analysis.hasComparison && (
              <p className="mt-3 text-[11px] text-[#475569] dark:text-[#A1A1AA] leading-relaxed">
                Você já tem os valores base registrados. Ao adicionar sua próxima avaliação na aba{" "}
                <strong className="text-[#0F172A] dark:text-white">Evolução</strong>, o polígono laranja aparecerá sobreposto destacando ganhos e perdas em cada região.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Footer Action Row */}
      <div className="pt-3 border-t border-[#E2E8F0] dark:border-[#26262B] flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-[#475569] dark:text-[#A1A1AA]">
          {!analysis.hasAnyData
            ? "Aguardando primeiro registro de circunferências."
            : analysis.hasComparison
            ? `${analysis.totalGainsCount} ${
                analysis.totalGainsCount === 1 ? "região em ganho" : "regiões em ganho"
              } · ${analysis.totalLossesCount} ${
                analysis.totalLossesCount === 1
                  ? "região em redução"
                  : "regiões em redução"
              }`
            : `${analysis.recordedCount}/6 regiões registradas como base inicial.`}
        </span>
        {onActionClick && (
          <button
            type="button"
            onClick={onActionClick}
            className="text-[#FF6B00] hover:text-[#EA580C] dark:hover:text-orange-300 font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>
              {analysis.hasComparison ? "Nova avaliação" : "Registrar medidas"}
            </span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </motion.article>
  );
};
