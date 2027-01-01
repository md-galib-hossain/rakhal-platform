"use client"; // URL-synced tab and sheets

import { useTranslations } from "next-intl";
import { useQueryState } from "nuqs";
import { Tabs, TabsList, TabsTrigger } from "@rakhal/ui/ui/tabs";
import { useHealthSummary } from "../hooks/use-health";
import { HEALTH_MANAGEMENT_TABS, type HealthManagementTab } from "../types";
import { parseAppliedStatus } from "../round-model";
import { HealthCards } from "./health-cards";
import { HerdHealthSheet } from "./herd-health-sheet";
import { HealthPlanTab } from "./health-plan-tab";
import { MedicineWorkTab } from "./medicine-work-tab";
import { TreatmentsTab } from "./treatments-tab";

/** `?healthTab=` -> a tab. Old links keep landing on the same work: `schedule` (old reminders) is Medicine work,
 * `insights` is now the Herd health sheet over Sick animals, `sickBay` (dashboard) is Sick animals. */
export function parseHealthTab(value: string | null): HealthManagementTab | null {
  if (value === "schedule") return "protocols";
  if (value === "insights" || value === "sickBay") return "treatments";
  return (HEALTH_MANAGEMENT_TABS as readonly string[]).includes(value ?? "") ? (value as HealthManagementTab) : null;
}

export function HealthManagementCenterCard({
  onManageCase,
  onReportSickness,
  onRecordTreatment,
}: {
  onManageCase: (caseId: string) => void;
  onReportSickness: () => void;
  onRecordTreatment: () => void;
}) {
  const t = useTranslations("health.page");
  const summary = useHealthSummary();
  const [rawTab, setTab] = useQueryState("healthTab");
  // `?round=<roundKey>` opens that course's sheet once, then is cleared. `?status=` is the Medicine work filter.
  const [roundKey, setRoundKey] = useQueryState("round");
  const [statusParam, setStatusParam] = useQueryState("status");
  const [bucketParam, setBucketParam] = useQueryState("bucket");
  const [, setBay] = useQueryState("bay");
  const tab = parseHealthTab(rawTab) ?? (roundKey || statusParam ? "protocols" : "treatments");

  const badges: Record<HealthManagementTab, number> = {
    treatments: summary.data?.sick.animals ?? 0,
    protocols: (summary.data?.work.late ?? 0) + (summary.data?.work.today ?? 0),
    plans: 0,
  };

  return (
    <div className="flex flex-col gap-4">
      <HealthCards
        summary={summary.data}
        onHealthy={() => void setTab("insights")}
        onSick={() => {
          void setBay(null);
          void setTab("treatments");
        }}
        onDue={() => void setTab("protocols")}
        onHeld={() => {
          void setTab("treatments");
          void setBay("withheld");
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs value={tab} onValueChange={(v) => void setTab(v)} className="max-w-full">
          <TabsList aria-label={t("tabsLabel")} className="max-w-full overflow-x-auto">
            {HEALTH_MANAGEMENT_TABS.map((key) => (
              <TabsTrigger key={key} value={key} className="px-2 sm:px-3">
                {t(`tabs.${key}`)}
                {badges[key] > 0 ? (
                  <span className="ml-1.5 min-w-4.5 rounded-full bg-destructive-tint px-1 text-center text-[0.7rem] font-bold leading-4 text-destructive">
                    {badges[key]}
                  </span>
                ) : null}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      {tab === "treatments" ? (
        <TreatmentsTab onManageCase={onManageCase} onReportSickness={onReportSickness} onRecordTreatment={onRecordTreatment} />
      ) : tab === "protocols" ? (
        <MedicineWorkTab
          onManageCase={onManageCase}
          openRoundKey={roundKey}
          onRoundOpened={() => void setRoundKey(null)}
          status={parseAppliedStatus(statusParam)}
          lateOnly={bucketParam === "overdue"}
          onStatusChange={(next) => {
            void setStatusParam(next);
            void setBucketParam(null);
          }}
          onShowPlans={() => void setTab("plans")}
        />
      ) : (
        <HealthPlanTab />
      )}

      <HerdHealthSheet open={rawTab === "insights"} onClose={() => void setTab(null)} />
    </div>
  );
}
