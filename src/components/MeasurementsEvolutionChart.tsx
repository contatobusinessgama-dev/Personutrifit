import React, { useEffect, useId, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ArrowRight, Ruler } from "lucide-react";
import { BodyMeasurement } from "../types";
import { useTheme } from "./ErrorBoundary";
import { ChartTypeSelector } from "./ChartTypeSelector";

type MeasurementSeriesKey =
  | "abdomen"
  | "waist"
  | "chest"
  | "hip"
  | "thigh"
  | "arm"
  | "calf"
  | "neck";

type MeasurementChartType = "line" | "area" | "bar" | "radar";
type MeasurementPeriod = "30d" | "90d" | "all";

interface SeriesDefinition {
  key: MeasurementSeriesKey;
  label: string;
  shortLabel: string;
  color: string;
  preferLower?: boolean;
  extract: (m: BodyMeasurement) => number | undefined;
}

const SERIES_DEFS: SeriesDefinition[] = [
  {
    key: "abdomen",
    label: "Abdômen",
    shortLabel: "Abdômen",
    color: "#FF6B00",
    preferLower: true,
    extract: (m) => m.abdomenCm,
  },
  {
    key: "waist",
    label: "Cintura",
    shortLabel: "Cintura",
    color: "#F97316",
    preferLower: true,
    extract: (m) => m.waistCm,
  },
  {
    key: "chest",
    label: "Peito",
    shortLabel: "Peito",
    color: "#0EA5E9",
    extract: (m) => m.chestCm,
  },
  {
    key: "hip",
    label: "Quadril",
    shortLabel: "Quadril",
    color: "#10B981",
    extract: (m) => m.hipCm,
  },
  {
    key: "thigh",
    label: "Coxa",
    shortLabel: "Coxa",
    color: "#14B8A6",
    extract: (m) => m.thighRightCm ?? m.thighCm ?? m.thighLeftCm,
  },
  {
    key: "arm",
    label: "Braço",
    shortLabel: "Braço",
    color: "#EAB308",
    extract: (m) => m.armRightCm ?? m.armCm ?? m.armLeftCm,
  },
  {
    key: "calf",
    label: "Panturrilha",
    shortLabel: "Panturrilha",
    color: "#8B5CF6",
    extract: (m) => m.calfCm,
  },
  {
    key: "neck",
    label: "Pescoço",
    shortLabel: "Pescoço",
    color: "#6366F1",
    extract: (m) => m.neckCm,
  },
];

const CHART_TYPE_OPTIONS: { id: MeasurementChartType; label: string }[] = [
  { id: "line", label: "Linha" },
  { id: "area", label: "Área" },
  { id: "bar", label: "Barras" },
  { id: "radar", label: "Radar" },
];

interface MeasurementsEvolutionChartProps {
  measurements: BodyMeasurement[];
  onActionClick?: () => void;
  actionLabel?: string;
  className?: string;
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

function getIsoCutoff(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export const MeasurementsEvolutionChart: React.FC<
  MeasurementsEvolutionChartProps
> = ({ measurements, onActionClick, actionLabel, className = "" }) => {
  const { isDark } = useTheme();
  const uid = useId().replace(/:/g, "");
  const [chartType, setChartType] = useState<MeasurementChartType>("line");
  const [period, setPeriod] = useState<MeasurementPeriod>("all");
  const [selectedKeys, setSelectedKeys] = useState<MeasurementSeriesKey[]>([
    "abdomen",
    "waist",
    "chest",
    "thigh",
  ]);
  const [userCustomizedKeys, setUserCustomizedKeys] = useState(false);

  const chartColors = useMemo(
    () => ({
      gridStroke: isDark ? "#26262B" : "#E2E8F0",
      axisStroke: isDark ? "#71717A" : "#94A3B8",
      tickFill: isDark ? "#A1A1AA" : "#475569",
      strongTickFill: isDark ? "#D4D4D8" : "#334155",
      dotStroke: isDark ? "#0B0B0D" : "#FFFFFF",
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

  // Only rows that contain at least one circumference measurement
  const rowsWithCircumferences = useMemo(() => {
    const sorted = [...measurements].sort((a, b) => a.date.localeCompare(b.date));
    return sorted.filter((m) =>
      SERIES_DEFS.some((s) => {
        const v = s.extract(m);
        return typeof v === "number" && Number.isFinite(v) && v > 0;
      })
    );
  }, [measurements]);

  // Which body parts actually have at least 1 measurement
  const availableKeys = useMemo<MeasurementSeriesKey[]>(() => {
    return SERIES_DEFS.filter((s) =>
      rowsWithCircumferences.some((m) => {
        const v = s.extract(m);
        return typeof v === "number" && Number.isFinite(v) && v > 0;
      })
    ).map((s) => s.key);
  }, [rowsWithCircumferences]);

  // Auto-select available series until user clicks custom toggles
  useEffect(() => {
    if (userCustomizedKeys || availableKeys.length === 0) return;
    setSelectedKeys(availableKeys.slice(0, 5));
  }, [availableKeys, userCustomizedKeys]);

  const activeSeries = useMemo(() => {
    const chosen = SERIES_DEFS.filter(
      (s) => selectedKeys.includes(s.key) && availableKeys.includes(s.key)
    );
    if (chosen.length > 0) return chosen;
    return SERIES_DEFS.filter((s) => availableKeys.includes(s.key)).slice(0, 4);
  }, [selectedKeys, availableKeys]);

  const filteredRows = useMemo(() => {
    if (period === "all") return rowsWithCircumferences;
    const cutoff = getIsoCutoff(period === "30d" ? 30 : 90);
    const within = rowsWithCircumferences.filter((m) => m.date >= cutoff);
    return within.length > 0 ? within : rowsWithCircumferences;
  }, [rowsWithCircumferences, period]);

  const timeSeriesData = useMemo(() => {
    return filteredRows.map((m) => {
      const point: Record<string, string | number | undefined> = {
        dateLabel: formatDayMonth(m.date),
        fullDate: formatFullDateBr(m.date),
      };
      for (const s of SERIES_DEFS) {
        const val = s.extract(m);
        if (typeof val === "number" && Number.isFinite(val) && val > 0) {
          point[s.key] = Number(val.toFixed(1));
        }
      }
      return point;
    });
  }, [filteredRows]);

  // Summary deltas (first vs latest in filtered period) for every available series
  const seriesStats = useMemo(() => {
    return activeSeries.map((s) => {
      const vals = filteredRows
        .map((m) => ({ date: m.date, value: s.extract(m) }))
        .filter(
          (item): item is { date: string; value: number } =>
            typeof item.value === "number" &&
            Number.isFinite(item.value) &&
            item.value > 0
        );
      const first = vals[0]?.value ?? null;
      const latest = vals[vals.length - 1]?.value ?? null;
      const delta =
        first !== null && latest !== null && vals.length >= 2
          ? Number((latest - first).toFixed(1))
          : null;
      return {
        ...s,
        first,
        latest,
        delta,
        count: vals.length,
      };
    });
  }, [activeSeries, filteredRows]);

  // Radar comparison data (Inicial vs Atual across all available body parts)
  const radarData = useMemo(() => {
    const defs = SERIES_DEFS.filter((s) => availableKeys.includes(s.key));
    return defs.map((s) => {
      const vals = filteredRows
        .map((m) => s.extract(m))
        .filter(
          (v): v is number => typeof v === "number" && Number.isFinite(v) && v > 0
        );
      const inicial = vals[0] ?? 0;
      const atual = vals[vals.length - 1] ?? 0;
      return {
        region: s.shortLabel,
        inicial: Number(inicial.toFixed(1)),
        atual: Number(atual.toFixed(1)),
      };
    });
  }, [availableKeys, filteredRows]);

  const yDomain = useMemo<[number, number]>(() => {
    const nums: number[] = [];
    for (const row of timeSeriesData) {
      for (const s of activeSeries) {
        const v = row[s.key];
        if (typeof v === "number" && Number.isFinite(v)) nums.push(v);
      }
    }
    if (nums.length === 0) return [20, 120];
    const min = Math.max(0, Math.floor(Math.min(...nums) - 4));
    const max = Math.ceil(Math.max(...nums) + 4);
    return [min, max];
  }, [timeSeriesData, activeSeries]);

  const handleToggleKey = (key: MeasurementSeriesKey) => {
    setUserCustomizedKeys(true);
    setSelectedKeys((prev) => {
      if (prev.includes(key)) {
        if (prev.length <= 1) return prev; // Keep at least 1 visible
        return prev.filter((k) => k !== key);
      }
      return [...prev, key];
    });
  };

  const hasData = rowsWithCircumferences.length > 0 && availableKeys.length > 0;

  return (
    <section
      aria-label="Gráfico de evolução de medidas corporais"
      className={`rounded-2xl bg-white dark:bg-[#151518] border border-[#E2E8F0] dark:border-[#26262B] shadow-sm dark:shadow-none p-5 flex flex-col justify-between gap-4 ${className}`}
    >
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#475569] dark:text-[#A1A1AA]">
            <Ruler className="w-3.5 h-3.5 text-[#FF6B00] shrink-0" />
            <span className="font-semibold text-[#FF6B00]">
              Circunferências Corporais (cm)
            </span>
            {hasData && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {rowsWithCircumferences.length}{" "}
                  {rowsWithCircumferences.length === 1
                    ? "avaliação"
                    : "avaliações"}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {availableKeys.length}{" "}
                  {availableKeys.length === 1 ? "medida" : "medidas"}
                </span>
              </>
            )}
          </div>
          <h2 className="mt-1 text-base sm:text-lg font-bold text-[#0F172A] dark:text-white">
            Evolução de Medidas Corporais
          </h2>
          <p className="text-xs text-[#475569] dark:text-[#A1A1AA]">
            Acompanhe abdômen, cintura, peito, quadril, braço, coxa e panturrilha registrados manualmente ou pela análise de fotos IA.
          </p>
        </div>

        {/* Right Controls: Period + Chart Type */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {hasData && (
            <div
              role="tablist"
              aria-label="Filtrar período das medidas corporais"
              className="inline-flex items-center gap-0.5 p-1 rounded-xl bg-[#F1F5F9] dark:bg-[#0B0B0D] border border-[#E2E8F0] dark:border-[#26262B]"
            >
              {(
                [
                  { id: "30d", label: "30d" },
                  { id: "90d", label: "90d" },
                  { id: "all", label: "Tudo" },
                ] as { id: MeasurementPeriod; label: string }[]
              ).map((p) => {
                const active = period === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setPeriod(p.id)}
                    className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? "bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A]"
                        : "text-[#475569] dark:text-[#A1A1AA] hover:text-[#0F172A] dark:hover:text-white"
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          )}

          <ChartTypeSelector
            value={chartType}
            onChange={setChartType}
            options={CHART_TYPE_OPTIONS}
            ariaLabel="Escolher tipo de gráfico de evolução de medidas"
          />
        </div>
      </div>

      {/* Body Part Series Toggle Buttons (when data exists & not radar) */}
      {hasData && chartType !== "radar" && (
        <div className="flex flex-wrap items-center gap-1.5">
          {SERIES_DEFS.filter((s) => availableKeys.includes(s.key)).map((s) => {
            const active = activeSeries.some((a) => a.key === s.key);
            return (
              <button
                key={s.key}
                type="button"
                aria-pressed={active}
                onClick={() => handleToggleKey(s.key)}
                className={`min-h-[30px] px-2.5 py-1 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? "bg-[#F8FAFC] dark:bg-[#1C1C21] border-[#CBD5E1] dark:border-[#3F3F46] text-[#0F172A] dark:text-white"
                    : "bg-transparent border-[#E2E8F0] dark:border-[#26262B] text-[#64748B] dark:text-[#71717A] hover:text-[#0F172A] dark:hover:text-[#D4D4D8]"
                }`}
              >
                <span
                  aria-hidden="true"
                  className="w-2.5 h-2.5 rounded-xs shrink-0 transition-opacity"
                  style={{
                    backgroundColor: s.color,
                    opacity: active ? 1 : 0.3,
                  }}
                />
                <span>{s.label}</span>
              </button>
            );
          })}

          {availableKeys.length > 1 && (
            <button
              type="button"
              onClick={() => {
                setUserCustomizedKeys(true);
                setSelectedKeys(
                  activeSeries.length === availableKeys.length
                    ? availableKeys.slice(0, 3)
                    : availableKeys
                );
              }}
              className="min-h-[30px] px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[#FF6B00] hover:underline cursor-pointer whitespace-nowrap"
            >
              {activeSeries.length === availableKeys.length
                ? "Mostrar principais"
                : "Mostrar todas"}
            </button>
          )}
        </div>
      )}

      {/* Main Chart Viewport or Honest Empty State */}
      {!hasData ? (
        <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#0B0B0D] border border-dashed border-[#CBD5E1] dark:border-[#26262B] px-5 py-10 text-center space-y-2.5">
          <div className="w-10 h-10 mx-auto rounded-xl bg-[#FF6B00]/12 border border-[#FF6B00]/30 text-[#FF6B00] flex items-center justify-center">
            <Ruler className="w-5 h-5" />
          </div>
          <p className="text-sm font-bold text-[#0F172A] dark:text-white">
            Nenhuma circunferência registrada ainda
          </p>
          <p className="text-xs text-[#475569] dark:text-[#A1A1AA] max-w-md mx-auto leading-relaxed">
            Preencha suas medidas (peito, cintura, abdômen, braço, coxa, panturrilha) no formulário de registro ou clique em{" "}
            <strong className="text-[#0F172A] dark:text-white">
              Salvar medidas na Evolução
            </strong>{" "}
            após analisar suas fotos semanais com a IA.
          </p>
          {onActionClick && (
            <button
              type="button"
              onClick={onActionClick}
              className="mt-1 min-h-[38px] px-4 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#F97316] text-xs font-bold text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <span>{actionLabel || "Registrar medidas agora"}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ) : (
        <div className="w-full h-[270px]">
          {chartType === "line" && (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={timeSeriesData}
                margin={{ top: 10, right: 16, left: 0, bottom: 4 }}
              >
                <CartesianGrid
                  stroke={chartColors.gridStroke}
                  strokeDasharray="3 3"
                  vertical={false}
                />
                <XAxis
                  dataKey="dateLabel"
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                  tickLine={false}
                  axisLine={{ stroke: chartColors.gridStroke }}
                />
                <YAxis
                  width={48}
                  domain={yDomain}
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  unit="cm"
                />
                <Tooltip
                  contentStyle={chartColors.tooltipStyle}
                  labelStyle={chartColors.tooltipLabelStyle}
                  labelFormatter={(_, payload) =>
                    String(payload?.[0]?.payload?.fullDate || "")
                  }
                  formatter={(value: unknown, name: unknown) => {
                    const num = Number(value);
                    return [
                      Number.isFinite(num) ? `${num.toFixed(1)} cm` : "—",
                      String(name),
                    ];
                  }}
                />
                <Legend
                  verticalAlign="top"
                  height={28}
                  iconType="circle"
                  formatter={(val) => (
                    <span className="text-[11px] font-semibold text-[#334155] dark:text-[#D4D4D8]">
                      {val}
                    </span>
                  )}
                />
                {activeSeries.map((s) => (
                  <Line
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    name={s.label}
                    stroke={s.color}
                    strokeWidth={2.5}
                    connectNulls
                    dot={{
                      r: 4,
                      fill: s.color,
                      stroke: chartColors.dotStroke,
                      strokeWidth: 2,
                    }}
                    activeDot={{
                      r: 6,
                      fill: s.color,
                      stroke: "#FFFFFF",
                      strokeWidth: 2,
                    }}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          )}

          {chartType === "area" && (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={timeSeriesData}
                margin={{ top: 10, right: 16, left: 0, bottom: 4 }}
              >
                <defs>
                  {activeSeries.map((s) => (
                    <linearGradient
                      key={s.key}
                      id={`meas_grad_${uid}_${s.key}`}
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop offset="5%" stopColor={s.color} stopOpacity={0.32} />
                      <stop offset="95%" stopColor={s.color} stopOpacity={0.02} />
                    </linearGradient>
                  ))}
                </defs>
                <CartesianGrid
                  stroke={chartColors.gridStroke}
                  strokeDasharray="3 3"
                  vertical={false}
                />
                <XAxis
                  dataKey="dateLabel"
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                  tickLine={false}
                  axisLine={{ stroke: chartColors.gridStroke }}
                />
                <YAxis
                  width={48}
                  domain={yDomain}
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  unit="cm"
                />
                <Tooltip
                  contentStyle={chartColors.tooltipStyle}
                  labelStyle={chartColors.tooltipLabelStyle}
                  labelFormatter={(_, payload) =>
                    String(payload?.[0]?.payload?.fullDate || "")
                  }
                  formatter={(value: unknown, name: unknown) => {
                    const num = Number(value);
                    return [
                      Number.isFinite(num) ? `${num.toFixed(1)} cm` : "—",
                      String(name),
                    ];
                  }}
                />
                <Legend
                  verticalAlign="top"
                  height={28}
                  iconType="circle"
                  formatter={(val) => (
                    <span className="text-[11px] font-semibold text-[#334155] dark:text-[#D4D4D8]">
                      {val}
                    </span>
                  )}
                />
                {activeSeries.map((s) => (
                  <Area
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    name={s.label}
                    stroke={s.color}
                    strokeWidth={2.25}
                    fill={`url(#meas_grad_${uid}_${s.key})`}
                    connectNulls
                    dot={{
                      r: 3.5,
                      fill: s.color,
                      stroke: chartColors.dotStroke,
                      strokeWidth: 1.5,
                    }}
                  />
                ))}
              </AreaChart>
            </ResponsiveContainer>
          )}

          {chartType === "bar" && (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={timeSeriesData}
                margin={{ top: 10, right: 16, left: 0, bottom: 4 }}
              >
                <CartesianGrid
                  stroke={chartColors.gridStroke}
                  strokeDasharray="3 3"
                  vertical={false}
                />
                <XAxis
                  dataKey="dateLabel"
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                  tickLine={false}
                  axisLine={{ stroke: chartColors.gridStroke }}
                />
                <YAxis
                  width={48}
                  domain={[0, yDomain[1]]}
                  stroke={chartColors.axisStroke}
                  tick={{ fill: chartColors.tickFill, fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  unit="cm"
                />
                <Tooltip
                  cursor={{ fill: "rgba(255, 107, 0, 0.08)" }}
                  contentStyle={chartColors.tooltipStyle}
                  labelStyle={chartColors.tooltipLabelStyle}
                  labelFormatter={(_, payload) =>
                    String(payload?.[0]?.payload?.fullDate || "")
                  }
                  formatter={(value: unknown, name: unknown) => {
                    const num = Number(value);
                    return [
                      Number.isFinite(num) ? `${num.toFixed(1)} cm` : "—",
                      String(name),
                    ];
                  }}
                />
                <Legend
                  verticalAlign="top"
                  height={28}
                  iconType="circle"
                  formatter={(val) => (
                    <span className="text-[11px] font-semibold text-[#334155] dark:text-[#D4D4D8]">
                      {val}
                    </span>
                  )}
                />
                {activeSeries.map((s) => (
                  <Bar
                    key={s.key}
                    dataKey={s.key}
                    name={s.label}
                    fill={s.color}
                    radius={[5, 5, 0, 0]}
                    maxBarSize={26}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          )}

          {chartType === "radar" && (
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart cx="50%" cy="52%" outerRadius="68%" data={radarData}>
                <PolarGrid stroke={chartColors.gridStroke} />
                <PolarAngleAxis
                  dataKey="region"
                  tick={{
                    fill: chartColors.strongTickFill,
                    fontSize: 11,
                    fontWeight: 600,
                  }}
                />
                <PolarRadiusAxis
                  angle={30}
                  tick={{ fill: chartColors.tickFill, fontSize: 10 }}
                  axisLine={false}
                />
                <Tooltip
                  contentStyle={chartColors.tooltipStyle}
                  formatter={(value: unknown, name: unknown) => {
                    const num = Number(value);
                    return [
                      Number.isFinite(num) ? `${num.toFixed(1)} cm` : "—",
                      String(name),
                    ];
                  }}
                />
                <Legend
                  verticalAlign="top"
                  height={26}
                  iconType="circle"
                  formatter={(val) => (
                    <span className="text-[11px] font-semibold text-[#334155] dark:text-[#D4D4D8]">
                      {val}
                    </span>
                  )}
                />
                {filteredRows.length >= 2 && (
                  <Radar
                    name="Medida inicial (cm)"
                    dataKey="inicial"
                    stroke="#64748B"
                    strokeWidth={1.75}
                    strokeDasharray="4 3"
                    fill="#64748B"
                    fillOpacity={0.14}
                  />
                )}
                <Radar
                  name="Medida atual (cm)"
                  dataKey="atual"
                  stroke="#FF6B00"
                  strokeWidth={2.25}
                  fill="#FF6B00"
                  fillOpacity={0.3}
                />
              </RadarChart>
            </ResponsiveContainer>
          )}
        </div>
      )}

      {/* Summary Metrics Strip */}
      {hasData && (
        <div className="pt-3 border-t border-[#E2E8F0] dark:border-[#26262B] space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            {seriesStats.slice(0, 4).map((item) => {
              const isGood =
                item.delta !== null
                  ? item.preferLower
                    ? item.delta < 0
                    : item.delta > 0
                  : false;
              return (
                <div
                  key={item.key}
                  className="rounded-xl bg-[#F8FAFC] dark:bg-[#0B0B0D] px-3 py-2 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <span className="text-[11px] text-[#475569] dark:text-[#A1A1AA] flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="w-2 h-2 rounded-xs shrink-0"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    <span className="font-mono font-bold text-[#0F172A] dark:text-white tabular-nums">
                      {item.latest !== null ? `${item.latest.toFixed(1)} cm` : "—"}
                    </span>
                  </div>
                  {item.delta !== null && (
                    <span
                      className={`font-mono text-[11px] font-bold tabular-nums shrink-0 ${
                        item.delta === 0
                          ? "text-[#64748B] dark:text-[#A1A1AA]"
                          : isGood
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-[#FF6B00]"
                      }`}
                    >
                      {item.delta > 0
                        ? `+${item.delta.toFixed(1)}`
                        : item.delta.toFixed(1)}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {onActionClick && (
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-[#475569] dark:text-[#A1A1AA]">
                {filteredRows.length === 1
                  ? "1 registro com circunferências. Adicione mais medições para acompanhar a curva completa."
                  : `Comparando evolução entre ${formatFullDateBr(
                      filteredRows[0].date
                    )} e ${formatFullDateBr(
                      filteredRows[filteredRows.length - 1].date
                    )}`}
              </span>
              <button
                type="button"
                onClick={onActionClick}
                className="text-[#FF6B00] hover:text-[#EA580C] dark:hover:text-orange-300 font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>{actionLabel || "Atualizar medidas"}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
