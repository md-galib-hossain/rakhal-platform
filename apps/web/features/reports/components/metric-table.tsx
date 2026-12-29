"use client"; // next-intl hooks

import { ChevronRight } from "lucide-react";
import { comparableChange, formatFigure, formatMetricValue, formatPercentChange } from "../lib/format";
import { humanizeMetricId, resolveMetricLabel, resolveSourceLabel } from "../lib/labels";
import type { BreakdownRow, MetricResult } from "../types";
import { useReportI18n } from "./use-report-i18n";

/** A database id as a row key means "an animal that no longer resolves", not a word to show. */
const ID_LIKE = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|c[a-z0-9]{20,})$/i;

export function rowLabel(row: BreakdownRow, removedLabel: string): string {
  if (row.label?.trim()) return row.label;
  return ID_LIKE.test(row.key) ? removedLabel : humanizeMetricId(row.key);
}

/** The report's ledger: figure, this month, previous month, change. A missing figure says so, never 0. */
export function MetricTable({
  caption,
  metrics,
  previousMonth,
}: {
  caption: string;
  metrics: MetricResult[];
  /** Name of the compared month; the comparison columns appear only when a metric has a comparison. */
  previousMonth: string | null;
}) {
  const { t, tr, locale } = useReportI18n();
  const compared = previousMonth !== null && metrics.some((m) => m.comparison);

  return (
    <table className="w-full text-sm">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr className="border-b border-border text-xs text-muted-foreground">
          <th scope="col" className="py-1.5 text-left font-normal">{t("table.figure")}</th>
          <th scope="col" className="py-1.5 pl-3 text-right font-normal">{t("table.thisMonth")}</th>
          {compared ? (
            <>
              <th scope="col" className="hidden py-1.5 pl-3 text-right font-normal sm:table-cell">{previousMonth}</th>
              <th scope="col" className="py-1.5 pl-3 text-right font-normal">{t("table.change")}</th>
            </>
          ) : null}
        </tr>
      </thead>
      <tbody>
        {metrics.map((metric) => {
          const source = resolveSourceLabel(metric.source, tr);
          return (
            <tr key={metric.metricId} data-metric-id={metric.metricId} className="border-b border-border last:border-b-0">
              <th scope="row" className="py-2.5 text-left font-normal text-foreground">
                {resolveMetricLabel(metric.metricId, tr)}
                {source ? <span className="block text-xs text-muted-foreground">{source}</span> : null}
              </th>
              <td
                className={
                  metric.value.state === "value"
                    ? "py-2.5 pl-3 text-right font-semibold tabular-nums text-foreground"
                    : "py-2.5 pl-3 text-right text-muted-foreground"
                }
              >
                {formatFigure(metric.value, locale, tr)}
              </td>
              {compared ? (
                <>
                  <td className="hidden py-2.5 pl-3 text-right tabular-nums text-muted-foreground sm:table-cell">
                    {metric.comparison ? formatFigure(metric.comparison.previous, locale, tr) : ""}
                  </td>
                  <td className="py-2.5 pl-3 text-right tabular-nums text-muted-foreground">
                    {metric.comparison ? formatPercentChange(comparableChange(metric.comparison)) : ""}
                  </td>
                </>
              ) : null}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Per-animal or per-item detail behind a native disclosure, so the report reads short. */
export function RowsDisclosure({ metric }: { metric: MetricResult }) {
  const { t, tr, locale } = useReportI18n();
  const name = resolveMetricLabel(metric.metricId, tr);
  const byItem = metric.metricId === "feed.low_stock_items" || metric.metricId === "feed.recorded_actual_kg";

  return (
    <details className="group border-b border-border last:border-b-0">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-4 shrink-0 text-muted-foreground group-open:rotate-90" aria-hidden />
        {t(byItem ? "rows.byItem" : "rows.byAnimal", { name })}
      </summary>
      <table className="mb-2 w-full text-sm">
        <caption className="sr-only">{name}</caption>
        <thead className="sr-only">
          <tr>
            <th scope="col">{t(byItem ? "table.item" : "table.animal")}</th>
            <th scope="col">{t("table.value")}</th>
          </tr>
        </thead>
        <tbody>
          {(metric.rows ?? []).map((row, i) => (
            <tr key={`${row.key}-${i}`} className="border-t border-border">
              <th scope="row" className="py-2 pl-6 text-left font-normal text-foreground">
                {rowLabel(row, t("rows.removed"))}
              </th>
              <td className="py-2 pl-3 text-right tabular-nums text-muted-foreground">
                {formatMetricValue(row.value, locale, tr)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
