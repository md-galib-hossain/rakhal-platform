"use client"; // recharts renders to the DOM — client-only, loaded via next/dynamic in the parent

import { Area, AreaChart, CartesianGrid, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatSignedNet } from "../finance-model";

export interface TrendSeries {
  key: string;
  label: string;
  color: string;
  /** Solid area fill (the "actual" series) vs a plain dashed line (a comparison/target series). */
  variant?: "area" | "line";
}

interface TooltipPayloadItem {
  name?: string | number;
  value?: number | string;
  color?: string;
  dataKey?: string | number;
  payload?: Record<string, unknown>;
}

function TrendTooltipContent({
  active,
  payload,
  label,
  valueFormatter,
  netLabel = "Net",
}: {
  active?: boolean;
  payload?: ReadonlyArray<TooltipPayloadItem>;
  label?: string | number;
  valueFormatter?: (value: number) => string;
  netLabel?: string;
}) {
  if (!active || !payload?.length) return null;

  const datum = payload[0]?.payload;
  const hasIncomeAndCost =
    datum !== undefined && typeof datum.income === "number" && typeof datum.cost === "number";
  const net = hasIncomeAndCost ? (datum.income as number) - (datum.cost as number) : null;

  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs text-foreground shadow-none">
      {label !== undefined && label !== "" ? (
        <p className="mb-1.5 font-medium text-foreground">{label}</p>
      ) : null}
      <div className="flex flex-col gap-1">
        {payload.map((entry, idx) => (
          <div key={String(entry.dataKey ?? idx)} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: entry.color ?? "currentColor" }}
              />
              <span>{entry.name}</span>
            </span>
            <span className="font-medium tabular-nums text-foreground">
              {typeof entry.value === "number" && valueFormatter
                ? valueFormatter(entry.value)
                : entry.value}
            </span>
          </div>
        ))}
        {net !== null && hasIncomeAndCost ? (
          <div className="mt-1 flex items-center justify-between gap-4 border-t border-border pt-1">
            <span className="font-medium text-muted-foreground">{netLabel}</span>
            <span
              className={
                net > 0
                  ? "font-semibold tabular-nums text-success"
                  : net < 0
                    ? "font-semibold tabular-nums text-destructive"
                    : "font-semibold tabular-nums text-muted-foreground"
              }
            >
              {formatSignedNet(datum.income as number, datum.cost as number, valueFormatter)}
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Generic 1–2 series time-trend chart — shared by the cattle detail Overview tab's weight-history
 * and lactation-curve cards and the Finance tab's monthly income-vs-cost card, matching the same
 * dashed-gridline / soft-gradient-fill / K-abbreviated-axis style as the dashboard's charts
 * (`financial-performance-chart-inner.tsx`) rather than inventing a second chart style.
 */
export default function TrendChartInner<T extends object>({
  data,
  xKey,
  series,
  minWidth = 480,
  height = 200,
  valueFormatter,
  netLabel,
}: {
  data: T[];
  xKey: string;
  series: TrendSeries[];
  minWidth?: number;
  height?: number;
  valueFormatter?: (value: number) => string;
  netLabel?: string;
}) {
  return (
    <div className="w-full overflow-x-auto scrollbar-hide">
      <div style={{ minWidth }}>
        <ResponsiveContainer width="100%" height={height}>
          <AreaChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
            <defs>
              {series
                .filter((s) => s.variant !== "line")
                .map((s) => (
                  <linearGradient key={s.key} id={`trendFill-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={s.color} stopOpacity={0.25} />
                    <stop offset="100%" stopColor={s.color} stopOpacity={0} />
                  </linearGradient>
                ))}
            </defs>
            <CartesianGrid strokeDasharray="4 4" vertical={false} stroke="var(--border)" />
            <XAxis dataKey={xKey} tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} />
            <YAxis width={36} tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} />
            <Tooltip
              content={(props) => (
                <TrendTooltipContent
                  active={props.active}
                  payload={props.payload as ReadonlyArray<TooltipPayloadItem> | undefined}
                  label={props.label}
                  valueFormatter={valueFormatter}
                  netLabel={netLabel}
                />
              )}
            />
            {series.map((s) =>
              s.variant === "line" ? (
                <Line
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stroke={s.color}
                  strokeWidth={2}
                  strokeDasharray="5 3"
                  dot={false}
                />
              ) : (
                <Area
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stroke={s.color}
                  strokeWidth={2}
                  fill={`url(#trendFill-${s.key})`}
                  dot={false}
                />
              ),
            )}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
