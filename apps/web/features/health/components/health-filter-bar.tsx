"use client"; // URL-synced search and filters

import { useTranslations } from "next-intl";
import { parseAsString, useQueryState } from "nuqs";
import { DrilldownFilterBar } from "@rakhal/ui/shared/drilldown-filter-bar";
import type { FilterCategoryConfig } from "@rakhal/ui/shared/drilldown-filter-popover";
import { useSheds } from "@/features/cattle/hooks/use-cattle";

const CONDITIONS = ["MASTITIS", "LAMENESS", "METRITIS", "KETOSIS", "MILK_FEVER", "FEVER", "INJURY", "OTHER"] as const;
const PRIORITIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const;
const ROUTES = ["IM", "IV", "SC", "ORAL", "TOPICAL", "OTHER"] as const;

/** Sick animals: one search box and one Filter. "Milk / meat hold" opens the held animals, so they stay reachable when
 * the warning line is hidden. `?stage=` / `?condition=` / `?priority=` / `?shed=` / `?q=` live in the URL. */
export function SickFilterBar({
  stage,
  onStageChange,
  onShowHeld,
  actions,
}: {
  stage: string;
  onStageChange: (stage: string | null) => void;
  onShowHeld: () => void;
  actions: React.ReactNode;
}) {
  const t = useTranslations("health.filters");
  const tSick = useTranslations("health.sick");
  const sheds = useSheds();
  const [search, setSearch] = useQueryState("q", parseAsString.withDefault(""));
  const [condition, setCondition] = useQueryState("condition", parseAsString);
  const [priority, setPriority] = useQueryState("priority", parseAsString);
  const [shed, setShed] = useQueryState("shed", parseAsString);

  const categories: FilterCategoryConfig[] = [
    {
      id: "stage",
      label: tSick("stageLabel"),
      mode: "single",
      options: [
        { value: "awaiting", label: tSick("awaiting") },
        { value: "under", label: tSick("under") },
      ],
    },
    { id: "condition", label: t("categories.condition"), mode: "multi", options: CONDITIONS.map((value) => ({ value, label: t(`condition.${value}`) })) },
    { id: "priority", label: t("categories.priority"), mode: "single", options: PRIORITIES.map((value) => ({ value, label: t(`priority.${value}`) })) },
    {
      id: "shed",
      label: t("categories.shed"),
      mode: "single",
      searchable: true,
      searchPlaceholder: t("searchPlaceholder"),
      options: (sheds.data?.items ?? []).map((s) => ({ value: s.name, label: s.name })),
    },
    { id: "hold", label: tSick("holdLabel"), mode: "single", options: [{ value: "held", label: tSick("showHeld") }] },
  ];

  const values: Record<string, string[]> = {};
  if (stage !== "all") values.stage = [stage];
  if (condition) values.condition = condition.split(",").filter(Boolean);
  if (priority) values.priority = [priority];
  if (shed) values.shed = [shed];

  return (
    <DrilldownFilterBar
      search={search}
      onSearchChange={(q) => void setSearch(q || null)}
      searchPlaceholder={tSick("searchPlaceholder")}
      categories={categories}
      filterValues={values}
      onFilterChange={(next) => {
        if (next.hold?.length) onShowHeld();
        if ((next.stage?.[0] ?? "all") !== stage) onStageChange(next.stage?.[0] ?? null);
        void setCondition(next.condition?.length ? next.condition.join(",") : null);
        void setPriority(next.priority?.[0] ?? null);
        void setShed(next.shed?.[0] ?? null);
      }}
      filterTriggerLabel={t("trigger")}
      filterPopoverTitle={t("title")}
      actions={actions}
    />
  );
}

/** Treatment history: care type and route (`?careType=` / `?route=`). */
export function HistoryFilterBar({ search, onSearchChange }: { search: string; onSearchChange: (search: string) => void }) {
  const t = useTranslations("health.filters");
  const tSick = useTranslations("health.sick");
  const [careType, setCareType] = useQueryState("careType", parseAsString);
  const [route, setRoute] = useQueryState("route", parseAsString);

  const categories: FilterCategoryConfig[] = [
    { id: "careType", label: t("categories.careType"), mode: "single", options: (["PREVENTIVE", "CURATIVE"] as const).map((value) => ({ value, label: t(`careType.${value}`) })) },
    { id: "route", label: t("categories.route"), mode: "multi", options: ROUTES.map((value) => ({ value, label: t(`route.${value}`) })) },
  ];
  const values: Record<string, string[]> = {};
  if (careType) values.careType = [careType];
  if (route) values.route = route.split(",").filter(Boolean);

  return (
    <DrilldownFilterBar
      search={search}
      onSearchChange={onSearchChange}
      searchPlaceholder={tSick("searchPlaceholder")}
      categories={categories}
      filterValues={values}
      onFilterChange={(next) => {
        void setCareType(next.careType?.[0] ?? null);
        void setRoute(next.route?.length ? next.route.join(",") : null);
      }}
      filterTriggerLabel={t("trigger")}
      filterPopoverTitle={t("title")}
    />
  );
}
