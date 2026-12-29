"use client"; // recharts renders to the DOM; loaded with next/dynamic by milk-detail

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export interface DailyPoint {
  key: string;
  day: string;
  /** null = no record that day: an empty slot, never zero. */
  litres: number | null;
  valueText: string;
}

export default function DailyMilkChart({ data, name }: { data: DailyPoint[]; name: string }) {
  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart data={data} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis
          dataKey="day"
          tickLine={false}
          axisLine={{ stroke: "var(--border)" }}
          interval="preserveStartEnd"
          minTickGap={12}
          tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
        />
        <YAxis tickLine={false} axisLine={false} width={36} tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} />
        <Tooltip
          cursor={{ fill: "var(--muted)" }}
          labelFormatter={(_label, items) => (items[0]?.payload as DailyPoint | undefined)?.key ?? ""}
          formatter={(_value, _name, item) => [(item.payload as DailyPoint).valueText, name]}
          contentStyle={{
            backgroundColor: "var(--popover)",
            border: "1px solid var(--border)",
            borderRadius: 8,
            fontSize: 12,
          }}
        />
        <Bar dataKey="litres" fill="var(--primary)" radius={[2, 2, 0, 0]} maxBarSize={18} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
