"use client"; // filter state, infinite farm feed query, single + bulk recording modals

import { useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  AlertTriangle,
  ArrowLeftRight,
  Baby,
  Banknote,
  Gauge,
  Heart,
  Layers,
  Milk,
  PauseCircle,
  Pill,
  Plus,
  Scale,
  Scissors,
  Skull,
  StickyNote,
  Stethoscope,
  Syringe,
  TrendingDown,
  TrendingUp,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { todayLocalIso } from "@/lib/local-date";
import { useCan } from "@/lib/auth/permissions";
import { Button } from "@rakhal/ui/ui/button";
import { Chip } from "@rakhal/ui/ui/chip";
import { Switch } from "@rakhal/ui/ui/switch";
import { CardSkeleton } from "@rakhal/ui/shared/card-skeleton";
import { EmptyState } from "@rakhal/ui/shared/empty-state";
import { ErrorState } from "@rakhal/ui/shared/error-state";
import { InfiniteScrollFooter } from "@rakhal/ui/shared/infinite-scroll-footer";
import { DateText } from "@/components/shared/date-text";
import { StatTile } from "@/components/shared/stat-tile";
import { useAnimalGroups, useSheds } from "@/features/cattle/hooks/use-cattle";
import type { CattleListItem } from "@/features/cattle/types";
import { useFarmEvents, type FarmEventItem } from "../hooks/use-farm-events";
import {
  TIMELINE_GROUPS,
  TIMELINE_TYPES,
  dayKey,
  type TimelineEventType,
  type TimelineGroup,
} from "../timeline-model";
import { formatEventSummary, safeText } from "../forms/summary";
import { RecordEventLauncher } from "./record-event-launcher";
import { BulkEventSheet } from "./bulk/bulk-event-sheet";
import { MultiAnimalPickerSheet } from "./bulk/multi-animal-picker-sheet";
import { EventsFilterSelect } from "./events-filter-select";
import { EventDetailDialog } from "./event-detail-dialog";

const GROUP_TINT: Record<TimelineGroup, string> = {
  REPRODUCTION: "bg-accent-pink-tint text-accent-pink",
  HEALTH: "bg-destructive-tint text-destructive",
  GROWTH: "bg-accent-teal-tint text-accent-teal",
  MOVEMENT: "bg-muted text-muted-foreground",
  OTHER: "bg-muted text-muted-foreground",
};

const GROUP_CHIP_VARIANT: Record<TimelineGroup, "info" | "destructive" | "teal" | "muted"> = {
  REPRODUCTION: "info",
  HEALTH: "destructive",
  GROWTH: "teal",
  MOVEMENT: "muted",
  OTHER: "muted",
};

const ICONS: Record<TimelineEventType, LucideIcon> = {
  HEAT: Heart,
  BREEDING: Syringe,
  PREG_CHECK: Stethoscope,
  CALVING: Baby,
  ABORTION: AlertTriangle,
  DRY_OFF: PauseCircle,
  ILLNESS: Stethoscope,
  TREATMENT: Pill,
  VACCINATION: Syringe,
  DEWORMING: Pill,
  WEIGHT: Scale,
  BCS: Gauge,
  WEANING: Milk,
  CASTRATION: Scissors,
  ENTER_FATTENING: TrendingUp,
  LEAVE_FATTENING: TrendingDown,
  MOVE: ArrowLeftRight,
  SOLD: Banknote,
  DIED: Skull,
  CULLED: XCircle,
  NOTE: StickyNote,
  HOOF_TRIM: Scissors,
  DEHORN: Scissors,
  CUSTOM: StickyNote,
};

/**
 * Farm-wide Events Hub (`/events`): header actions (Record Event + Bulk Record), KPI summary strip,
 * filters (group chips, event type, shed, animal group, include voided), and a cursor-paginated feed
 * backed by `GET /animal-events`. Every feed row opens a per-event details dialog.
 */
export function EventsHubView() {
  const t = useTranslations("events.hub");
  const tTimeline = useTranslations("events.timeline");
  const tSummary = useTranslations("events.timeline.summary");
  const tOptions = useTranslations("events.options");
  const tCondition = useTranslations("health.reportSickness.conditionValue");
  const can = useCan();

  const canRecord = can("cattle.event");
  const canBulk = can("cattle.bulk") && can("cattle.event");

  const [group, setGroup] = useState<TimelineGroup | null>(null);
  const [eventType, setEventType] = useState<TimelineEventType | "">("");
  const [shedId, setShedId] = useState("");
  const [groupId, setGroupId] = useState("");
  const [includeVoided, setIncludeVoided] = useState(false);

  const [singleOpen, setSingleOpen] = useState(false);
  const [multiPickerOpen, setMultiPickerOpen] = useState(false);
  const [bulkSheetOpen, setBulkSheetOpen] = useState(false);
  const [bulkAnimals, setBulkAnimals] = useState<CattleListItem[]>([]);
  /** Feed row whose details are open. The item stays in state after closing so Radix can animate out. */
  const [detailItem, setDetailItem] = useState<FarmEventItem | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  const sheds = useSheds();
  const animalGroups = useAnimalGroups();

  const feed = useFarmEvents({
    group,
    type: eventType || null,
    shedId: shedId || null,
    groupId: groupId || null,
    includeVoided,
  });

  const today = todayLocalIso();
  const stats = useMemo(() => {
    let todayCount = 0;
    let healthCount = 0;
    let reproCount = 0;
    for (const item of feed.items) {
      if (dayKey(item.eventAt) === today) todayCount += 1;
      if (item.group === "HEALTH") healthCount += 1;
      if (item.group === "REPRODUCTION") reproCount += 1;
    }
    return {
      loaded: feed.items.length,
      todayCount,
      healthCount,
      reproCount,
    };
  }, [feed.items, today]);

  const hasFilters = Boolean(group || eventType || shedId || groupId || includeVoided);

  function clearFilters() {
    setGroup(null);
    setEventType("");
    setShedId("");
    setGroupId("");
    setIncludeVoided(false);
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Header actions */}
      {canRecord || canBulk ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {canBulk ? (
            <Button type="button" variant="outline" onClick={() => setMultiPickerOpen(true)}>
              <Layers className="mr-1.5 size-4" aria-hidden />
              {t("bulkRecord")}
            </Button>
          ) : null}
          {canRecord ? (
            <Button type="button" onClick={() => setSingleOpen(true)}>
              <Plus className="mr-1.5 size-4" aria-hidden />
              {t("recordEvent")}
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* Summary strip */}
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile
          label={t("stats.loaded")}
          value={`${stats.loaded}${feed.hasNextPage ? "+" : ""}`}
        />
        <StatTile label={t("stats.today")} value={String(stats.todayCount)} />
        <StatTile label={t("stats.health")} value={String(stats.healthCount)} />
        <StatTile label={t("stats.reproduction")} value={String(stats.reproCount)} />
      </dl>

      {/* Filters */}
      <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="group" aria-label={tTimeline("filterLabel")} className="flex flex-wrap gap-1.5">
            {[null, ...TIMELINE_GROUPS].map((key) => (
              <button
                key={key ?? "all"}
                type="button"
                aria-pressed={group === key}
                onClick={() => setGroup(key)}
                className={cn(
                  "h-9 shrink-0 rounded-full border px-3.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  group === key
                    ? "border-primary bg-primary/10 font-semibold text-primary"
                    : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {tTimeline(`filter.${key ?? "all"}`)}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="events-hub-show-voided" className="cursor-pointer text-sm text-muted-foreground">
              {tTimeline("showVoided")}
            </label>
            <Switch id="events-hub-show-voided" checked={includeVoided} onCheckedChange={setIncludeVoided} />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <EventsFilterSelect
            label={t("filters.eventType")}
            resetLabel={t("filters.allTypes")}
            value={eventType}
            onChange={(next) => setEventType((next as TimelineEventType) || "")}
            options={TIMELINE_TYPES.map((typeKey) => ({
              value: typeKey,
              label: tTimeline(`type.${typeKey}`),
            }))}
          />

          <EventsFilterSelect
            label={t("filters.shed")}
            resetLabel={t("filters.allSheds")}
            value={shedId}
            onChange={setShedId}
            options={(sheds.data?.items ?? []).map((s) => ({ value: s.id, label: s.name }))}
          />

          <EventsFilterSelect
            label={t("filters.animalGroup")}
            resetLabel={t("filters.allGroups")}
            value={groupId}
            onChange={setGroupId}
            options={(animalGroups.data?.items ?? []).map((g) => ({ value: g.id, label: g.name }))}
          />

          {hasFilters ? (
            <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
              {t("filters.clear")}
            </Button>
          ) : null}
        </div>
      </section>

      {/* Farm-wide feed */}
      <section className="rounded-2xl border border-border bg-card p-4" aria-label={t("feedLabel")}>
        {feed.isLoading ? (
          <CardSkeleton lines={6} />
        ) : feed.isError ? (
          <ErrorState description={t("error")} onRetry={feed.refetch} />
        ) : feed.items.length === 0 ? (
          <EmptyState
            title={hasFilters ? t("emptyFiltered") : t("empty")}
            action={
              hasFilters ? (
                <Button type="button" variant="outline" size="sm" onClick={clearFilters}>
                  {t("filters.clear")}
                </Button>
              ) : undefined
            }
            className="py-10"
          />
        ) : (
          <div className="flex flex-col gap-3">
            <ol className="flex flex-col gap-1">
              {feed.items.map((item) => (
                <FarmEventRow
                  key={item.id}
                  item={item}
                  t={t}
                  tTimeline={tTimeline}
                  tSummary={tSummary}
                  tOptions={tOptions}
                  tCondition={tCondition}
                  onOpen={() => {
                    setDetailItem(item);
                    setDetailOpen(true);
                  }}
                />
              ))}
            </ol>

            <InfiniteScrollFooter
              hasNextPage={feed.hasNextPage}
              isFetchingNextPage={feed.isFetchingNextPage}
              isError={feed.isNextPageError}
              onLoadMore={feed.fetchNextPage}
              loadedCount={feed.items.length}
            />
          </div>
        )}
      </section>

      {/* Single-animal recording launcher */}
      <RecordEventLauncher eventKey={null} open={singleOpen} onClose={() => setSingleOpen(false)} />

      {/* Multi-animal picker -> BulkEventSheet */}
      <MultiAnimalPickerSheet
        open={multiPickerOpen}
        onOpenChange={setMultiPickerOpen}
        onConfirm={(animals) => {
          setBulkAnimals(animals);
          setBulkSheetOpen(true);
        }}
      />
      <BulkEventSheet
        open={bulkSheetOpen}
        onOpenChange={setBulkSheetOpen}
        animals={bulkAnimals}
        onSaved={() => setBulkAnimals([])}
      />

      {/* Per-event details (owner feedback: "cant click on any event to see the details") */}
      <EventDetailDialog item={detailItem} open={detailOpen} onOpenChange={setDetailOpen} />
    </div>
  );
}

function FarmEventRow({
  item,
  t,
  tTimeline,
  tSummary,
  tOptions,
  tCondition,
  onOpen,
}: {
  item: FarmEventItem;
  t: ReturnType<typeof useTranslations<"events.hub">>;
  tTimeline: ReturnType<typeof useTranslations<"events.timeline">>;
  tSummary: ReturnType<typeof useTranslations<"events.timeline.summary">>;
  tOptions: ReturnType<typeof useTranslations<"events.options">>;
  tCondition: ReturnType<typeof useTranslations<"health.reportSickness.conditionValue">>;
  onOpen: () => void;
}) {
  const Icon = ICONS[item.type] ?? StickyNote;
  const voided = item.status === "VOIDED";
  const tint = GROUP_TINT[item.group] ?? GROUP_TINT.OTHER;
  const strike = voided ? "line-through" : undefined;

  const summary = formatEventSummary(
    { type: item.type, detail: item.detail, data: item.payload },
    {
      t: (key, values) => tSummary(key as never, values as never),
      option: (group, value) =>
        typeof value === "string" && tOptions.has(`${group}.${value}` as never)
          ? tOptions(`${group}.${value}` as never)
          : null,
      condition: (value) =>
        typeof value === "string" && tCondition.has(value as never)
          ? tCondition(value as never)
          : null,
    },
  );
  const customName = item.type === "CUSTOM" ? safeText(item.detail?.name) : null;
  const title = customName ?? tTimeline(`type.${item.type}`);
  const recordedBy = safeText(item.createdBy?.name);

  return (
    <li
      className={cn(
        "relative flex flex-col gap-2 rounded-xl px-2 py-2.5 transition-colors hover:bg-muted/50 focus-within:bg-muted/50",
        voided && "opacity-60",
      )}
    >
      {/* The whole row opens the details. The animal link sits above it (a link inside a button is
          invalid HTML), so both stay reachable by pointer, keyboard and screen reader. */}
      <button
        type="button"
        onClick={onOpen}
        aria-label={t("detail.openAria", { title })}
        className="absolute inset-0 z-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />

      <div className="pointer-events-none relative z-10 flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl", tint)} aria-hidden>
            <Icon className="size-[18px]" strokeWidth={1.75} />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className={cn("text-sm font-semibold text-foreground", strike)}>{title}</span>
              <Chip variant={GROUP_CHIP_VARIANT[item.group] ?? "muted"}>{tTimeline(`filter.${item.group}`)}</Chip>
              {item.provenance === "HISTORICAL" ? <Chip variant="info">{tTimeline("history")}</Chip> : null}
              {voided ? <Chip variant="muted">{tTimeline("voided")}</Chip> : null}
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
              <Link
                href={`/animals/${item.cattleId}`}
                className="pointer-events-auto font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {item.cattle.tagNumber}
                {item.cattle.name ? ` · ${item.cattle.name}` : ""}
              </Link>
              {item.cattle.shedName ? (
                <span className="text-muted-foreground">· {item.cattle.shedName}</span>
              ) : null}
            </div>

            {summary && summary !== title ? (
              <p className={cn("min-w-0 break-words text-sm text-muted-foreground", strike)}>{summary}</p>
            ) : null}
            {item.notes ? (
              <p className={cn("line-clamp-2 min-w-0 break-words text-sm italic text-muted-foreground/80", strike)}>
                {item.notes}
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 flex-row items-center justify-between gap-3 pl-12 text-xs text-muted-foreground sm:flex-col sm:items-end sm:gap-0.5 sm:pl-0">
          <span className="tabular-nums">
            <DateText date={item.eventAt} options={{ dateStyle: "medium", timeStyle: "short" }} />
          </span>
          {recordedBy ? <span className="truncate">{t("recordedBy", { name: recordedBy })}</span> : null}
        </div>
      </div>
    </li>
  );
}
