"use client"; // live queries + dynamic dialog state

import { WS_CARD } from "../workspace/workspace-grid";
import { DrillCard, DrillStat, DrillStats } from "../workspace/drill/drill-template";
import { useMemo, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import Link from "next/link";
import { Utensils, Wheat } from "lucide-react";
import { ApiError } from "@/lib/api/errors";
import { todayLocalIso } from "@/lib/local-date";
import { cn } from "@/lib/utils";
import { Card } from "@rakhal/ui/ui/card";
import { Badge } from "@rakhal/ui/ui/badge";
import { Button } from "@rakhal/ui/ui/button";
import { CardSkeleton } from "@rakhal/ui/shared/card-skeleton";
import { ErrorState } from "@rakhal/ui/shared/error-state";
import { EmptyState } from "@rakhal/ui/shared/empty-state";
import { Can } from "@/lib/auth/permissions";
import {
  useCattleFeedIntakeTrend,
  useConcentrations,
  useDmi,
  useFeedEfficiency,
  useResolvedRation,
} from "@/features/feed/hooks/use-feed";
import {
  buildFeedIntakeTrendRows,
  formatTrendValue,
  summarizeFeedIntakeTrend,
} from "@/features/feed/intake-trend-model";
import { LogDistributionDialog } from "@/features/feed/components/log-distribution-dialog";
import { CattleProgramCard } from "@/features/feed/components/plans/cattle-program-card";
import { RequirementOverrideCard } from "./requirement-override-card";
import { useCattleOverview } from "../../hooks/use-cattle-detail-tabs";
import { useCalfDetail } from "@/features/calves/hooks/use-calves";
import { ColostrumTab } from "@/features/calves/components/detail/colostrum-tab";
import { MilkFeedingTab } from "@/features/calves/components/detail/milk-feeding-tab";
import { StarterFeedTab } from "@/features/calves/components/detail/starter-feed-tab";
import type { AnimalCategory } from "../../types";

const MATCH_LEVEL_VARIANT: Record<string, "success" | "info" | "secondary"> = {
  INDIVIDUAL: "success",
  GROUP: "info",
  HERD: "secondary",
};

/**
 * "Feed Today" (Phase 12.4, 2026-07-18, no Figma frame — new surface; moved here from Performance
 * during the unified animal-profile redesign, no ticket # — feeding content belongs in Feeding) — a
 * cow's own Total Mixed Ration(s) (a `FEED_MIXTURE` targeting exactly this `cattleId`) can be fed
 * directly from her own detail view, without going to the Feed Formulator page. A button per
 * matching TMR (usually one) rather than a full dedicated tab. Also surfaces a minimal efficiency
 * `StatCard` (adherence% + cost/litre) when this cow has any logged feeding history.
 */
function FeedTodayCard({ cattleId }: { cattleId: string }) {
  const t = useTranslations("cattle.detail.performance");
  const concentrations = useConcentrations();
  const efficiency = useFeedEfficiency({ cattleId });
  const [feedTodayId, setFeedTodayId] = useState<string | null>(null);

  const myMixtures = useMemo(
    () =>
      (concentrations.data ?? []).filter((c) => c.kind === "FEED_MIXTURE" && c.cattle_id === cattleId),
    [concentrations.data, cattleId],
  );

  if (concentrations.isLoading || myMixtures.length === 0) return null;

  return (
    <>
      <Card className={`${WS_CARD} flex flex-col gap-3`}>
        <p className="text-sm font-medium text-foreground">{t("feedToday")}</p>
        <div className="flex flex-col gap-2">
          {myMixtures.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-2">
              <p className="truncate text-sm text-foreground">{c.name}</p>
              <Can I="feed.distribution-log">
                <Button variant="secondary" size="sm" className="gap-2" onClick={() => setFeedTodayId(c.id)}>
                  <Utensils className="size-4" aria-hidden />
                  {t("feedToday")}
                </Button>
              </Can>
            </div>
          ))}
        </div>
        {efficiency.data ? (
          <DrillStats>
            <DrillStat label={t("feedAdherence")} value={efficiency.data.adherence_pct != null ? `${efficiency.data.adherence_pct}%` : "—"} />
          </DrillStats>
        ) : null}
      </Card>
      <LogDistributionDialog concentrationId={feedTodayId} onOpenChange={(open) => !open && setFeedTodayId(null)} />
    </>
  );
}

function RationDmiSection({ cattleId }: { cattleId: string }) {
  const t = useTranslations("cattle.detail.feeding");
  const ration = useResolvedRation(cattleId);
  const dmi = useDmi(cattleId);

  const isLoading = ration.isLoading || dmi.isLoading;
  const isError = ration.isError || dmi.isError;

  if (isLoading) return <CardSkeleton lines={4} />;
  if (isError) {
    return (
      <ErrorState
        onRetry={() => {
          ration.refetch();
          dmi.refetch();
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-end">
        <Can I="feed.distribution-log">
          <Button variant="secondary" size="sm" asChild>
            <Link href={`/feeding?cattleId=${cattleId}`}>{t("goToFeedingGrid")}</Link>
          </Button>
        </Can>
      </div>

      <Card className={`${WS_CARD} flex flex-col gap-3`}>
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("assignedRation")}</p>
        {!ration.data?.concentration ? (
          <EmptyState
            icon={Wheat}
            title={t("noRation")}
            description={t("noRationDescription")}
            className="py-6"
            action={
              <Can I="feed.distribution-log">
                <Button variant="secondary" size="sm" asChild>
                  <Link href={`/feeding?cattleId=${cattleId}`}>{t("goToFeedingGrid")}</Link>
                </Button>
              </Can>
            }
          />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-col">
              <span className="text-sm font-medium text-foreground">{ration.data.concentration.name}</span>
              <span className="text-xs text-muted-foreground">
                {t("costPerDay", { value: ration.data.concentration.totals.total_cost_tk.toFixed(2) })}
              </span>
            </div>
            {ration.data.match_level ? (
              <Badge variant={MATCH_LEVEL_VARIANT[ration.data.match_level] ?? "secondary"}>
                {t(`matchLevel.${ration.data.match_level}`)}
              </Badge>
            ) : null}
          </div>
        )}
      </Card>

      <Card className={`${WS_CARD} flex flex-col gap-3`}>
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("dmiTitle")}</p>
        {dmi.data ? (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-3">
            <div className="flex min-w-0 flex-col gap-1 rounded-lg border border-border p-3">
              <span className="text-xs text-muted-foreground">{t("expectedDmi")}</span>
              <p className="text-lg font-semibold text-foreground">{t("kgValue", { value: dmi.data.expected_dmi_kg.toFixed(1) })}</p>
            </div>
            <div className="flex min-w-0 flex-col gap-1 rounded-lg border border-border p-3">
              <span className="text-xs text-muted-foreground">{t("actualDmi")}</span>
              <p className="text-lg font-semibold text-foreground">
                {dmi.data.actual_dmi_kg != null ? t("kgValue", { value: dmi.data.actual_dmi_kg.toFixed(1) }) : "—"}
              </p>
              {dmi.data.delta_pct != null ? (
                <span className={dmi.data.delta_pct < -10 || dmi.data.delta_pct > 10 ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
                  {t("deltaPct", { value: dmi.data.delta_pct.toFixed(1) })}
                </span>
              ) : null}
            </div>
          </div>
        ) : (
          <EmptyState icon={Wheat} title={t("noDmi")} description={t("noDmiDescription")} className="py-6" />
        )}
      </Card>
    </div>
  );
}

function CalfFeedingSections({ cattleId }: { cattleId: string }) {
  const tCalf = useTranslations("calves.detail.tabs");
  const calfQuery = useCalfDetail(cattleId);

  if (calfQuery.isLoading) return <CardSkeleton lines={4} />;
  if (calfQuery.isError || !calfQuery.data) {
    return <ErrorState onRetry={() => calfQuery.refetch()} />;
  }
  const data = calfQuery.data;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{tCalf("colostrum")}</h3>
        <ColostrumTab calfId={cattleId} data={data} />
      </div>
      <div className="flex flex-col gap-3 border-t border-border pt-6">
        <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{tCalf("milk")}</h3>
        <MilkFeedingTab calfId={cattleId} data={data} />
      </div>
      <div className="flex flex-col gap-3 border-t border-border pt-6">
        <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{tCalf("starterFeed")}</h3>
        <StarterFeedTab calfId={cattleId} data={data} />
      </div>
    </div>
  );
}

/**
 * Cattle-detail Feeding tab (2026-08-13, user request; extended in the unified animal-profile
 * redesign, no ticket #, to branch on `animalCategory`). Non-calf categories keep the resolved
 * active ration (layered targeting — Individual override > Group > Herd default, see
 * `useResolvedRation`), actual-vs-expected dry-matter intake (`useDmi`), and — moved here from
 * Performance — the "Feed Today" TMR shortcut (`FeedTodayCard`). `CALF` rows instead get their
 * calf-rearing feeding sections (Colostrum/Milk & Feeding/Starter Feed), reused as-is from the calf
 * module, stacked as cards under section headings instead of separate top-level tabs.
 */
function FeedIntakeTrendCard({ cattleId }: { cattleId: string }) {
  const t = useTranslations("cattle.detail.feeding");
  const format = useFormatter();
  const [metric, setMetric] = useState<"dm" | "asFed">("dm");
  const trendQuery = useCattleFeedIntakeTrend(cattleId, true);
  const overviewQuery = useCattleOverview(cattleId);

  if (trendQuery.isLoading) return <CardSkeleton lines={4} />;
  if (trendQuery.isError) {
    if (trendQuery.error instanceof ApiError && trendQuery.error.isForbidden) {
      return null;
    }
    return <ErrorState onRetry={() => trendQuery.refetch()} />;
  }

  const data = trendQuery.data;
  const summary = summarizeFeedIntakeTrend(data, todayLocalIso());
  const milkRecords = overviewQuery.data?.recent_milk_records ?? [];
  const hasMilk = milkRecords.length > 0;
  const rows = data ? buildFeedIntakeTrendRows(data, milkRecords) : [];
  const todayValue = metric === "dm" ? summary.todayDmKg : summary.todayAsFedKg;
  const avgValue = metric === "dm" ? summary.avg7dDmKg : summary.avg7dAsFedKg;
  const maxBarValue = rows.reduce((max, row) => {
    const val = metric === "dm" ? row.actualDmKg : row.netAsFedKg;
    const target = metric === "dm" ? row.expectedDmKg : 0;
    return Math.max(max, val ?? 0, target ?? 0);
  }, 1);

  return (
    <DrillCard
      title={t("intakeTrend.title")}
      action={
        <div
          className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5"
          role="group"
          aria-label={t("intakeTrend.title")}
        >
          <button
            type="button"
            aria-pressed={metric === "dm"}
            onClick={() => setMetric("dm")}
            className={cn(
              "min-h-8 rounded-md px-2.5 text-xs font-medium transition-colors",
              metric === "dm" ? "bg-card text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t("intakeTrend.toggleDm")}
          </button>
          <button
            type="button"
            aria-pressed={metric === "asFed"}
            onClick={() => setMetric("asFed")}
            className={cn(
              "min-h-8 rounded-md px-2.5 text-xs font-medium transition-colors",
              metric === "asFed" ? "bg-card text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t("intakeTrend.toggleAsFed")}
          </button>
        </div>
      }
    >
      {!data || !summary.hasLoggedData ? (
        <EmptyState
          icon={Wheat}
          title={t("intakeTrend.emptyTitle")}
          description={t("intakeTrend.emptyDescription")}
          className="py-6"
        />
      ) : (
        <div className="flex flex-col gap-4">
          <DrillStats>
            <DrillStat
              label={t("intakeTrend.todayLabel")}
              value={todayValue != null ? t("kgValue", { value: formatTrendValue(todayValue) }) : "—"}
              muted={todayValue == null}
            />
            <DrillStat
              label={t("intakeTrend.avg7Label")}
              value={avgValue != null ? t("kgValue", { value: formatTrendValue(avgValue) }) : "—"}
              muted={avgValue == null}
            />
            {metric === "dm" ? (
              <DrillStat
                label={t("intakeTrend.targetDm")}
                value={
                  data.expected_dm_kg != null
                    ? t("kgValue", { value: formatTrendValue(data.expected_dm_kg) })
                    : "—"
                }
                muted={data.expected_dm_kg == null}
              />
            ) : null}
          </DrillStats>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">{t("intakeTrend.dateColumn")}</th>
                  <th className="py-2 pr-3 font-medium">
                    {metric === "dm" ? t("intakeTrend.netOfferedDm") : t("intakeTrend.netOfferedAsFed")}
                  </th>
                  {metric === "dm" ? (
                    <th className="py-2 pr-3 text-right font-medium">{t("intakeTrend.targetDm")}</th>
                  ) : null}
                  {hasMilk ? (
                    <th className="py-2 text-right font-medium">{t("intakeTrend.milkColumn")}</th>
                  ) : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((row) => {
                  const val = metric === "dm" ? row.actualDmKg : row.netAsFedKg;
                  const pct = val != null ? Math.min(100, Math.max(4, (val / maxBarValue) * 100)) : 0;
                  return (
                    <tr key={row.date}>
                      <td className="whitespace-nowrap py-2 pr-3 text-muted-foreground">
                        {format.dateTime(new Date(`${row.date}T00:00:00`), { day: "numeric", month: "short" })}
                      </td>
                      <td className="py-2 pr-3">
                        {!row.isLogged || val == null ? (
                          <span className="text-muted-foreground tabular-nums" aria-label={t("intakeTrend.unlogged")}>
                            —
                          </span>
                        ) : (
                          <div className="flex items-center gap-2">
                            <span className="min-w-[56px] font-medium tabular-nums text-foreground">
                              {t("kgValue", { value: formatTrendValue(val) })}
                            </span>
                            <span className="hidden h-2 flex-1 overflow-hidden rounded-full bg-muted sm:block" aria-hidden>
                              <span
                                className="block h-full rounded-full bg-primary/70"
                                style={{ width: `${pct}%` }}
                              />
                            </span>
                          </div>
                        )}
                      </td>
                      {metric === "dm" ? (
                        <td className="whitespace-nowrap py-2 pr-3 text-right tabular-nums text-muted-foreground">
                          {row.expectedDmKg != null
                            ? t("kgValue", { value: formatTrendValue(row.expectedDmKg) })
                            : "—"}
                        </td>
                      ) : null}
                      {hasMilk ? (
                        <td className="whitespace-nowrap py-2 text-right tabular-nums text-foreground">
                          {row.milkL != null ? formatTrendValue(row.milkL) : "—"}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </DrillCard>
  );
}

export function FeedingTab({ cattleId, animalCategory }: { cattleId: string; animalCategory: AnimalCategory }) {
  if (animalCategory === "CALF") {
    return <CalfFeedingSections cattleId={cattleId} />;
  }

  return (
    <div className="flex flex-col gap-4">
      <FeedTodayCard cattleId={cattleId} />
      {/* MILESTONE 28 (RFE-129, moved up by RFE-132): calculated or hand-set nutrition requirement — what she
          needs comes before the plan that feeds it. */}
      <RequirementOverrideCard cattleId={cattleId} />
      {/* MILESTONE 27 (RFE-126): the feed plan she is on, and how it reaches her. */}
      <CattleProgramCard cattleId={cattleId} />
      <FeedIntakeTrendCard cattleId={cattleId} />
      <RationDmiSection cattleId={cattleId} />
    </div>
  );
}
