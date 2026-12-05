"use client"; // URL-synced view switch

import { useState } from "react";
import { useTranslations } from "next-intl";
import { parseAsString, parseAsStringEnum, useQueryState } from "nuqs";
import { cn } from "@/lib/utils";
import { DEFAULT_PAGE_SIZE } from "@/lib/hooks/use-cursor-pager";
import { Tabs, TabsList, TabsTrigger } from "@rakhal/ui/ui/tabs";
import { Pagination } from "@rakhal/ui/shared/pagination";
import { SickBayTable } from "./sick-bay-table";
import { SafetyWithdrawalSection } from "./safety-withdrawal-tab";
import { TreatmentHistorySection } from "./treatment-history-table";
import { useHealthDashboard, useOpenCasesAll } from "../hooks/use-health";
import { SICK_BAY_VIEWS, type HealthCaseStatus, type HealthPriority, type SickBayView } from "../types";

const VIEW_KEYS = SICK_BAY_VIEWS as unknown as [SickBayView, ...SickBayView[]];
const STAGE_KEYS = ["all", "awaiting", "under"] as const;
type CaseStage = (typeof STAGE_KEYS)[number];
const STAGE_VALUES = STAGE_KEYS as unknown as [CaseStage, ...CaseStage[]];
const UNDER_TREATMENT_STATUSES: HealthCaseStatus[] = ["IMPROVING", "WORSENING", "STABLE"];

/**
 * "Sick Bay" tab (key `treatments`, RFE-107; relabelled and reshaped by RFE-141). It used to stack three tables — Sick
 * Bay, Preventive Rounds, Safety Withdrawals — which made the page long and hid the second and third below the fold.
 * Now ONE list is on screen at a time, picked by a switch that lives in the URL (`?bay=`, never `?view=` - that is the animal-details modal's), and every list pages:
 *   - `cases`    — a neutral overview of every open case (reported-but-untreated AND under treatment), with a Status
 *                  column that tells the two apart; "Under treatment" is an explicit `?stage=` choice, not the default,
 *   - `withheld` — animals whose milk/meat is withheld (safety withdrawals, incl. ones whose case is already closed),
 * (RFE-143 removed the third view, preventive rounds: each is now listed under its protocol, in the Protocols tab's sheet.)
 * The two pill counts come from the dashboard's server counts (already cached by the stat strip), never from the size
 * of the page on screen.
 */
export function TreatmentsTab({
  search,
  onManageCase,
  hideScopeSwitcher = false,
}: {
  search: string;
  onManageCase: (caseId: string) => void;
  hideScopeSwitcher?: boolean;
}) {
  const t = useTranslations("health.treatments");
  const [view, setView] = useQueryState("bay", parseAsStringEnum<SickBayView>(VIEW_KEYS).withDefault("cases"));
  const dashboard = useHealthDashboard();
  const counts: Partial<Record<SickBayView, number>> = {
    cases: dashboard.data?.sickBayCount,
    withheld: dashboard.data?.safetyWithdrawalCount,
  };

  const [withdrawalStatus, setWithdrawalStatus] = useQueryState("withdrawalStatus", parseAsString);

  return (
    <div className="flex flex-col gap-4">
      {!hideScopeSwitcher && (
        <Tabs value={view} onValueChange={(v) => void setView(v as SickBayView)}>
          <TabsList aria-label={t("viewLabel")}>
            {SICK_BAY_VIEWS.map((key) => (
              <TabsTrigger key={key} value={key}>
                {t(`views.${key}`)}
                {counts[key] !== undefined ? (
                  <span
                    className={cn(
                      "ml-1.5 min-w-4.5 rounded-full px-1 text-center text-[0.7rem] font-bold leading-4",
                      view === key ? "bg-primary/15 text-primary" : "bg-background/60 text-muted-foreground",
                    )}
                  >
                    {counts[key]}
                  </span>
                ) : null}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}

      {view === "cases" ? (
        <CasesView search={search} onManageCase={onManageCase} />
      ) : view === "history" ? (
        <TreatmentHistorySection search={search} />
      ) : (
        <SafetyWithdrawalSection
          hideFilterSwitch={hideScopeSwitcher}
          filter={withdrawalStatus === "all" ? "all" : "withholding"}
          onFilterChange={(f) => void setWithdrawalStatus(f === "withholding" ? null : f)}
        />
      )}
    </div>
  );
}

/** The neutral "All cases" overview. `GET /health/sick-bay` accepts only a single `status` enum, so the three
 *  in-treatment statuses cannot be fetched as one server filter; `useOpenCasesAll` reads the full (capped) open-case
 *  set and the stage filter groups it here, with honest client-side pagination. */
function CasesView({ search, onManageCase }: { search: string; onManageCase: (caseId: string) => void }) {
  const t = useTranslations("health.caseStage");
  const [stage, setStage] = useQueryState("stage", parseAsStringEnum<CaseStage>(STAGE_VALUES).withDefault("all"));
  const [caseStatus, setCaseStatus] = useQueryState("caseStatus", parseAsString);
  const [condition] = useQueryState("condition", parseAsString);
  const [priority] = useQueryState("priority", parseAsString);
  const [shed] = useQueryState("shed", parseAsString);

  const cases = useOpenCasesAll({
    search: search || undefined,
    diagnosis: condition || undefined,
    priority: (priority as HealthPriority) || undefined,
    shed: shed || undefined,
  });
  const allItems = cases.data?.items ?? [];

  // A legacy `?caseStatus=` link is still honoured: with "all" selected it narrows the overview to exactly those
  // statuses (and ACTIVE / the three in-treatment statuses light up the matching stage) instead of being ignored or
  // sent to the single-enum server as a broken comma-joined value. An explicit `?stage=` always wins.
  const legacy = (caseStatus ?? "").split(",").filter(Boolean) as HealthCaseStatus[];
  const shownStage: CaseStage =
    stage !== "all"
      ? stage
      : legacy.length === 1 && legacy[0] === "ACTIVE"
        ? "awaiting"
        : legacy.length === 3 && UNDER_TREATMENT_STATUSES.every((s) => legacy.includes(s))
          ? "under"
          : "all";
  const selected: HealthCaseStatus[] | null =
    shownStage === "awaiting"
      ? ["ACTIVE"]
      : shownStage === "under"
        ? UNDER_TREATMENT_STATUSES
        : legacy.length
          ? legacy
          : null;
  const rows = selected ? allItems.filter((item) => selected.includes(item.status)) : allItems;

  // Reset to page 1 whenever the filter set changes (the same "state during render" pattern as useCursorPager).
  const filterKey = `${stage}|${caseStatus}|${condition}|${priority}|${shed}|${search}`;
  const [pager, setPager] = useState({ key: filterKey, page: 1, pageSize: DEFAULT_PAGE_SIZE });
  if (pager.key !== filterKey) setPager({ key: filterKey, page: 1, pageSize: pager.pageSize });
  const totalPages = Math.max(Math.ceil(rows.length / pager.pageSize), 1);
  const page = Math.min(pager.page, totalPages);
  const pageItems = rows.slice((page - 1) * pager.pageSize, page * pager.pageSize);

  function chooseStage(next: CaseStage) {
    void setStage(next);
    if (caseStatus) void setCaseStatus(null); // one source of truth in the URL
  }

  return (
    <div className="flex flex-col gap-4">
      {/* The explicit, always-visible choice: "Under treatment" is something the user picks, never the implied
          landing view. Radios (not tabs) so this reads as a filter on the case list, not a second view switcher. */}
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium text-foreground">{t("label")}</p>
        <div role="radiogroup" aria-label={t("label")} className="flex flex-wrap gap-2">
          {STAGE_KEYS.map((key) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={shownStage === key}
              onClick={() => chooseStage(key)}
              className={cn(
                "min-h-11 rounded-lg border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                shownStage === key
                  ? "border-primary bg-primary/10 font-semibold text-primary"
                  : "border-border text-foreground hover:bg-muted",
              )}
            >
              {t(key as never)}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{t("hint")}</p>
      </div>

      {cases.data?.truncated ? (
        <p role="status" className="rounded-lg border border-warning/40 bg-warning-tint p-2 text-xs text-warning">
          {t("truncated")}
        </p>
      ) : null}

      <SickBayTable
        items={pageItems}
        isLoading={cases.isLoading}
        isError={cases.isError}
        onRetry={cases.refetch}
        onManageCase={onManageCase}
      />
      {totalPages > 1 ? (
        <Pagination
          page={page}
          totalPages={totalPages}
          onPageChange={(next) => setPager((s) => ({ ...s, page: next }))}
          isFetching={cases.isFetching}
          pageSize={pager.pageSize}
          onPageSizeChange={(size) => setPager((s) => ({ ...s, page: 1, pageSize: size }))}
        />
      ) : null}
    </div>
  );
}
