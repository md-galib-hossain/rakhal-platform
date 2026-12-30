"use client"; // URL-synced filters and sheets

import { useState } from "react";
import { useTranslations } from "next-intl";
import { parseAsString, parseAsStringEnum, useQueryState } from "nuqs";
import { AlertTriangle, History, Stethoscope, Syringe } from "lucide-react";
import { Button } from "@rakhal/ui/ui/button";
import { Pagination } from "@rakhal/ui/shared/pagination";
import { DEFAULT_PAGE_SIZE } from "@/lib/hooks/use-cursor-pager";
import { useHealthSummary, useOpenCasesAll } from "../hooks/use-health";
import { SICK_BAY_VIEWS, type HealthCaseStatus, type HealthPriority, type SickBayView } from "../types";
import { HistoryFilterBar, SickFilterBar } from "./health-filter-bar";
import { HeldAnimalsSheet } from "./held-animals-sheet";
import { SickBayTable } from "./sick-bay-table";
import { SideSheet } from "./side-sheet";
import { TreatmentHistorySection } from "./treatment-history-table";

const VIEW_KEYS = SICK_BAY_VIEWS as unknown as [SickBayView, ...SickBayView[]];
const STAGES = ["all", "awaiting", "under"] as const;
type CaseStage = (typeof STAGES)[number];
const UNDER_TREATMENT_STATUSES: HealthCaseStatus[] = ["IMPROVING", "WORSENING", "STABLE"];

/**
 * **Sick animals**: the milk / meat warning, one toolbar and one list of open cases. Held animals and treatment history
 * are sheets (`?bay=withheld` / `?bay=history`, so old links still land on them).
 * `GET /health/sick-bay` takes a single `status`, so "Under treatment" (three statuses) is grouped here.
 */
export function TreatmentsTab({
  onManageCase,
  onReportSickness,
  onRecordTreatment,
}: {
  onManageCase: (caseId: string) => void;
  onReportSickness: () => void;
  onRecordTreatment: () => void;
}) {
  const t = useTranslations("health.sick");
  const tStage = useTranslations("health.caseStage");
  const tCenter = useTranslations("health.managementCenter");
  const summary = useHealthSummary();
  const [bay, setBay] = useQueryState("bay", parseAsStringEnum<SickBayView>(VIEW_KEYS).withDefault("cases"));
  const [withdrawalStatus, setWithdrawalStatus] = useQueryState("withdrawalStatus", parseAsString);
  const [stageParam, setStage] = useQueryState("stage", parseAsStringEnum<CaseStage>([...STAGES]));
  const [caseStatus, setCaseStatus] = useQueryState("caseStatus", parseAsString);
  const [search] = useQueryState("q", parseAsString.withDefault(""));
  const [condition] = useQueryState("condition", parseAsString);
  const [priority] = useQueryState("priority", parseAsString);
  const [shed] = useQueryState("shed", parseAsString);
  const [historySearch, setHistorySearch] = useState("");

  const cases = useOpenCasesAll({
    search: search || undefined,
    diagnosis: condition || undefined,
    priority: (priority as HealthPriority) || undefined,
    shed: shed || undefined,
  });
  const allItems = cases.data?.items ?? [];

  // A legacy `?caseStatus=` link is still honoured; an explicit `?stage=` wins.
  const legacy = (caseStatus ?? "").split(",").filter(Boolean) as HealthCaseStatus[];
  const stage: CaseStage =
    stageParam && stageParam !== "all"
      ? stageParam
      : legacy.length === 1 && legacy[0] === "ACTIVE"
        ? "awaiting"
        : legacy.length === 3 && UNDER_TREATMENT_STATUSES.every((s) => legacy.includes(s))
          ? "under"
          : "all";
  const selected: HealthCaseStatus[] | null =
    stage === "awaiting" ? ["ACTIVE"] : stage === "under" ? UNDER_TREATMENT_STATUSES : legacy.length ? legacy : null;
  const rows = selected ? allItems.filter((item) => selected.includes(item.status)) : allItems;

  // Back to page 1 whenever the filters change ("state during render", as in useCursorPager).
  const filterKey = `${stage}|${caseStatus}|${condition}|${priority}|${shed}|${search}`;
  const [pager, setPager] = useState({ key: filterKey, page: 1, pageSize: DEFAULT_PAGE_SIZE });
  if (pager.key !== filterKey) setPager({ key: filterKey, page: 1, pageSize: pager.pageSize });
  const totalPages = Math.max(Math.ceil(rows.length / pager.pageSize), 1);
  const page = Math.min(pager.page, totalPages);
  const pageItems = rows.slice((page - 1) * pager.pageSize, page * pager.pageSize);

  const held = summary.data?.withholding.animals ?? 0;

  return (
    <div className="flex flex-col gap-3">
      {held > 0 ? (
        <div role="status" className="flex items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning-tint px-3 py-1.5">
          <p className="flex min-w-0 items-center gap-2 text-sm font-semibold text-foreground">
            <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden />
            {t("holdWarning", { count: held })}
          </p>
          <Button type="button" variant="ghost" className="h-11 shrink-0" onClick={() => void setBay("withheld")}>
            {t("see")}
          </Button>
        </div>
      ) : null}

      <SickFilterBar
        stage={stage}
        onStageChange={(next) => {
          void setStage(next as CaseStage | null);
          if (caseStatus) void setCaseStatus(null); // one source of truth in the URL
        }}
        onShowHeld={() => void setBay("withheld")}
        actions={
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            <Button type="button" variant="ghost" className="h-11 gap-2 rounded-xl" onClick={() => void setBay("history")}>
              <History className="size-4" aria-hidden />
              {t("history")}
            </Button>
            <Button type="button" variant="outline" className="h-11 gap-2 rounded-xl" onClick={onRecordTreatment}>
              <Syringe className="size-4" aria-hidden />
              {tCenter("recordTreatment")}
            </Button>
            <Button type="button" className="h-11 gap-2 rounded-xl font-semibold" onClick={onReportSickness}>
              <Stethoscope className="size-4" aria-hidden />
              {tCenter("reportSickness")}
            </Button>
          </div>
        }
      />

      {cases.data?.truncated ? (
        <p role="status" className="rounded-lg border border-warning/40 bg-warning-tint p-2 text-xs text-warning">
          {tStage("truncated")}
        </p>
      ) : null}

      <SickBayTable items={pageItems} isLoading={cases.isLoading} isError={cases.isError} onRetry={cases.refetch} onManageCase={onManageCase} />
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

      <HeldAnimalsSheet
        open={bay === "withheld"}
        initialAll={withdrawalStatus === "all"}
        onClose={() => {
          void setBay(null);
          void setWithdrawalStatus(null);
        }}
      />
      <SideSheet open={bay === "history"} onClose={() => void setBay(null)} title={t("history")} wide>
        <div className="flex flex-col gap-3">
          <HistoryFilterBar search={historySearch} onSearchChange={setHistorySearch} />
          <TreatmentHistorySection search={historySearch} />
        </div>
      </SideSheet>
    </div>
  );
}
