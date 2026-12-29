"use client"; // next-intl hooks; the chart is lazy-loaded

import Link from "next/link";
import { formatDate, formatNumber } from "@/lib/format";
import { comparableChange, formatFigure, formatPercentChange } from "../lib/format";
import { resolveBackendKey, resolveMetricLabel } from "../lib/labels";
import { monthLabel } from "../lib/month";
import type { MetricId, MetricResult, ReportSnapshotPayload, SnapshotSection } from "../types";
import { CowRanking, DailyMilk } from "./milk-detail";
import { MetricTable, RowsDisclosure } from "./metric-table";
import { useReportI18n } from "./use-report-i18n";

/** Headline picks, in order of preference; the first four present in the report are shown. */
const HEADLINE_IDS: MetricId[] = [
  "milk.total_yield",
  "finance.net_cash_flow",
  "health.cases_opened",
  "reproduction.calvings",
  "milk.avg_daily_yield",
  "milk.cows_with_data",
];

/** Money reads as a statement. Ids not listed keep their order, after these. */
const MONEY_ORDER: string[] = [
  "finance.opening_cash_balance",
  "finance.cash_received",
  "finance.cash_paid",
  "finance.net_cash_flow",
  "finance.closing_cash_balance",
  "finance.expenses_total",
];

/** Reading order of the document, whatever order the payload has. */
const DOMAIN_ORDER = ["milk", "finance", "health", "reproduction", "feed", "cow_profile"];

const RANKING_IDS = ["milk.top_cow_avg_yield", "milk.bottom_cow_avg_yield"];

const moneyRank = (m: MetricResult) => {
  const i = MONEY_ORDER.indexOf(m.metricId);
  return i === -1 ? MONEY_ORDER.length : i;
};

function Headline({ metrics, previousMonth }: { metrics: MetricResult[]; previousMonth: string | null }) {
  const { t, tr, locale } = useReportI18n();
  return (
    <dl aria-label={t("headline.label")} className="grid grid-cols-2 gap-x-4 gap-y-5 border-y border-border py-5 md:grid-cols-4">
      {metrics.map((metric) => {
        const comparison = metric.comparison;
        const change = comparison ? comparableChange(comparison) : null;
        return (
          <div key={metric.metricId} className="flex min-w-0 flex-col gap-1">
            <dt className="text-xs text-muted-foreground">{resolveMetricLabel(metric.metricId, tr)}</dt>
            <dd
              className={
                metric.value.state === "value"
                  ? "text-xl font-bold sm:text-2xl tabular-nums text-foreground"
                  : "text-base text-muted-foreground"
              }
            >
              {formatFigure(metric.value, locale, tr)}
            </dd>
            {comparison && previousMonth ? (
              <dd className="text-xs tabular-nums text-muted-foreground">
                {change !== null
                  ? t("headline.change", { change: formatPercentChange(change), month: previousMonth })
                  : comparison.previous.state === "value"
                    ? t("headline.previous", { month: previousMonth, value: formatFigure(comparison.previous, locale, tr) })
                    : t("headline.noPrevious", { month: previousMonth })}
              </dd>
            ) : null}
          </div>
        );
      })}
    </dl>
  );
}

function Block({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3" data-section-id={id}>
      <h2 id={id} className="border-b-2 border-foreground/80 pb-1.5 text-base font-bold text-foreground">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Section({ section, previousMonth }: { section: SnapshotSection; previousMonth: string | null }) {
  const { t, tr } = useReportI18n();
  const title = resolveBackendKey(section.titleKey, tr);
  const series = section.metrics.find((m) => m.series?.length);
  const rankings = section.metrics.filter((m) => RANKING_IDS.includes(m.metricId) && m.rows?.length);
  const ledger = section.metrics.filter((m) => !m.series?.length && !RANKING_IDS.includes(m.metricId));
  if (section.domain === "finance") ledger.sort((a, b) => moneyRank(a) - moneyRank(b));
  const detailed = ledger.filter((m) => m.rows?.length);

  return (
    <Block id={`report-${section.id}`} title={title}>
      {series ? <DailyMilk metric={series} /> : null}
      {ledger.length > 0 ? <MetricTable caption={title} metrics={ledger} previousMonth={previousMonth} /> : null}
      {rankings.length > 0 ? (
        <div className="grid grid-cols-1 gap-x-8 gap-y-4 pt-2 sm:grid-cols-2">
          {rankings.map((m) => (
            <CowRanking
              key={m.metricId}
              title={t(m.metricId === "milk.top_cow_avg_yield" ? "milk.top" : "milk.bottom")}
              rows={m.rows ?? []}
            />
          ))}
        </div>
      ) : null}
      {detailed.length > 0 ? (
        <div>
          {detailed.map((m) => (
            <RowsDisclosure key={m.metricId} metric={m} />
          ))}
        </div>
      ) : null}
    </Block>
  );
}

/** The completed report, read top to bottom. Every number comes from the snapshot; nothing is computed here. */
export function ReportDocument({
  payload,
  canViewFinance,
  action,
}: {
  payload: ReportSnapshotPayload;
  canViewFinance: boolean;
  /** Quiet control shown beside the prepared date. */
  action?: React.ReactNode;
}) {
  const { t, tr, locale } = useReportI18n();
  const previousMonth = payload.previousPeriod ? monthLabel(payload.previousPeriod.startDate, locale) : null;
  const sections = payload.sections
    .filter((s) => s.metrics.length > 0 && (s.domain !== "finance" || canViewFinance))
    .sort((a, b) => DOMAIN_ORDER.indexOf(a.domain) - DOMAIN_ORDER.indexOf(b.domain));
  const byId = new Map(sections.flatMap((s) => s.metrics.map((m) => [m.metricId, m] as const)));
  const headline = HEADLINE_IDS.flatMap((id) => byId.get(id) ?? []).slice(0, 4);
  const { coverage, notes } = payload.dataQuality;
  const percent = coverage.expected > 0 ? Math.floor((coverage.recorded / coverage.expected) * 100) : null;

  return (
    <article className="flex flex-col gap-8">
      <div className="-mb-4 flex flex-wrap items-center justify-center gap-x-2 text-center text-xs text-muted-foreground">
        <p>{t("meta", { farm: payload.farm.name, date: formatDate(payload.generatedAt, locale) })}</p>
        {action}
      </div>

      {headline.length > 0 ? <Headline metrics={headline} previousMonth={previousMonth} /> : null}

      {sections.map((section) => (
        <Section key={section.id} section={section} previousMonth={previousMonth} />
      ))}

      {!payload.includesFinance && canViewFinance ? (
        <p role="note" className="text-sm text-muted-foreground" data-testid="finance-notice">
          {t("money.missing")}
        </p>
      ) : null}

      <Block id="report-attention" title={t("attention.title")}>
        {payload.exceptions.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("attention.none")}</p>
        ) : (
          <ul>
            {payload.exceptions.map((ex, i) => {
              const ids = ex.cattleIds ?? [];
              return (
                <li key={`${ex.code}-${i}`} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-border py-2.5 text-sm last:border-b-0">
                  <span className="min-w-0 flex-1 text-foreground">{resolveBackendKey(ex.messageKey, tr)}</span>
                  {ids.length > 0 ? (
                    <span className="text-muted-foreground">{t("attention.animals", { count: formatNumber(ids.length, locale) })}</span>
                  ) : null}
                  {ids.length === 1 ? (
                    <Link
                      href={`/animals/${encodeURIComponent(ids[0])}`}
                      className="font-medium text-foreground underline underline-offset-4"
                    >
                      {t("attention.view")}
                    </Link>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Block>

      {percent !== null || notes.length > 0 ? (
        <section aria-labelledby="report-quality" className="flex flex-col gap-1.5 border-t border-border pt-4 text-xs text-muted-foreground">
          <h2 id="report-quality" className="font-semibold text-foreground">{t("quality.title")}</h2>
          {percent !== null ? (
            <p>
              {t("quality.coverage", {
                recorded: formatNumber(coverage.recorded, locale),
                expected: formatNumber(coverage.expected, locale),
                percent: formatNumber(percent, locale),
              })}
            </p>
          ) : null}
          {notes.map((note) => (
            <p key={note}>{resolveBackendKey(note, tr)}</p>
          ))}
        </section>
      ) : null}
    </article>
  );
}
