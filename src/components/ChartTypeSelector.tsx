import React from "react";
import {
  AreaChart as AreaChartIcon,
  BarChart2,
  BarChart3,
  CircleDot,
  Layers,
  PieChart as PieChartIcon,
  Radar as RadarIcon,
  TrendingUp,
} from "lucide-react";

export type ChartVisualType =
  | "line"
  | "area"
  | "bar"
  | "bar_vertical"
  | "composed"
  | "donut"
  | "pie"
  | "radar";

export interface ChartTypeOption<T extends ChartVisualType = ChartVisualType> {
  id: T;
  label: string;
}

interface ChartTypeSelectorProps<T extends ChartVisualType> {
  value: T;
  onChange: (next: T) => void;
  options: ChartTypeOption<T>[];
  ariaLabel?: string;
}

function getIconForType(type: ChartVisualType) {
  switch (type) {
    case "line":
      return TrendingUp;
    case "area":
      return AreaChartIcon;
    case "bar":
      return BarChart3;
    case "bar_vertical":
      return BarChart2;
    case "composed":
      return Layers;
    case "donut":
      return CircleDot;
    case "pie":
      return PieChartIcon;
    case "radar":
      return RadarIcon;
  }
}

export function ChartTypeSelector<T extends ChartVisualType>({
  value,
  onChange,
  options,
  ariaLabel = "Escolher tipo de gráfico",
}: ChartTypeSelectorProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="inline-flex items-center gap-0.5 p-1 rounded-xl bg-[#F1F5F9] dark:bg-[#0B0B0D] border border-[#E2E8F0] dark:border-[#26262B] max-w-full overflow-x-auto"
    >
      {options.map((opt) => {
        const Icon = getIconForType(opt.id);
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={active}
            title={`Visualizar como gráfico de ${opt.label}`}
            onClick={() => onChange(opt.id)}
            className={`min-h-[30px] px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6B00] ${
              active
                ? "bg-[#FF6B00] text-white shadow-2xs"
                : "text-[#475569] dark:text-[#A1A1AA] hover:text-[#0F172A] dark:hover:text-white"
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
