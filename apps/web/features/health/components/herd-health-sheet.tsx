"use client"; // live query

import { useLocale, useTranslations } from "next-intl";
import { ErrorState } from "@rakhal/ui/shared/error-state";
import { Skeleton } from "@rakhal/ui/ui/skeleton";
import { formatMoney } from "@/lib/format";
import type { Locale } from "@/lib/constants/i18n";
import { useHealthDashboard, useHealthSummary } from "../hooks/use-health";
import { HealthInsightsTab } from "./health-insights-tab";
import { SideSheet } from "./side-sheet";

function Figure({ label, value, caption }: { label: string; value: React.ReactNode; caption: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-xl border border-border p-3">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="text-xl font-bold text-foreground">{value}</p>
      <p className="text-xs text-muted-foreground">{caption}</p>
    </div>
  );
}

function Figures() {
  const t = useTranslations("health.stat");
  const locale = useLocale() as Locale;
  const query = useHealthDashboard();
  // The same counts as the tab badge and the warning line, so the page never shows two numbers for one thing.
  const summary = useHealthSummary();

  if (query.isLoading) return <Skeleton className="h-20 w-full rounded-xl" />;
  if (query.isError || !query.data) return <ErrorState description={t("error")} onRetry={() => void query.refetch()} />;
  const data = query.data;
  const month = data.month;
  return (
    <div className="flex flex-col gap-4">
    {month ? (
      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-foreground">{t("thisMonth")}</h3>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Figure label={t("newCases")} value={month.newCases} caption={t("casesCaption")} />
          <Figure label={t("recovered")} value={month.recovered} caption={t("casesCaption")} />
          <Figure label={t("deaths")} value={month.deaths} caption={t("withheldCaption")} />
          <Figure label={t("monthCost")} value={formatMoney(month.cost, locale)} caption={t("monthCostCaption")} />
        </div>
      </section>
    ) : null}
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <Figure label={t("sick")} value={summary.data?.sick.animals ?? "—"} caption={t("sickCaption")} />
      <Figure label={t("healthy")} value={`${data.herdHealthScore}%`} caption={t("healthyCaption", { healthy: data.healthyAnimalCount, total: data.totalAnimalCount })} />
      <Figure label={t("withheld")} value={summary.data?.withholding.animals ?? "—"} caption={t("withheldCaption")} />
      <Figure label={t("medicine")} value={formatMoney(data.medicineExpense, locale)} caption={t("medicineCaption")} />
    </div>
    </div>
  );
}

/** The herd's figures and trends, out of the way of the daily work. Mounted only while open, so the chart bundle and
 * the outcomes query are not paid for by someone who only wants the sick list. */
export function HerdHealthSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations("health.page");
  return (
    <SideSheet open={open} onClose={onClose} title={t("herdHealth")} wide>
      <div className="flex flex-col gap-6">
        <Figures />
        <HealthInsightsTab />
      </div>
    </SideSheet>
  );
}
