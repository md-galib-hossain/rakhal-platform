"use client"; // dialog for inspecting a recorded reproduction event from the overview timeline

import { useFormatter, useTranslations } from "next-intl";
import { Button } from "@rakhal/ui/ui/button";
import { Chip } from "@rakhal/ui/ui/chip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@rakhal/ui/ui/dialog";
import { DateText } from "@/components/shared/date-text";
import { useRecorderNames } from "@/features/events/components/timeline/use-recorder-names";
import { formatEventSummary, safeText } from "@/features/events/forms/summary";
import type { TimelineEvent } from "@/features/events/timeline-model";

interface DetailRow {
  label: string;
  value: string;
}

function num(value: unknown): number | null {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

function buildDetailRows(
  event: TimelineEvent,
  tField: (key: string) => string,
  tSummary: (key: string, values?: Record<string, string | number>) => string,
  option: (group: string, value: unknown) => string | null,
  formatDate: (iso: string) => string,
): DetailRow[] {
  const detail = event.detail ?? {};
  const rows: DetailRow[] = [];
  const push = (key: string, value: string | null | undefined) => {
    if (value) rows.push({ label: tField(key), value });
  };

  switch (event.type) {
    case "HEAT": {
      const signs = [
        detail.standingHeat === true && tSummary("heat.standing"),
        detail.mucusDischarge === true && tSummary("heat.mucus"),
        detail.mountingBehavior === true && tSummary("heat.mounting"),
        detail.restlessness === true && tSummary("heat.restless"),
      ].filter((s): s is string => Boolean(s));
      if (signs.length > 0) push("signs", signs.join(", "));
      push("detectionMethod", option("detectionMethod", detail.detectionMethod));
      break;
    }
    case "BREEDING": {
      push("breedingMethod", option("breedingMethod", detail.breedingMethod));
      push("sire", safeText(detail.sireNameOrCode));
      push("semenSource", option("semenSource", detail.semenSource));
      push("inseminator", safeText(detail.inseminator));
      const cost = num(detail.serviceCost);
      if (cost !== null) push("serviceCost", tSummary("price", { amount: cost }));
      push("paymentMethod", option("paymentMethod", detail.paymentMethod));
      break;
    }
    case "PREG_CHECK": {
      push("result", option("result", detail.result));
      push("diagnosisMethod", option("diagnosisMethod", detail.diagnosisMethod));
      const day = num(detail.gestationDay);
      if (day !== null) push("gestationDay", String(day));
      const months = num(detail.monthsPregnant);
      if (months !== null) push("monthsPregnant", String(months));
      if (typeof detail.expectedCalvingDate === "string" && detail.expectedCalvingDate.trim() !== "") {
        push("expectedCalvingDate", formatDate(detail.expectedCalvingDate));
      }
      break;
    }
    case "CALVING": {
      push("calvingEase", option("calvingEase", detail.calvingEase));
      const count = num(detail.calfCount);
      if (count !== null) push("calfCount", String(count));
      push("calfGender", option("calfGender", detail.calfGender));
      push("calfTag", safeText(detail.calfTagNumber));
      const weight = num(detail.birthWeight);
      if (weight !== null) push("birthWeight", tSummary("weight", { kg: weight }));
      break;
    }
    case "ABORTION": {
      const day = num(detail.gestationDay);
      if (day !== null) push("gestationDay", String(day));
      push("suspectedCause", safeText(detail.suspectedCause));
      break;
    }
    case "DRY_OFF": {
      push("reason", option("reason", detail.reason));
      break;
    }
    default:
      break;
  }

  return rows;
}

export function ReproEventDetailDialog({
  event,
  open,
  onOpenChange,
  onView,
}: {
  event: TimelineEvent | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onView?: () => void;
}) {
  const tTimeline = useTranslations("events.timeline");
  const tSummary = useTranslations("events.timeline.summary");
  const tOptions = useTranslations("events.options");
  const tCondition = useTranslations("health.reportSickness.conditionValue");
  const tDetail = useTranslations("events.workspace.overview.repro.detail");
  const format = useFormatter();
  const recorderName = useRecorderNames();

  if (!event) return null;

  const option = (group: string, value: unknown) =>
    typeof value === "string" && tOptions.has(`${group}.${value}` as never)
      ? tOptions(`${group}.${value}` as never)
      : null;

  const summary = formatEventSummary(event, {
    t: (key, values) => tSummary(key as never, values as never),
    option,
    condition: (value) =>
      typeof value === "string" && tCondition.has(value as never) ? tCondition(value as never) : null,
  });

  const rows = buildDetailRows(
    event,
    (key) => tDetail(`fields.${key}` as never),
    (key, values) => tSummary(key as never, values as never),
    option,
    (iso) => format.dateTime(new Date(`${iso.slice(0, 10)}T00:00:00`), { dateStyle: "medium" }),
  );

  const actor = safeText(recorderName(event.recordedById));
  const warnings = Array.isArray(event.findings) ? event.findings.length : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle>{tTimeline(`type.${event.type}` as never)}</DialogTitle>
            {event.provenance === "HISTORICAL" ? <Chip variant="info">{tTimeline("history")}</Chip> : null}
            {warnings > 0 ? (
              <Chip variant="warning" title={tTimeline("warningHint")}>
                {tTimeline("warning")}
              </Chip>
            ) : null}
          </div>
          <DialogDescription>
            <DateText date={event.eventAt} options={{ dateStyle: "medium", timeStyle: "short" }} />
            {summary ? ` · ${summary}` : ""}
          </DialogDescription>
        </DialogHeader>

        {rows.length > 0 || actor ? (
          <dl className="grid grid-cols-1 gap-2 rounded-lg border border-border bg-muted/30 p-3 text-sm sm:grid-cols-2">
            {rows.map((row) => (
              <div key={row.label} className="min-w-0">
                <dt className="text-xs font-medium text-muted-foreground">{row.label}</dt>
                <dd className="break-words font-medium text-foreground">{row.value}</dd>
              </div>
            ))}
            {actor ? (
              <div className="min-w-0">
                <dt className="text-xs font-medium text-muted-foreground">{tDetail("recordedBy")}</dt>
                <dd className="break-words font-medium text-foreground">{actor}</dd>
              </div>
            ) : null}
          </dl>
        ) : null}

        {event.notes ? (
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">{tDetail("notes")}</p>
            <p className="whitespace-pre-wrap break-words rounded-lg border border-border bg-background p-3 text-sm text-foreground">
              {event.notes}
            </p>
          </div>
        ) : null}

        <DialogFooter>
          <Button type="button" variant="outline" className="h-11" onClick={() => onOpenChange(false)}>
            {tDetail("close")}
          </Button>
          {onView ? (
            <Button
              type="button"
              className="h-11"
              onClick={() => {
                onOpenChange(false);
                onView();
              }}
            >
              {tDetail("viewInTimeline")}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
