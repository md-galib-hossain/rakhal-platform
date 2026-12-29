"use client"; // client-only chart (next/dynamic, ssr:false)

import dynamic from "next/dynamic";
import { Skeleton } from "@rakhal/ui/ui/skeleton";
import { formatDate, formatNumber } from "@/lib/format";
import { formatMetricNumber, formatMetricValue } from "../lib/format";
import { resolveMetricLabel } from "../lib/labels";
import type { BreakdownRow, MetricResult } from "../types";
import type { DailyPoint } from "./daily-milk-chart";
import { rowLabel } from "./metric-table";
import { useReportI18n } from "./use-report-i18n";

const DailyMilkChart = dynamic(() => import("./daily-milk-chart"), {
  ssr: false,
  loading: () => <Skeleton className="h-[200px] w-full" />,
});

/** The month's daily milk: one bar per day. A day without a record stays empty and is counted below. */
export function DailyMilk({ metric }: { metric: MetricResult }) {
  const { t, tr, locale } = useReportI18n();
  const data: DailyPoint[] = (metric.series ?? []).map((p) => {
    const [y, m, d] = p.key.split("-").map(Number);
    const date = new Date(y, m - 1, d);
    return {
      key: formatDate(date, locale),
      day: formatNumber(d, locale),
      litres: p.value.state === "value" && Number.isFinite(p.value.value) ? p.value.value : null,
      valueText: formatMetricValue(p.value, locale, tr),
    };
  });
  const litres = data.flatMap((p) => (p.litres === null ? [] : [p.litres]));
  if (litres.length === 0) return <p className="text-sm text-muted-foreground">{t("milk.none")}</p>;

  const name = resolveMetricLabel(metric.metricId, tr);
  const fmt = (value: number) => formatMetricValue({ state: "value", value, unit: "L" }, locale, tr);
  const gaps = data.length - litres.length;

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium text-foreground">{t("milk.daily")}</h3>
      <figure
        className="m-0"
        role="img"
        aria-label={t("milk.summary", {
          max: fmt(Math.max(...litres)),
          min: fmt(Math.min(...litres)),
          recorded: formatNumber(litres.length, locale),
          total: formatNumber(data.length, locale),
        })}
      >
        <DailyMilkChart data={data} name={name} />
      </figure>
      <table className="sr-only">
        <caption>{name}</caption>
        <tbody>
          {data.map((p) => (
            <tr key={p.key}>
              <th scope="row">{p.key}</th>
              <td>{p.valueText}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {gaps > 0 ? (
        <p className="text-xs text-muted-foreground">{t("milk.gaps", { count: formatNumber(gaps, locale) })}</p>
      ) : null}
    </div>
  );
}

/** Highest and lowest daily averages, side by side. */
export function CowRanking({ title, rows }: { title: string; rows: BreakdownRow[] }) {
  const { t, tr, locale } = useReportI18n();
  return (
    <table className="w-full table-fixed self-start text-sm">
      <caption className="pb-1 text-left text-sm font-medium text-foreground">{title}</caption>
      <thead>
        <tr className="border-b border-border text-xs text-muted-foreground">
          <th scope="col" className="py-1.5 text-left font-normal">{t("table.animal")}</th>
          <th scope="col" className="w-28 py-1.5 text-right font-normal">{t("table.perDay")}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className="border-b border-border last:border-b-0">
            <th scope="row" className="truncate py-2 pr-2 text-left font-normal text-foreground">
              {rowLabel(row, t("rows.removed"))}
            </th>
            <td className="py-2 text-right tabular-nums text-foreground">{formatMetricNumber(row.value, locale, tr)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
