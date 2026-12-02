"use client"; // recharts renders to the DOM — client-only, loaded via next/dynamic in the parent

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Rectangle,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatSignedNet, type DivergingProfitPoint } from "../finance-model";

interface DivergingBarShapeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  fill?: string;
  payload?: DivergingProfitPoint;
}

function DivergingBarShape({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  fill = "var(--success)",
  payload,
}: DivergingBarShapeProps) {
  const net = payload?.net ?? 0;
  if (net === 0 || width <= 0) {
    return <g />;
  }

  const rawHeight = Math.abs(height);
  const drawHeight = Math.max(rawHeight, 2);
  const baseTop = height < 0 ? y + height : y;
  const isPositive = net >= 0;

  // Anchor minimum 2px bars to the y=0 baseline so small non-zero values stay visible.
  const drawY = rawHeight < 2 && isPositive ? baseTop + rawHeight - 2 : baseTop;
  const radius: [number, number, number, number] = isPositive ? [4, 4, 0, 0] : [0, 0, 4, 4];

  return <Rectangle x={x} y={drawY} width={width} height={drawHeight} fill={fill} radius={radius} />;
}

interface DivergingTooltipPayloadItem {
  payload?: DivergingProfitPoint;
}

function DivergingTooltipContent({
  active,
  payload,
  valueFormatter,
  incomeLabel,
  costLabel,
  netLabel,
  marginLabel,
}: {
  active?: boolean;
  payload?: ReadonlyArray<DivergingTooltipPayloadItem>;
  valueFormatter: (value: number) => string;
  incomeLabel: string;
  costLabel: string;
  netLabel: string;
  marginLabel: string;
}) {
  const datum = payload?.[0]?.payload;
  if (!active || !datum) return null;

  const netColorClass =
    datum.net > 0
      ? "text-success"
      : datum.net < 0
        ? "text-destructive"
        : "text-muted-foreground";

  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs text-foreground shadow-none">
      <p className="mb-1.5 font-medium text-foreground">{datum.month}</p>
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-4">
          <span className="font-medium text-muted-foreground">{netLabel}</span>
          <span className={`font-semibold tabular-nums ${netColorClass}`}>
            {formatSignedNet(datum.income, datum.cost, valueFormatter)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-muted-foreground">{marginLabel}</span>
          <span className="font-medium tabular-nums text-foreground">
            {datum.marginPct !== null ? `${datum.marginPct.toFixed(1)}%` : "—"}
          </span>
        </div>
        <div className="mt-1 flex flex-col gap-1 border-t border-border pt-1">
          <div className="flex items-center justify-between gap-4">
            <span className="text-muted-foreground">{incomeLabel}</span>
            <span className="font-medium tabular-nums text-foreground">{valueFormatter(datum.income)}</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-muted-foreground">{costLabel}</span>
            <span className="font-medium tabular-nums text-foreground">{valueFormatter(datum.cost)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function formatAxisTick(value: number): string {
  if (value === 0) return "৳0";
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1_000) {
    const k = abs / 1_000;
    return `${sign}৳${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return `${sign}৳${Math.round(abs)}`;
}

function computeAsymmetricDomain(data: ReadonlyArray<DivergingProfitPoint>): [number, number] {
  if (data.length === 0) return [0, 100];
  let minNet = 0;
  let maxNet = 0;
  for (const pt of data) {
    if (pt.net < minNet) minNet = pt.net;
    if (pt.net > maxNet) maxNet = pt.net;
  }
  if (minNet === 0 && maxNet === 0) return [0, 100];
  const pad = (maxNet - minNet) * 0.1;
  return [minNet < 0 ? minNet - pad : 0, maxNet > 0 ? maxNet + pad : 0];
}

export default function DivergingProfitChartInner({
  data,
  incomeLabel,
  costLabel,
  netLabel,
  marginLabel,
  valueFormatter = (v) => `৳${v.toLocaleString()}`,
  minWidth = 320,
  height = 200,
}: {
  data: DivergingProfitPoint[];
  incomeLabel: string;
  costLabel: string;
  netLabel: string;
  marginLabel: string;
  valueFormatter?: (value: number) => string;
  minWidth?: number;
  height?: number;
}) {
  const domain = computeAsymmetricDomain(data);

  return (
    <div className="w-full overflow-x-auto scrollbar-hide">
      <div style={{ minWidth }}>
        <ResponsiveContainer width="100%" height={height}>
          <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="4 4" vertical={false} stroke="var(--border)" />
            <XAxis
              dataKey="month"
              tickLine={false}
              axisLine={false}
              tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
            />
            <YAxis
              width={48}
              domain={domain}
              tickFormatter={formatAxisTick}
              tickLine={false}
              axisLine={false}
              tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
            />
            <ReferenceLine y={0} stroke="var(--border)" strokeDasharray="4 4" />
            <Tooltip
              cursor={{ fill: "var(--muted)", opacity: 0.35 }}
              content={(props) => (
                <DivergingTooltipContent
                  active={props.active}
                  payload={props.payload as ReadonlyArray<DivergingTooltipPayloadItem> | undefined}
                  valueFormatter={valueFormatter}
                  incomeLabel={incomeLabel}
                  costLabel={costLabel}
                  netLabel={netLabel}
                  marginLabel={marginLabel}
                />
              )}
            />
            <Bar
              dataKey="net"
              maxBarSize={36}
              shape={(props: unknown) => <DivergingBarShape {...(props as DivergingBarShapeProps)} />}
            >
              {data.map((entry) => (
                <Cell
                  key={entry.month}
                  fill={entry.net >= 0 ? "var(--success)" : "var(--destructive)"}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
