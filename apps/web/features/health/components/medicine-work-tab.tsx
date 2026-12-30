"use client"; // live queries, search and the course sheet

import { useDeferredValue, useEffect, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { ChevronRight } from "lucide-react";
import { Button } from "@rakhal/ui/ui/button";
import { Chip } from "@rakhal/ui/ui/chip";
import { Skeleton } from "@rakhal/ui/ui/skeleton";
import { EmptyState } from "@rakhal/ui/shared/empty-state";
import { ErrorState } from "@rakhal/ui/shared/error-state";
import { DrilldownFilterBar } from "@rakhal/ui/shared/drilldown-filter-bar";
import type { FilterCategoryConfig } from "@rakhal/ui/shared/drilldown-filter-popover";
import { useHealthTasks, useRoundList } from "../hooks/use-health";
import { farmDay, type AppliedStatus } from "../round-model";
import { daysFromToday, groupScheduledTasks, type ScheduledTaskGroup } from "../task-grouping";
import type { HealthPlanKind, HealthPlanListItem, ProtocolRound, RoundFilters, WorkBucket } from "../types";
import { ApplyHealthPlanDialog } from "./apply-health-plan-dialog";
import { OPEN_STEP_STATUSES, ProtocolSheet } from "./protocol-sheet";

const BUCKETS: WorkBucket[] = ["late", "today", "later"];
const KINDS: HealthPlanKind[] = ["TREATMENT", "PREVENTION", "BREEDING"];
const PAGE = { status: "RUNNING", sort: "urgency" } as const;

const bucketOf = (group: ScheduledTaskGroup): WorkBucket => {
  const days = daysFromToday(group.dueDateTime);
  return days < 0 ? "late" : days === 0 ? "today" : "later";
};

function Row({ title, subtitle, chips, onClick }: { title: React.ReactNode; subtitle: string; chips: React.ReactNode; onClick: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-border bg-card px-3 py-2 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <span className="flex min-w-0 flex-col">
            <span className="text-sm font-semibold text-foreground [overflow-wrap:anywhere]">{title}</span>
            <span className="text-xs text-muted-foreground">{subtitle}</span>
          </span>
          <span className="flex shrink-0 flex-wrap items-center gap-2">{chips}</span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </button>
    </li>
  );
}

/**
 * **Medicine work**: every running course grouped Late / Today / Later (finished ones behind the filter), with the due
 * steps that belong to no course in the same groups. A row opens the course's side sheet (animals x steps).
 */
export function MedicineWorkTab({
  onManageCase,
  openRoundKey,
  onRoundOpened,
  status,
  lateOnly = false,
  onStatusChange,
  onShowPlans,
}: {
  onManageCase?: (caseId: string) => void;
  /** A course to open as soon as the lists have loaded (`?round=`). */
  openRoundKey?: string | null;
  onRoundOpened?: () => void;
  /** `?status=`; `null` = everything running. */
  status: AppliedStatus | null;
  /** Old reminder links (`?bucket=overdue`). */
  lateOnly?: boolean;
  onStatusChange: (status: AppliedStatus | null) => void;
  onShowPlans: () => void;
}) {
  const t = useTranslations("health.work");
  const tRounds = useTranslations("health.healthPlan.rounds");
  const tCard = useTranslations("health.healthPlan.card");
  const tFilters = useTranslations("health.healthPlan.filters");
  const format = useFormatter();
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search.trim());
  const [kind, setKind] = useState<HealthPlanKind | null>(null);
  const [applying, setApplying] = useState<HealthPlanListItem | undefined>(undefined);
  const [openSheet, setOpenSheet] = useState<{ kind: "round"; snapshot: ProtocolRound } | { kind: "loose" } | null>(null);

  const finished = status === "finished";
  const shown: WorkBucket[] = finished
    ? []
    : status === "needs"
      ? ["late", "today"]
      : status === "upcoming"
        ? ["later"]
        : status === null && lateOnly
          ? ["late"]
          : BUCKETS;

  const filters: RoundFilters = { kind: kind ?? undefined, search: deferredSearch || undefined };
  // A `?round=` link may name a course in any group, so all of them load until it is handled.
  const wants = (bucket: WorkBucket) => shown.includes(bucket) || Boolean(openRoundKey);
  const queries = {
    late: useRoundList({ ...PAGE, ...filters, bucket: "late" }, wants("late")),
    today: useRoundList({ ...PAGE, ...filters, bucket: "today" }, wants("today")),
    later: useRoundList({ ...PAGE, ...filters, bucket: "later" }, wants("later")),
    finished: useRoundList({ status: "FINISHED", ...filters }, finished),
  };
  const loose = useHealthTasks({ noPlan: true, statuses: OPEN_STEP_STATUSES, sortBy: "due", sortOrder: "asc" });
  const rowsOf = (key: keyof typeof queries) => queries[key].data?.pages.flatMap((page) => page.items) ?? [];
  // Steps with no course have no protocol name or kind to filter by, so a search or kind filter hides them.
  const looseGroups = !finished && !kind && !deferredSearch ? groupScheduledTasks(loose.data?.items ?? []) : [];

  const keys: (keyof typeof queries)[] = finished ? ["finished"] : shown;
  const loading = keys.some((key) => queries[key].isLoading) || (!finished && loose.isLoading);
  const failed = keys.some((key) => queries[key].isError) || (!finished && loose.isError);

  const linkReady = BUCKETS.every((bucket) => queries[bucket].isSuccess);
  const linked = openRoundKey ? BUCKETS.flatMap(rowsOf).find((round) => round.roundKey === openRoundKey) : undefined;
  useEffect(() => {
    if (!openRoundKey || !linkReady) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reacting to a URL param, once; the caller clears it
    if (linked) setOpenSheet({ kind: "round", snapshot: linked });
    onRoundOpened?.();
  }, [openRoundKey, linkReady, linked, onRoundOpened]);

  const categories: FilterCategoryConfig[] = [
    {
      id: "show",
      label: t("showLabel"),
      mode: "single",
      options: (["needs", "upcoming", "finished"] as const).map((value) => ({ value, label: t(`show.${value}`) })),
    },
    { id: "kind", label: tFilters("kindLabel"), mode: "single", options: KINDS.map((value) => ({ value, label: tFilters(`kind.${value}`) })) },
  ];
  const values: Record<string, string[]> = {};
  const shownStatus = status === "all" ? null : (status ?? (lateOnly ? "needs" : null));
  if (shownStatus) values.show = [shownStatus];
  if (kind) values.kind = [kind];

  const day = (ymd: string) => format.dateTime(farmDay(ymd), { day: "numeric", month: "short" });

  function roundRow(round: ProtocolRound) {
    const running = round.status !== "FINISHED";
    return (
      <Row
        key={round.roundKey}
        onClick={() => setOpenSheet({ kind: "round", snapshot: round })}
        title={round.healthPlan.name}
        subtitle={`${tRounds("started", { date: day(round.startDate) })} · ${tRounds("animals", { count: round.animalCount })}`}
        chips={
          <>
            {round.healthPlan.deletedAt ? <Chip variant="destructive">{tCard("deleted")}</Chip> : null}
            {running && round.stepsOverdue > 0 ? <Chip variant="destructive">{tRounds("overdue", { count: round.stepsOverdue })}</Chip> : null}
            {running && round.stepsDueToday > 0 ? <Chip variant="warning">{tRounds("dueToday", { count: round.stepsDueToday })}</Chip> : null}
            {running && round.stepsOverdue === 0 && round.stepsDueToday === 0 && round.nextDueDate ? (
              <span className="text-xs text-foreground">{tRounds("next", { date: day(round.nextDueDate) })}</span>
            ) : null}
            <span className="text-xs text-muted-foreground">{tRounds("stepsDone", { done: round.stepsDone, total: round.stepsTotal })}</span>
          </>
        }
      />
    );
  }

  const sections = keys
    .map((key) => ({ key, rounds: rowsOf(key), steps: looseGroups.filter((group) => bucketOf(group) === key), query: queries[key] }))
    .filter((section) => section.rounds.length > 0 || section.steps.length > 0);

  let body: React.ReactNode;
  if (loading) {
    body = (
      <div className="flex flex-col gap-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-14 w-full rounded-xl" />
        ))}
      </div>
    );
  } else if (failed) {
    body = (
      <ErrorState
        description={t("error")}
        onRetry={() => {
          for (const key of keys) void queries[key].refetch();
          void loose.refetch();
        }}
      />
    );
  } else if (sections.length === 0) {
    body =
      kind || deferredSearch ? (
        <EmptyState title={t("emptyFilteredTitle")} />
      ) : (
        <EmptyState
          title={finished ? t("emptyFinishedTitle") : t("emptyTitle")}
          description={finished ? t("emptyFinishedDescription") : t("emptyDescription")}
          action={
            finished ? undefined : (
              <Button type="button" variant="outline" className="h-11" onClick={onShowPlans}>
                {t("goPlans")}
              </Button>
            )
          }
        />
      );
  } else {
    body = sections.map((section) => (
      <section key={section.key} className="flex flex-col gap-2" aria-label={t(`group.${section.key}`)}>
        <h2 className="text-sm font-semibold text-muted-foreground">{t(`group.${section.key}`)}</h2>
        <ul className="flex flex-col gap-2">
          {section.rounds.map(roundRow)}
          {section.steps.map((group) => (
            <Row
              key={group.key}
              onClick={() => setOpenSheet({ kind: "loose" })}
              title={group.title}
              subtitle={`${t("noCourse")} · ${tRounds("animals", { count: group.tasks.length })}`}
              chips={<span className="text-xs text-foreground">{format.dateTime(new Date(group.dueDateTime), { day: "numeric", month: "short" })}</span>}
            />
          ))}
        </ul>
        {section.query.hasNextPage ? (
          <Button type="button" variant="ghost" className="h-11 self-center" disabled={section.query.isFetchingNextPage} onClick={() => void section.query.fetchNextPage()}>
            {t("more")}
          </Button>
        ) : null}
      </section>
    ));
  }

  const live = openSheet?.kind === "round" ? [...BUCKETS, "finished" as const].flatMap(rowsOf).find((r) => r.roundKey === openSheet.snapshot.roundKey) : undefined;

  return (
    <div className="flex flex-col gap-4">
      <DrilldownFilterBar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder={t("searchPlaceholder")}
        categories={categories}
        filterValues={values}
        onFilterChange={(next) => {
          const nextStatus = (next.show?.[0] as AppliedStatus | undefined) ?? null;
          if (nextStatus !== shownStatus) onStatusChange(nextStatus);
          setKind((next.kind?.[0] as HealthPlanKind | undefined) ?? null);
        }}
        filterTriggerLabel={tFilters("trigger")}
        filterPopoverTitle={tFilters("title")}
      />

      {body}
      {!loading && !finished && loose.data?.meta.hasNextPage ? <p className="text-xs text-warning">{t("looseTruncated")}</p> : null}

      <ProtocolSheet
        target={openSheet === null ? null : openSheet.kind === "loose" ? { kind: "loose" } : { kind: "round", round: live ?? openSheet.snapshot }}
        onOpenChange={(open) => !open && setOpenSheet(null)}
        onApply={setApplying}
        onManageCase={onManageCase}
      />
      <ApplyHealthPlanDialog plan={applying} onOpenChange={(open) => !open && setApplying(undefined)} />
    </div>
  );
}
