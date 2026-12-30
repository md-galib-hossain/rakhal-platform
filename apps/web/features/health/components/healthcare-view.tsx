"use client"; // owns the Case Management sheet and the event forms' open state

import { useState } from "react";
import { CaseManagementSheet } from "./case-management-sheet";
import { HealthManagementCenterCard } from "./health-management-center-card";
import { RecordEventLauncher } from "@/features/events/components/record-event-launcher";
import type { EventKey } from "@/features/events/types";
import type { CaseManageTab } from "../types";

/** The Healthcare page: the three tabs, the Case Management sheet and the Sickness / Treatment event forms (RFE-166).
 * Composition root, so a table row and the Report sickness flow open the same case sheet. */
export function HealthcareView() {
  const [manageCase, setManageCase] = useState<{ caseId: string; tab: CaseManageTab } | null>(null);
  const [recordKey, setRecordKey] = useState<EventKey | null>(null);

  return (
    <>
      <HealthManagementCenterCard
        onManageCase={(caseId) => setManageCase({ caseId, tab: "overview" })}
        onReportSickness={() => setRecordKey("ILLNESS")}
        onRecordTreatment={() => setRecordKey("TREATMENT")}
      />

      <CaseManagementSheet
        caseId={manageCase?.caseId ?? null}
        initialTab={manageCase?.tab}
        onOpenChange={(open) => {
          if (!open) setManageCase(null);
        }}
      />
      <RecordEventLauncher eventKey={recordKey} onClose={() => setRecordKey(null)} />
    </>
  );
}
