"use client"; // search, filters and dialogs

import { useDeferredValue, useState } from "react";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@rakhal/ui/ui/button";
import { EmptyState } from "@rakhal/ui/shared/empty-state";
import { ErrorState } from "@rakhal/ui/shared/error-state";
import { Pagination } from "@rakhal/ui/shared/pagination";
import { Skeleton } from "@rakhal/ui/ui/skeleton";
import { DrilldownFilterBar } from "@rakhal/ui/shared/drilldown-filter-bar";
import type { FilterCategoryConfig } from "@rakhal/ui/shared/drilldown-filter-popover";
import { useHealthPlansPagedList } from "../hooks/use-health";
import { HealthPlanCard } from "./health-plan-card";
import { CreateHealthPlanDialog } from "./create-health-plan-dialog";
import { HEALTH_CONDITIONS } from "./report-sickness/condition-chips";
import { ApplyHealthPlanDialog } from "./apply-health-plan-dialog";
import type { HealthCondition, HealthPlanKind, HealthPlanListItem } from "../types";

/**
 * **Plans**: the templates only — search, filter, New plan, edit, delete and Start course. What is running is on the
 * Medicine work tab. Search and filters are applied by the server, so the pager is honest.
 */
export function HealthPlanTab() {
  const t = useTranslations("health.healthPlan");
  const tCondition = useTranslations("health.reportSickness");
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search.trim());
  const [kind, setKind] = useState<HealthPlanKind | null>(null);
  const [condition, setCondition] = useState<HealthCondition | null>(null);
  const list = useHealthPlansPagedList({ search: deferredSearch || undefined, condition: condition ?? undefined, kind: kind ?? undefined });
  const [formOpen, setFormOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<HealthPlanListItem | undefined>(undefined);
  const [applyingPlan, setApplyingPlan] = useState<HealthPlanListItem | undefined>(undefined);
  const filtered = kind !== null || condition !== null || deferredSearch !== "";

  function clearFilters() {
    setKind(null);
    setCondition(null);
    setSearch("");
  }
  function openCreate() {
    setEditingPlan(undefined);
    setFormOpen(true);
  }

  const categories: FilterCategoryConfig[] = [
    {
      id: "kind",
      label: t("filters.kindLabel"),
      mode: "single",
      options: (["TREATMENT", "PREVENTION", "BREEDING"] as const).map((value) => ({ value, label: t(`filters.kind.${value}`) })),
    },
    {
      id: "condition",
      label: t("filters.conditionLabel"),
      mode: "single",
      searchable: true,
      searchPlaceholder: t("searchPlaceholder"),
      options: HEALTH_CONDITIONS.map((value) => ({ value, label: tCondition(`conditionValue.${value}`) })),
    },
  ];
  const values: Record<string, string[]> = {};
  if (kind) values.kind = [kind];
  if (condition) values.condition = [condition];

  let body: React.ReactNode;
  if (list.isLoading) {
    body = (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-[180px] w-full rounded-2xl" />
        ))}
      </div>
    );
  } else if (list.isError) {
    body = <ErrorState description={t("error")} onRetry={() => void list.refetch()} />;
  } else if (list.items.length === 0 && filtered) {
    body = (
      <EmptyState
        title={t("emptyFilteredTitle")}
        description={t("emptyFilteredDescription")}
        action={
          <Button type="button" size="sm" variant="outline" onClick={clearFilters}>
            {t("filters.clear")}
          </Button>
        }
      />
    );
  } else if (list.items.length === 0) {
    body = <EmptyState title={t("emptyTitle")} description={t("emptyDescription")} />;
  } else {
    body = (
      <div className={cn("grid grid-cols-1 gap-4 transition-opacity lg:grid-cols-2", list.isFetching && "opacity-70")}>
        {list.items.map((plan) => (
          <HealthPlanCard
            key={plan.id}
            plan={plan}
            onEdit={(p) => {
              setEditingPlan(p);
              setFormOpen(true);
            }}
            onApply={setApplyingPlan}
          />
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <DrilldownFilterBar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder={t("searchPlaceholder")}
        categories={categories}
        filterValues={values}
        onFilterChange={(next) => {
          setKind((next.kind?.[0] as HealthPlanKind | undefined) ?? null);
          setCondition((next.condition?.[0] as HealthCondition | undefined) ?? null);
        }}
        onClearAllFilters={clearFilters}
        filterTriggerLabel={t("filters.trigger")}
        filterPopoverTitle={t("filters.title")}
        actions={
          <Button type="button" onClick={openCreate} className="h-11 gap-2 rounded-xl px-4 text-sm font-semibold">
            <Plus className="size-4" aria-hidden />
            {t("createNewPlan")}
          </Button>
        }
      />

      {body}

      {list.totalPages > 1 ? (
        <Pagination
          page={list.page}
          totalPages={list.totalPages}
          onPageChange={list.goToPage}
          isFetching={list.isFetching}
          pageSize={list.pageSize}
          onPageSizeChange={list.setPageSize}
        />
      ) : null}

      <CreateHealthPlanDialog open={formOpen} onOpenChange={setFormOpen} plan={editingPlan} />
      <ApplyHealthPlanDialog plan={applyingPlan} onOpenChange={(open) => !open && setApplyingPlan(undefined)} />
    </div>
  );
}
