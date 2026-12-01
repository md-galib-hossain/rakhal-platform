import { addDaysLocalIso } from "@/lib/local-date";
import type { TimelineEvent, TimelineEventType } from "@/features/events/timeline-model";

/** Default voluntary waiting period; the per-farm setting is not exposed to the web client yet. */
export const DEFAULT_VWP_DAYS = 60;
const PD_CHECK_AFTER_SERVICE = 35;
const GESTATION_DAYS = 283;
const LACTATION_SPAN = 365;

const REPRO_EVENT_TYPES = new Set<TimelineEventType>([
  "HEAT",
  "BREEDING",
  "PREG_CHECK",
  "CALVING",
  "DRY_OFF",
  "ABORTION",
]);

export type PhaseKey = "calving" | "vwp" | "bred" | "check" | "due";
export interface PhaseMarker {
  key: PhaseKey;
  /** 0–100 position on the bar. */
  pct: number;
  /** Recorded (filled) or projected (hollow). */
  recorded: boolean;
  date: string;
  /** Days from today to `date`: negative = past, 0 = today, positive = ahead. */
  fromToday: number;
  /** Days between this marker and the one it is counted from (VWP length, calving→service, service→check, gestation); null for the calving anchor. */
  gap: number | null;
}
export interface PhaseBar {
  markers: PhaseMarker[];
  /** 0–100 position of today, null when the animal has no calving day to anchor to. */
  todayPct: number | null;
}

export type ReproTimelineNode =
  | {
      kind: "event";
      id: string;
      date: string;
      event: TimelineEvent;
    }
  | {
      kind: "milestone";
      id: string;
      date: string;
      marker: PhaseMarker;
    };

function dayDiff(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

const clamp = (n: number) => Math.max(0, Math.min(100, n));

/**
 * Reproduction phase bar (06 §5): calving, VWP end, bred, PD check, due. A cow is anchored on her last calving day
 * (today minus DIM); a heifer that has never calved is anchored on the service date. Markers whose date is in the past
 * and known are "recorded"; the rest are projected. Returns null when there is nothing to anchor on.
 */
export function buildPhaseBar(input: {
  today: string;
  dim: number | null;
  lastBreeding: string | null;
  expectedCalvingDate: string | null;
  pregnant: boolean;
  vwpDays?: number;
}): PhaseBar | null {
  const { today, dim, lastBreeding, expectedCalvingDate, pregnant } = input;
  const vwp = input.vwpDays ?? DEFAULT_VWP_DAYS;
  const calvingDate = dim != null ? addDaysLocalIso(today, -dim) : null;
  const served = lastBreeding?.slice(0, 10) ?? null;
  const anchor = calvingDate ?? served;
  if (!anchor) return null;
  const bredDate = served && served >= anchor ? served : null;
  const dueDate = pregnant && expectedCalvingDate ? expectedCalvingDate.slice(0, 10) : bredDate ? addDaysLocalIso(bredDate, GESTATION_DAYS) : null;
  const span = Math.max(dueDate ? dayDiff(anchor, dueDate) : LACTATION_SPAN, dayDiff(anchor, today), 1);
  const at = (date: string) => clamp((dayDiff(anchor, date) / span) * 100);

  const markers: PhaseMarker[] = [];
  const ahead = (date: string) => dayDiff(today, date);
  if (calvingDate) {
    markers.push({ key: "calving", pct: 0, recorded: true, date: calvingDate, fromToday: ahead(calvingDate), gap: null });
    const vwpEnd = addDaysLocalIso(calvingDate, vwp);
    markers.push({ key: "vwp", pct: at(vwpEnd), recorded: vwpEnd <= today, date: vwpEnd, fromToday: ahead(vwpEnd), gap: vwp });
  }
  if (bredDate) {
    markers.push({ key: "bred", pct: at(bredDate), recorded: true, date: bredDate, fromToday: ahead(bredDate), gap: calvingDate ? dayDiff(calvingDate, bredDate) : null });
    const check = addDaysLocalIso(bredDate, PD_CHECK_AFTER_SERVICE);
    markers.push({ key: "check", pct: at(check), recorded: pregnant || check <= today, date: check, fromToday: ahead(check), gap: PD_CHECK_AFTER_SERVICE });
  }
  if (dueDate) markers.push({ key: "due", pct: at(dueDate), recorded: false, date: dueDate, fromToday: ahead(dueDate), gap: bredDate ? dayDiff(bredDate, dueDate) : GESTATION_DAYS });
  return { markers, todayPct: calvingDate ? at(today) : null };
}

/**
 * Chronological reproduction timeline (oldest -> newest/upcoming) combining recorded reproduction events with
 * projected/derived phase milestones from `buildPhaseBar`. Voided events are excluded, and `calving`/`bred`/`check`
 * milestones are omitted when already represented by a matching recorded event.
 */
export function buildReproductionTimeline(input: {
  today: string;
  dim: number | null;
  lastBreeding: string | null;
  expectedCalvingDate: string | null;
  pregnant: boolean;
  events: TimelineEvent[];
  vwpDays?: number;
}): ReproTimelineNode[] {
  const { today, dim, lastBreeding, expectedCalvingDate, pregnant, events, vwpDays } = input;
  const served = lastBreeding?.slice(0, 10) ?? null;

  const reproEvents = events.filter(
    (event) => event.status !== "VOIDED" && REPRO_EVENT_TYPES.has(event.type),
  );

  const nodes: ReproTimelineNode[] = reproEvents.map((event) => ({
    kind: "event",
    id: `event:${event.id}`,
    date: event.eventAt.slice(0, 10),
    event,
  }));

  const bar = buildPhaseBar({ today, dim, lastBreeding, expectedCalvingDate, pregnant, vwpDays });
  if (bar) {
    for (const marker of bar.markers) {
      if (
        marker.key === "calving" &&
        reproEvents.some((e) => e.type === "CALVING" && e.eventAt.slice(0, 10) === marker.date)
      ) {
        continue;
      }
      if (
        marker.key === "bred" &&
        reproEvents.some((e) => e.type === "BREEDING" && e.eventAt.slice(0, 10) === marker.date)
      ) {
        continue;
      }
      if (
        marker.key === "check" &&
        served != null &&
        reproEvents.some((e) => e.type === "PREG_CHECK" && e.eventAt.slice(0, 10) >= served)
      ) {
        continue;
      }
      nodes.push({
        kind: "milestone",
        id: `milestone:${marker.key}`,
        date: marker.date,
        marker,
      });
    }
  }

  return nodes.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.kind !== b.kind) return a.kind === "event" ? -1 : 1;
    if (a.kind === "event" && b.kind === "event") {
      if (a.event.eventAt !== b.event.eventAt) return a.event.eventAt.localeCompare(b.event.eventAt);
      return a.event.id.localeCompare(b.event.id);
    }
    if (a.kind === "milestone" && b.kind === "milestone") {
      return a.marker.key.localeCompare(b.marker.key);
    }
    return 0;
  });
}

/**
 * Calvings to show beside the phase bar. The count is its own profile field and can lag the calving date (an animal
 * taken in with a "last calved" date but no count reads 0), so a known calving day counts as at least one: the bar
 * and the header can no longer disagree.
 */
export function calvingsShown(totalCalvings: number | null | undefined, dim: number | null): number {
  return Math.max(totalCalvings ?? 0, dim != null ? 1 : 0);
}

/** Milk figures for the card from the animal's daily records (`recent_milk_records`, any order). */
export function milkFigures(records: { date: string; total_l: number }[], today: string) {
  const sorted = [...records].sort((a, b) => a.date.localeCompare(b.date));
  const weekStart = addDaysLocalIso(today, -6);
  const week = sorted.filter((r) => r.date >= weekStart && r.date <= today);
  return {
    series: sorted.slice(-14).map((r) => r.total_l),
    today: sorted.find((r) => r.date === today)?.total_l ?? null,
    weekTotal: week.reduce((sum, r) => sum + r.total_l, 0),
    hasData: sorted.length > 0,
  };
}

/** Weight change over (at most) the last 30 days; null with fewer than 2 points. */
export function weightTrend(history: { date: string; weight_kg: number }[], today: string) {
  const sorted = [...history].sort((a, b) => a.date.localeCompare(b.date));
  const series = sorted.map((p) => p.weight_kg);
  if (sorted.length < 2) return { series, delta30: null as number | null };
  const last = sorted[sorted.length - 1];
  const from = addDaysLocalIso(today, -30);
  const base = sorted.find((p) => p.date >= from && p !== last) ?? sorted[sorted.length - 2];
  return { series, delta30: Math.round((last.weight_kg - base.weight_kg) * 10) / 10 };
}

/** Which Overview cards apply (06 §5: no reproduction card for bulls, steers and calves). */
export function overviewCards(cattle: { gender: string; animalCategory: string; productionStatus: string | null }) {
  const female = cattle.gender === "FEMALE";
  return {
    reproduction: female && (cattle.animalCategory === "HEIFER" || cattle.animalCategory === "COW"),
    milk: female && (cattle.animalCategory === "COW" || cattle.productionStatus != null),
  };
}
