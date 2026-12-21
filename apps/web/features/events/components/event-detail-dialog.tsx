"use client"; // read-only details surface: Dialog on desktop, bottom Sheet on a phone

import { useMemo } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ArrowUpRight, CalendarDays, StickyNote, User } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDate, formatNumber } from "@/lib/format";
import type { Locale } from "@/lib/constants/i18n";
import { useMediaQuery } from "@/lib/hooks/use-media-query";
import { Button } from "@rakhal/ui/ui/button";
import { Chip } from "@rakhal/ui/ui/chip";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@rakhal/ui/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@rakhal/ui/ui/sheet";
import { safeText } from "../forms/summary";
import type { FarmEventItem } from "../hooks/use-farm-events";
import { buildDetailFields, humanizeKey, type DetailLabels } from "./event-detail-model";

/** A `YYYY-MM-DD` payload value reads as a day, not an instant. */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Full date + short time, e.g. "9 Jul, 2026, 8:00 AM". */
const WHEN_OPTIONS: Intl.DateTimeFormatOptions = {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
};

const DAY_OPTIONS: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" };

/**
 * Per-event details (owner feedback 2026-12-06: "cant click on any event to see the details").
 * Everything shown is already on the feed item (`api.ts` `FarmEventItem`) — no second request, no
 * invented data: the title, the group chip, the void stamp, the animal, when it happened, who
 * recorded it, the merged `payload` + `detail` as labelled rows, then the notes.
 *
 * A Dialog on the desktop, a bottom Sheet on a phone (≤767px), as everywhere else in this feature.
 */
export function EventDetailDialog({
  item,
  open,
  onOpenChange,
}: {
  item: FarmEventItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const tCommon = useTranslations("common");
  const isPhone = useMediaQuery("(max-width: 767px)");
  if (!item) return null;

  if (isPhone) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="bottom"
          className="flex max-h-[92dvh] flex-col gap-0 overflow-y-auto rounded-t-2xl p-4"
        >
          <SheetHeader className="gap-1.5 text-left">
            <SheetTitle className={cn("pr-8 text-left", item.status === "VOIDED" && "line-through")}>
              <EventTitle item={item} />
            </SheetTitle>
            <EventChips item={item} />
          </SheetHeader>
          <EventDetailBody item={item} />
          <Button type="button" variant="outline" className="mt-4 min-h-11" onClick={() => onOpenChange(false)}>
            {tCommon("close")}
          </Button>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader className="gap-1.5 text-left">
          <DialogTitle className={cn("pr-8 text-left", item.status === "VOIDED" && "line-through")}>
            <EventTitle item={item} />
          </DialogTitle>
          <EventChips item={item} />
        </DialogHeader>
        <EventDetailBody item={item} />
      </DialogContent>
    </Dialog>
  );
}

/** Custom events are titled by what the farmer typed; everything else by the type name. */
function EventTitle({ item }: { item: FarmEventItem }) {
  const tTimeline = useTranslations("events.timeline");
  const customName = item.type === "CUSTOM" ? safeText(item.detail?.name) : null;
  return <>{customName ?? tTimeline(`type.${item.type}`)}</>;
}

function EventChips({ item }: { item: FarmEventItem }) {
  const t = useTranslations("events.hub.detail");
  const tTimeline = useTranslations("events.timeline");
  const locale = useLocale() as Locale;
  const voided = item.status === "VOIDED";
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <Chip variant={GROUP_CHIP[item.group] ?? "muted"}>{tTimeline(`filter.${item.group}`)}</Chip>
      {item.provenance === "HISTORICAL" ? <Chip variant="info">{tTimeline("history")}</Chip> : null}
      {voided ? (
        <Chip variant="destructive">
          {item.voidedAt
            ? t("voidedOn", { date: formatDate(item.voidedAt, locale, DAY_OPTIONS) })
            : tTimeline("voided")}
        </Chip>
      ) : null}
    </div>
  );
}

/** Mirrors `GROUP_CHIP_VARIANT` in `events-hub-view.tsx` (same tokens, so the chip reads alike). */
const GROUP_CHIP: Record<FarmEventItem["group"], "info" | "destructive" | "teal" | "muted"> = {
  REPRODUCTION: "info",
  HEALTH: "destructive",
  GROWTH: "teal",
  MOVEMENT: "muted",
  OTHER: "muted",
};

function EventDetailBody({ item }: { item: FarmEventItem }) {
  const t = useTranslations("events.hub.detail");
  const tTimeline = useTranslations("events.timeline");
  const tFields = useTranslations("events.fields");
  const tOptions = useTranslations("events.options");
  const tCondition = useTranslations("health.reportSickness.conditionValue");
  const locale = useLocale() as Locale;

  const labels: DetailLabels = useMemo(
    () => ({
      field: (key) => (tFields.has(key as never) ? tFields(key as never) : null),
      extra: (key) => (t.has(`fields.${key}` as never) ? t(`fields.${key}` as never) : null),
      option: (group, value) =>
        tOptions.has(`${group}.${value}` as never) ? tOptions(`${group}.${value}` as never) : null,
      condition: (value) => (tCondition.has(value as never) ? tCondition(value as never) : null),
      type: (type) => (tTimeline.has(`type.${type}` as never) ? tTimeline(`type.${type}` as never) : null),
      yes: t("yes"),
      no: t("no"),
      unit: (key) => t(`units.${key}` as never),
      price: (amount) => t("value.price", { amount }),
      number: (value) => formatNumber(value, locale, { maximumFractionDigits: 2 }),
      dateTime: (iso) => formatDate(iso, locale, DATE_ONLY.test(iso) ? DAY_OPTIONS : WHEN_OPTIONS),
      humanize: humanizeKey,
    }),
    [t, tTimeline, tFields, tOptions, tCondition, locale],
  );

  const customName = item.type === "CUSTOM" ? safeText(item.detail?.name) : null;
  const title = customName ?? tTimeline(`type.${item.type}`);
  const fields = buildDetailFields(item.payload, item.detail, labels).filter(
    (field) => field.value !== title,
  );
  const recordedBy = safeText(item.createdBy?.name);
  const animal = `${item.cattle.tagNumber}${item.cattle.name ? ` · ${item.cattle.name}` : ""}`;
  const notes = safeText(item.notes);

  return (
    <div className="flex flex-col gap-4">
      <dl className="flex flex-col divide-y divide-border">
        <DetailRow icon={ArrowUpRight} label={t("animal")}>
          <Link
            href={`/animals/${item.cattleId}`}
            className="inline-flex min-w-0 max-w-full items-center gap-1 text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="break-words text-right">
              {animal}
              {item.cattle.shedName ? ` · ${item.cattle.shedName}` : ""}
            </span>
            <ArrowUpRight className="size-3.5 shrink-0" aria-hidden />
          </Link>
        </DetailRow>
        <DetailRow
          icon={CalendarDays}
          label={t("when")}
          value={formatDate(item.eventAt, locale, WHEN_OPTIONS)}
        />
        {recordedBy ? <DetailRow icon={User} label={t("recordedBy")} value={recordedBy} /> : null}
      </dl>

      <section className="flex flex-col gap-1" aria-label={t("section.details")}>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {t("section.details")}
        </h3>
        {fields.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noDetails")}</p>
        ) : (
          <dl className="flex flex-col divide-y divide-border">
            {fields.map((field) => (
              <DetailRow key={field.key} label={field.label} value={field.value} />
            ))}
          </dl>
        )}
      </section>

      {notes ? (
        <section className="rounded-xl border border-border bg-muted/40 p-3">
          <h3 className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <StickyNote className="size-3.5" aria-hidden />
            {tFields("notes")}
          </h3>
          <p className="whitespace-pre-wrap break-words text-sm text-foreground">{notes}</p>
        </section>
      ) : null}
    </div>
  );
}

/** One "label … value" line. Stacked on a phone, aligned on wider screens; never overflowing. */
function DetailRow({
  label,
  value,
  icon: Icon,
  children,
}: {
  label: string;
  value?: string;
  icon?: LucideIcon;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
      <dt className="flex shrink-0 items-center gap-1.5 text-sm text-muted-foreground">
        {Icon ? <Icon className="size-3.5 shrink-0" aria-hidden /> : null}
        {label}
      </dt>
      <dd className="min-w-0 break-words text-sm font-medium text-foreground sm:text-right">
        {children ?? value}
      </dd>
    </div>
  );
}
