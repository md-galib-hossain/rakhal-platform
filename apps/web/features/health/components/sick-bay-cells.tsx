"use client"; // translated labels; the apply button is a click target

import { useTranslations } from "next-intl";
import { Activity, Clock, ShieldPlus } from "lucide-react";
import { cn } from "@/lib/utils";
import { Can } from "@/lib/auth/permissions";
import { Button } from "@rakhal/ui/ui/button";
import { TruncatedText } from "@rakhal/ui/shared/truncated-text";
import { Chip } from "@rakhal/ui/ui/chip";
import { diagnosisChipVariant } from "../format";
import { dayOfIllness, nextStepStatus, type CaseHold } from "../sick-bay-model";
import type { HealthCaseListItem, HealthCaseStatus, HealthPriority } from "../types";
import { AppliedProtocolChip } from "./applied-protocol-chip";
import { ProgressRing } from "./progress-ring";

/** The cells of a Sick Bay row (RFE-134, EPIC_HEALTH_CENTER D11), shared by the desktop table and the phone cards so
 * both say the same thing the same way. Each cell is a plain piece of a case; layout is the caller's job. */

const PRIORITY_VARIANT: Record<HealthPriority, "muted" | "info" | "warning" | "destructive"> = {
  LOW: "muted",
  MEDIUM: "info",
  HIGH: "warning",
  CRITICAL: "destructive",
};

export function ConditionCell({ item }: { item: HealthCaseListItem }) {
  const t = useTranslations("health.sickBay");
  return (
    <div className="flex w-full min-w-0 flex-col items-start gap-1">
      <Chip variant={diagnosisChipVariant(item.condition ?? item.note)} className="min-w-0 max-w-full overflow-hidden">
        <TruncatedText>{item.condition ? t(`conditionValue.${item.condition}`) : (item.note ?? "—")}</TruncatedText>
      </Chip>
      {item.condition && item.note ? (
        <TruncatedText className="max-w-[220px] text-xs text-muted-foreground">{item.note}</TruncatedText>
      ) : null}
    </div>
  );
}

/** What is next on the case, under it the course it belongs to — or, for a case with no course, the one-tap way to
 * start one. */
export function WorkCell({ item, onApply }: { item: HealthCaseListItem; onApply: (item: HealthCaseListItem) => void }) {
  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      {item.tasks.length > 0 ? <NextStepCell item={item} /> : null}
      <ProtocolCell item={item} onApply={onApply} />
    </div>
  );
}

/** The course with its progress, or the Start course button. */
export function ProtocolCell({ item, onApply }: { item: HealthCaseListItem; onApply: (item: HealthCaseListItem) => void }) {
  const t = useTranslations("health.sickBay");
  if (item.healthPlan) {
    return (
      <div className="flex w-full min-w-0 items-center gap-2">
        <AppliedProtocolChip className="min-w-0" name={item.healthPlan.name} current={item.currentStep} total={item.totalSteps} />
        {item.totalSteps > 0 ? <ProgressRing value={item.progressPercentage} /> : null}
      </div>
    );
  }
  return (
    <Can I="healthcare.update" fallback={<span className="text-sm text-muted-foreground">—</span>}>
      <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => onApply(item)}>
        <ShieldPlus className="size-4" aria-hidden />
        {t("applyProtocol")}
      </Button>
    </Can>
  );
}

/** Next pending step, worded like the reminder notifications ("Today", "In 3 days", "2 days overdue") and red when it
 * is late. */
export function NextStepCell({ item }: { item: HealthCaseListItem }) {
  const t = useTranslations("health.taskHub.card");
  const next = item.tasks[0];
  if (!next) return <span className="text-sm text-muted-foreground">—</span>;
  const { days, tone } = nextStepStatus(next.dueDateTime);
  const label = days === 0 ? t("dueToday") : days === 1 ? t("dueTomorrow") : days > 1 ? t("dueInDays", { days }) : days === -1 ? t("dueYesterday") : t("overdueDays", { days: -days });
  return (
    <div className="flex min-w-0 flex-col">
      <span className={cn("text-sm", tone === "overdue" ? "font-medium text-destructive" : "text-foreground")}>{label}</span>
      <TruncatedText className="text-xs text-muted-foreground">{next.title}</TruncatedText>
    </div>
  );
}

/** How long this case's milk / meat stay held. Without dates, a row that still says it is withholding shows that
 * rather than a dash. */
export function HoldCell({ item, hold }: { item: HealthCaseListItem; hold: CaseHold | undefined }) {
  const t = useTranslations("health.sickBay");
  if (hold) {
    return (
      <div className="flex flex-col items-start gap-1">
        {hold.milk !== null ? (
          <Chip variant="warning" subtle>
            {t("milkLeft", { days: hold.milk })}
          </Chip>
        ) : null}
        {hold.meat !== null ? (
          <Chip variant="warning" subtle>
            {t("meatLeft", { days: hold.meat })}
          </Chip>
        ) : null}
      </div>
    );
  }
  if (item.isSafetyWithholdingActive) {
    return (
      <Chip variant="warning" subtle>
        {t("withholding")}
      </Chip>
    );
  }
  return <span className="text-sm text-muted-foreground">—</span>;
}

export function PriorityChip({ priority }: { priority: HealthPriority }) {
  const t = useTranslations("health.reportSickness.priorityValue");
  return <Chip variant={PRIORITY_VARIANT[priority]}>{t(priority)}</Chip>;
}

export function DayCell({ startDate }: { startDate: string }) {
  const t = useTranslations("health.sickBay");
  return <span className="whitespace-nowrap text-sm text-foreground">{t("dayN", { day: dayOfIllness(startDate) })}</span>;
}

/** Sick Bay case stage (T-20261205-galib-03): ACTIVE is a case that was reported but is still awaiting treatment;
 *  IMPROVING / WORSENING / STABLE mean care is under way. Colour is always paired with an icon AND a word, so the two
 *  stages are distinguishable without colour (light/dark and for colour-vision deficiency). */
export function CaseStatusChip({ status }: { status: HealthCaseStatus }) {
  const t = useTranslations("health.caseStage");
  const tStatus = useTranslations("health.filters.status");
  if (status === "ACTIVE") {
    return (
      <Chip variant="warning" subtle className="gap-1">
        <Clock className="size-3 shrink-0" aria-hidden />
        {t("awaiting")}
      </Chip>
    );
  }
  if (status === "IMPROVING" || status === "WORSENING" || status === "STABLE") {
    return (
      <div className="flex min-w-0 flex-col items-start gap-1">
        <Chip variant="info" subtle className="gap-1">
          <Activity className="size-3 shrink-0" aria-hidden />
          {t("under")}
        </Chip>
        <span className="text-xs text-muted-foreground">{tStatus(status as never)}</span>
      </div>
    );
  }
  return <Chip variant="muted">{t("closed")}</Chip>;
}
