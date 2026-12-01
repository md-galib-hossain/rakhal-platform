"use client"; // live queries + dynamic dialog state

import { WS_CARD } from "../workspace/workspace-grid";
import { DrillCard, DrillStat, DrillStats } from "../workspace/drill/drill-template";
import { useId, useMemo, useState } from "react";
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
import { buildAreaChartGeometry } from "@/features/feed/intake-trend-chart";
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
const FEED_CHART_WIDTH = 640;
const FEED_CHART_HEIGHT = 204;
const MILK_CHART_HEIGHT = 108;
const CHART_PADDING = { top: 14, right: 16, bottom: 28, left: 42 };
const MILK_PADDING = { top: 12, right: 16, bottom: 20, left: 42 };

function FeedIntakeTrendCard({ cattleId }: { cattleId: string }) {
  const t = useTranslations("cattle.detail.feeding");
  const format = useFormatter();
  const baseId = useId();
  const feedGradId = `${baseId}-feed-area`;
  const milkGradId = `${baseId}-milk-area`;
  const [metric, setMetric] = useState<"dm" | "asFed">("dm");
  const [showMilk, setShowMilk] = useState(true);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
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

  const feedValues = rows.map((row) =>
    row.isLogged ? (metric === "dm" ? row.actualDmKg : row.netAsFedKg) : null,
  );
  const targetDm = metric === "dm" ? (data?.expected_dm_kg ?? null) : null;
  const feedGeom = buildAreaChartGeometry({
    values: feedValues,
    width: FEED_CHART_WIDTH,
    height: FEED_CHART_HEIGHT,
    padding: CHART_PADDING,
    targetValue: targetDm,
  });

  const milkValues = rows.map((row) => row.milkL);
  const milkGeom =
    hasMilk && showMilk
      ? buildAreaChartGeometry({
          values: milkValues,
          width: FEED_CHART_WIDTH,
          height: MILK_CHART_HEIGHT,
          padding: MILK_PADDING,
        })
      : null;

  let defaultActiveIdx = -1;
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    if (rows[i].isLogged) {
      defaultActiveIdx = i;
      break;
    }
  }
  if (defaultActiveIdx === -1 && rows.length > 0) {
    defaultActiveIdx = rows.length - 1;
  }
  const activeIdx =
    selectedIndex != null && selectedIndex >= 0 && selectedIndex < rows.length
      ? selectedIndex
      : defaultActiveIdx;
  const activeRow = activeIdx >= 0 ? rows[activeIdx] : null;
  const activeFeedVal =
    activeRow && activeRow.isLogged
      ? metric === "dm"
        ? activeRow.actualDmKg
        : activeRow.netAsFedKg
      : null;

  const formatDay = (iso: string) =>
    format.dateTime(new Date(`${iso}T00:00:00`), { day: "numeric", month: "short" });

  const colWidth =
    rows.length > 1
      ? (FEED_CHART_WIDTH - CHART_PADDING.left - CHART_PADDING.right) / (rows.length - 1)
      : FEED_CHART_WIDTH - CHART_PADDING.left - CHART_PADDING.right;

  return (
    <DrillCard
      title={t("intakeTrend.title")}
      action={
        <div className="flex flex-wrap items-center gap-2">
          {hasMilk ? (
            <button
              type="button"
              aria-pressed={showMilk}
              onClick={() => setShowMilk((prev) => !prev)}
              className={cn(
                "inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors",
                showMilk
                  ? "border-chart-3/40 bg-chart-3/10 text-foreground"
                  : "border-border bg-muted/40 text-muted-foreground hover:text-foreground",
              )}
            >
              <span
                className={cn(
                  "size-2 rounded-full",
                  showMilk ? "bg-chart-3" : "bg-muted-foreground/50",
                )}
                aria-hidden
              />
              {t("intakeTrend.milkColumn")}
            </button>
          ) : null}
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

          <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3.5 rounded-full bg-primary" aria-hidden />
              {metric === "dm" ? t("intakeTrend.netOfferedDm") : t("intakeTrend.netOfferedAsFed")}
            </span>
            {metric === "dm" && data.expected_dm_kg != null ? (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 border-t-2 border-dashed border-muted-foreground" aria-hidden />
                {t("intakeTrend.targetDm")}
              </span>
            ) : null}
            {hasMilk && showMilk ? (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-3.5 rounded-full bg-chart-3" aria-hidden />
                {t("intakeTrend.milkColumn")}
              </span>
            ) : null}
          </div>

          <div className="flex flex-col gap-2">
            <svg
              viewBox={`0 0 ${FEED_CHART_WIDTH} ${FEED_CHART_HEIGHT}`}
              className="h-auto w-full select-none overflow-visible"
              role="img"
              aria-label={t("intakeTrend.title")}
            >
              <defs>
                <linearGradient id={feedGradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.24} />
                  <stop offset="100%" stopColor="var(--primary)" stopOpacity={0.02} />
                </linearGradient>
              </defs>

              {feedGeom.yTicks.map((tick) => {
                const plotH = FEED_CHART_HEIGHT - CHART_PADDING.top - CHART_PADDING.bottom;
                const yPos = CHART_PADDING.top + plotH - (tick / feedGeom.yMax) * plotH;
                return (
                  <g key={tick}>
                    <line
                      x1={CHART_PADDING.left}
                      x2={FEED_CHART_WIDTH - CHART_PADDING.right}
                      y1={yPos}
                      y2={yPos}
                      stroke="var(--border)"
                      strokeDasharray={tick === 0 ? undefined : "3 3"}
                      strokeWidth={1}
                    />
                    <text
                      x={CHART_PADDING.left - 8}
                      y={yPos + 4}
                      textAnchor="end"
                      className="fill-muted-foreground text-[11px] tabular-nums"
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}

              {feedGeom.targetY != null ? (
                <line
                  x1={CHART_PADDING.left}
                  x2={FEED_CHART_WIDTH - CHART_PADDING.right}
                  y1={feedGeom.targetY}
                  y2={feedGeom.targetY}
                  stroke="var(--muted-foreground)"
                  strokeDasharray="5 4"
                  strokeWidth={1.5}
                />
              ) : null}

              {activeIdx >= 0 ? (
                <line
                  x1={
                    rows.length <= 1
                      ? CHART_PADDING.left + (FEED_CHART_WIDTH - CHART_PADDING.left - CHART_PADDING.right) / 2
                      : CHART_PADDING.left +
                        (activeIdx / (rows.length - 1)) *
                          (FEED_CHART_WIDTH - CHART_PADDING.left - CHART_PADDING.right)
                  }
                  x2={
                    rows.length <= 1
                      ? CHART_PADDING.left + (FEED_CHART_WIDTH - CHART_PADDING.left - CHART_PADDING.right) / 2
                      : CHART_PADDING.left +
                        (activeIdx / (rows.length - 1)) *
                          (FEED_CHART_WIDTH - CHART_PADDING.left - CHART_PADDING.right)
                  }
                  y1={CHART_PADDING.top}
                  y2={feedGeom.yBase}
                  stroke="var(--border)"
                  strokeWidth={1.5}
                />
              ) : null}

              {feedGeom.segments.map((seg, segIdx) => (
                <g key={segIdx}>
                  {seg.areaPath ? <path d={seg.areaPath} fill={`url(#${feedGradId})`} /> : null}
                  {seg.linePath ? (
                    <path
                      d={seg.linePath}
                      fill="none"
                      stroke="var(--primary)"
                      strokeWidth={2.25}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ) : null}
                </g>
              ))}

              {feedGeom.points.map((pt, idx) =>
                pt ? (
                  <g key={rows[idx].date}>
                    {idx === activeIdx ? (
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={8}
                        fill="var(--primary)"
                        fillOpacity={0.14}
                      />
                    ) : null}
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={idx === activeIdx ? 5 : 4}
                      fill="var(--card)"
                      stroke="var(--primary)"
                      strokeWidth={2}
                    />
                  </g>
                ) : null,
              )}

              {rows.map((row, idx) => {
                const xPos =
                  rows.length <= 1
                    ? CHART_PADDING.left + (FEED_CHART_WIDTH - CHART_PADDING.left - CHART_PADDING.right) / 2
                    : CHART_PADDING.left +
                      (idx / (rows.length - 1)) *
                        (FEED_CHART_WIDTH - CHART_PADDING.left - CHART_PADDING.right);
                const val = row.isLogged ? (metric === "dm" ? row.actualDmKg : row.netAsFedKg) : null;
                const dayLabel = formatDay(row.date);
                const valText =
                  val != null
                    ? t("kgValue", { value: formatTrendValue(val) })
                    : t("intakeTrend.unlogged");
                return (
                  <g key={row.date}>
                    <text
                      x={xPos}
                      y={FEED_CHART_HEIGHT - 6}
                      textAnchor="middle"
                      className={cn(
                        "text-[11px] tabular-nums",
                        idx === activeIdx ? "fill-foreground font-medium" : "fill-muted-foreground",
                      )}
                    >
                      {dayLabel}
                    </text>
                    <rect
                      x={xPos - colWidth / 2}
                      y={CHART_PADDING.top}
                      width={colWidth}
                      height={FEED_CHART_HEIGHT - CHART_PADDING.top}
                      fill="transparent"
                      className="cursor-pointer outline-none"
                      role="button"
                      tabIndex={0}
                      aria-label={`${dayLabel}: ${valText}`}
                      aria-pressed={idx === activeIdx}
                      onMouseEnter={() => setSelectedIndex(idx)}
                      onFocus={() => setSelectedIndex(idx)}
                      onClick={() => setSelectedIndex(idx)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelectedIndex(idx);
                        }
                      }}
                    />
                  </g>
                );
              })}
            </svg>

            {milkGeom ? (
              <svg
                viewBox={`0 0 ${FEED_CHART_WIDTH} ${MILK_CHART_HEIGHT}`}
                className="h-auto w-full select-none overflow-visible"
                role="img"
                aria-label={t("intakeTrend.milkColumn")}
              >
                <defs>
                  <linearGradient id={milkGradId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--chart-3)" stopOpacity={0.22} />
                    <stop offset="100%" stopColor="var(--chart-3)" stopOpacity={0.02} />
                  </linearGradient>
                </defs>

                {milkGeom.yTicks.map((tick) => {
                  const plotH = MILK_CHART_HEIGHT - MILK_PADDING.top - MILK_PADDING.bottom;
                  const yPos = MILK_PADDING.top + plotH - (tick / milkGeom.yMax) * plotH;
                  return (
                    <g key={tick}>
                      <line
                        x1={MILK_PADDING.left}
                        x2={FEED_CHART_WIDTH - MILK_PADDING.right}
                        y1={yPos}
                        y2={yPos}
                        stroke="var(--border)"
                        strokeDasharray={tick === 0 ? undefined : "3 3"}
                        strokeWidth={1}
                      />
                      <text
                        x={MILK_PADDING.left - 8}
                        y={yPos + 4}
                        textAnchor="end"
                        className="fill-muted-foreground text-[11px] tabular-nums"
                      >
                        {tick}
                      </text>
                    </g>
                  );
                })}

                {activeIdx >= 0 ? (
                  <line
                    x1={
                      rows.length <= 1
                        ? MILK_PADDING.left + (FEED_CHART_WIDTH - MILK_PADDING.left - MILK_PADDING.right) / 2
                        : MILK_PADDING.left +
                          (activeIdx / (rows.length - 1)) *
                            (FEED_CHART_WIDTH - MILK_PADDING.left - MILK_PADDING.right)
                    }
                    x2={
                      rows.length <= 1
                        ? MILK_PADDING.left + (FEED_CHART_WIDTH - MILK_PADDING.left - MILK_PADDING.right) / 2
                        : MILK_PADDING.left +
                          (activeIdx / (rows.length - 1)) *
                            (FEED_CHART_WIDTH - MILK_PADDING.left - MILK_PADDING.right)
                    }
                    y1={MILK_PADDING.top}
                    y2={milkGeom.yBase}
                    stroke="var(--border)"
                    strokeWidth={1.5}
                  />
                ) : null}

                {milkGeom.segments.map((seg, segIdx) => (
                  <g key={segIdx}>
                    {seg.areaPath ? <path d={seg.areaPath} fill={`url(#${milkGradId})`} /> : null}
                    {seg.linePath ? (
                      <path
                        d={seg.linePath}
                        fill="none"
                        stroke="var(--chart-3)"
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    ) : null}
                  </g>
                ))}

                {milkGeom.points.map((pt, idx) =>
                  pt ? (
                    <circle
                      key={rows[idx].date}
                      cx={pt.x}
                      cy={pt.y}
                      r={idx === activeIdx ? 4.5 : 3.5}
                      fill="var(--card)"
                      stroke="var(--chart-3)"
                      strokeWidth={2}
                    />
                  ) : null,
                )}
              </svg>
            ) : null}

            {activeRow ? (
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs">
                <span className="font-medium text-foreground">{formatDay(activeRow.date)}</span>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
                  <span className="text-muted-foreground">
                    {metric === "dm" ? t("intakeTrend.netOfferedDm") : t("intakeTrend.netOfferedAsFed")}:{" "}
                    <strong className="font-medium text-foreground">
                      {activeFeedVal != null
                        ? t("kgValue", { value: formatTrendValue(activeFeedVal) })
                        : t("intakeTrend.unlogged")}
                    </strong>
                  </span>
                  {metric === "dm" && activeRow.expectedDmKg != null ? (
                    <span className="text-muted-foreground">
                      {t("intakeTrend.targetDm")}:{" "}
                      <strong className="font-medium text-foreground">
                        {t("kgValue", { value: formatTrendValue(activeRow.expectedDmKg) })}
                      </strong>
                    </span>
                  ) : null}
                  {hasMilk ? (
                    <span className="text-muted-foreground">
                      {t("intakeTrend.milkColumn")}:{" "}
                      <strong className="font-medium text-foreground">
                        {activeRow.milkL != null
                          ? t("lValue", { value: formatTrendValue(activeRow.milkL) })
                          : "—"}
                      </strong>
                    </span>
                  ) : null}
                </div>
              </div>
            ) : null}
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
