import React from "react";

export interface ExecutiveTooltipRow {
  label: string;
  value: string;
  color: string;
  subvalue?: string;
}

interface ExecutiveChartTooltipProps {
  active?: boolean;
  title?: string;
  subtitle?: string;
  badge?: {
    text: string;
    tone: "positive" | "negative" | "neutral";
  };
  rows: ExecutiveTooltipRow[];
  footer?: string;
}

export const ExecutiveChartTooltip: React.FC<ExecutiveChartTooltipProps> = ({
  active,
  title,
  subtitle,
  badge,
  rows,
  footer,
}) => {
  if (!active || rows.length === 0) return null;

  return (
    <div className="min-w-[180px] max-w-[260px] rounded-xl bg-white/95 dark:bg-[#0D0D10]/95 backdrop-blur-md border border-[#E2E8F0] dark:border-[#2A2A32] shadow-lg shadow-slate-900/10 dark:shadow-black/50 px-3.5 py-2.5 text-xs">
      {(title || badge) && (
        <div className="flex items-center justify-between gap-3 pb-2 mb-2 border-b border-[#E2E8F0] dark:border-[#26262B]">
          <div className="min-w-0">
            {title && (
              <p className="font-semibold text-[#0F172A] dark:text-white truncate">
                {title}
              </p>
            )}
            {subtitle && (
              <p className="text-[10px] text-[#64748B] dark:text-[#A1A1AA] truncate">
                {subtitle}
              </p>
            )}
          </div>
          {badge && (
            <span
              className={`font-mono text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded-md shrink-0 ${
                badge.tone === "positive"
                  ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400"
                  : badge.tone === "negative"
                  ? "bg-[#FF6B00]/12 text-[#EA580C] dark:text-[#FF8C3B]"
                  : "bg-[#F1F5F9] dark:bg-[#1C1C21] text-[#475569] dark:text-[#A1A1AA]"
              }`}
            >
              {badge.text}
            </span>
          )}
        </div>
      )}

      <div className="space-y-1.5">
        {rows.map((row) => (
          <div
            key={row.label}
            className="flex items-center justify-between gap-4"
          >
            <span className="flex items-center gap-2 text-[#475569] dark:text-[#A1A1AA] min-w-0">
              <span
                aria-hidden="true"
                className="w-2 h-2 rounded-xs shrink-0"
                style={{ backgroundColor: row.color }}
              />
              <span className="truncate">{row.label}</span>
            </span>
            <div className="text-right shrink-0">
              <span className="font-mono font-bold tabular-nums text-[#0F172A] dark:text-white">
                {row.value}
              </span>
              {row.subvalue && (
                <span className="ml-1.5 font-mono text-[10px] text-[#64748B] dark:text-[#A1A1AA] tabular-nums">
                  {row.subvalue}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>

      {footer && (
        <p className="mt-2 pt-1.5 border-t border-[#E2E8F0] dark:border-[#26262B] text-[10px] text-[#64748B] dark:text-[#A1A1AA] leading-snug">
          {footer}
        </p>
      )}
    </div>
  );
};
