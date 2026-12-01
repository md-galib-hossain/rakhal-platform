import { describe, expect, it } from "vitest";
import type { TimelineEvent } from "@/features/events/timeline-model";
import { buildPhaseBar, buildReproductionTimeline, calvingsShown, milkFigures, overviewCards, weightTrend } from "./overview-model";

const today = "2026-11-01";

function makeEvent(overrides: Partial<TimelineEvent> & Pick<TimelineEvent, "id" | "type" | "eventAt">): TimelineEvent {
  return {
    provenance: "RECORDED",
    status: "ACTIVE",
    notes: null,
    findings: null,
    batchId: null,
    sourceEventId: null,
    detail: null,
    ...overrides,
  };
}

describe("buildPhaseBar", () => {
  it("returns null with nothing to anchor on", () => {
    expect(buildPhaseBar({ today, dim: null, lastBreeding: null, expectedCalvingDate: null, pregnant: false })).toBeNull();
  });
  it("open cow past the VWP: calving + VWP only, today after VWP", () => {
    const bar = buildPhaseBar({ today, dim: 143, lastBreeding: null, expectedCalvingDate: null, pregnant: false })!;
    expect(bar.markers.map((m) => m.key)).toEqual(["calving", "vwp"]);
    expect(bar.markers[1].recorded).toBe(true);
    expect(bar.todayPct!).toBeGreaterThan(bar.markers[1].pct);
  });
  it("pregnant cow: all five markers, due projected, check recorded, all inside the bar", () => {
    const bar = buildPhaseBar({ today, dim: 100, lastBreeding: "2026-09-01", expectedCalvingDate: "2027-06-11", pregnant: true })!;
    expect(bar.markers.map((m) => m.key)).toEqual(["calving", "vwp", "bred", "check", "due"]);
    expect(bar.markers.find((m) => m.key === "due")!.recorded).toBe(false);
    expect(bar.markers.find((m) => m.key === "check")!.recorded).toBe(true);
    expect(bar.markers.every((m) => m.pct >= 0 && m.pct <= 100)).toBe(true);
  });
  it("bred heifer anchors on the service date and has no today tick", () => {
    const bar = buildPhaseBar({ today, dim: null, lastBreeding: "2026-10-20", expectedCalvingDate: null, pregnant: false })!;
    expect(bar.markers.map((m) => m.key)).toEqual(["bred", "check", "due"]);
    expect(bar.todayPct).toBeNull();
  });
});

describe("marker facts + calvingsShown", () => {
  it("carries days from today and the gap each marker is counted from", () => {
    const bar = buildPhaseBar({ today, dim: 100, lastBreeding: "2026-09-01", expectedCalvingDate: "2027-06-11", pregnant: true })!;
    const by = (k: string) => bar.markers.find((m) => m.key === k)!;
    expect(by("calving")).toMatchObject({ fromToday: -100, gap: null });
    expect(by("vwp").gap).toBe(60);
    expect(by("bred")).toMatchObject({ fromToday: -61, gap: 39 });
    expect(by("check").gap).toBe(35);
    expect(by("due").fromToday).toBeGreaterThan(0);
  });
  it("a known calving day counts as at least one calving", () => {
    expect(calvingsShown(0, 143)).toBe(1);
    expect(calvingsShown(3, 143)).toBe(3);
    expect(calvingsShown(0, null)).toBe(0);
    expect(calvingsShown(undefined, null)).toBe(0);
  });
});

describe("milkFigures / weightTrend / overviewCards", () => {
  it("sums the last 7 days and finds today", () => {
    const f = milkFigures([{ date: "2026-11-01", total_l: 11 }, { date: "2026-10-30", total_l: 9 }, { date: "2026-10-01", total_l: 50 }], today);
    expect(f).toMatchObject({ today: 11, weekTotal: 20, hasData: true });
  });
  it("has no delta with one weight", () => {
    expect(weightTrend([{ date: "2026-10-01", weight_kg: 200 }], today).delta30).toBeNull();
  });
  it("computes a 30 day delta", () => {
    expect(weightTrend([{ date: "2026-10-05", weight_kg: 216 }, { date: "2026-11-01", weight_kg: 222 }], today).delta30).toBe(6);
  });
  it("hides reproduction for a bull and milk for a heifer", () => {
    expect(overviewCards({ gender: "MALE", animalCategory: "BULL", productionStatus: null })).toEqual({ reproduction: false, milk: false });
    expect(overviewCards({ gender: "FEMALE", animalCategory: "HEIFER", productionStatus: null })).toEqual({ reproduction: true, milk: false });
  });
});

describe("buildReproductionTimeline", () => {
  it("returns empty when there are no events and no phase bar anchor", () => {
    expect(
      buildReproductionTimeline({
        today,
        dim: null,
        lastBreeding: null,
        expectedCalvingDate: null,
        pregnant: false,
        events: [],
      }),
    ).toEqual([]);
  });

  it("excludes VOIDED events and non-reproduction events", () => {
    const events: TimelineEvent[] = [
      makeEvent({ id: "1", type: "HEAT", eventAt: "2026-10-15T08:00:00Z", status: "VOIDED" }),
      makeEvent({ id: "2", type: "WEIGHT", eventAt: "2026-10-16T08:00:00Z" }),
      makeEvent({ id: "3", type: "HEAT", eventAt: "2026-10-17T08:00:00Z" }),
    ];
    const nodes = buildReproductionTimeline({
      today,
      dim: null,
      lastBreeding: null,
      expectedCalvingDate: null,
      pregnant: false,
      events,
    });
    expect(nodes).toHaveLength(1);
    expect(nodes[0]).toMatchObject({ kind: "event", id: "event:3", date: "2026-10-17" });
  });

  it("includes all reproduction event types and sorts oldest to newest", () => {
    const events: TimelineEvent[] = [
      makeEvent({ id: "e-dry", type: "DRY_OFF", eventAt: "2026-10-20T09:00:00Z" }),
      makeEvent({ id: "e-calv", type: "CALVING", eventAt: "2026-07-01T09:00:00Z" }),
      makeEvent({ id: "e-abort", type: "ABORTION", eventAt: "2026-10-25T09:00:00Z" }),
      makeEvent({ id: "e-heat", type: "HEAT", eventAt: "2026-08-20T09:00:00Z" }),
    ];
    const nodes = buildReproductionTimeline({
      today,
      dim: null,
      lastBreeding: null,
      expectedCalvingDate: null,
      pregnant: false,
      events,
    });
    expect(nodes.map((n) => (n.kind === "event" ? n.event.type : n.marker.key))).toEqual([
      "CALVING",
      "HEAT",
      "DRY_OFF",
      "ABORTION",
    ]);
  });

  it("deduplicates calving, bred, and check milestones when matching recorded events exist", () => {
    // today = 2026-11-01, dim = 100 -> calvingDate = 2026-07-24, vwp = 2026-09-22
    const events: TimelineEvent[] = [
      makeEvent({ id: "c1", type: "CALVING", eventAt: "2026-07-24T06:00:00Z" }),
      makeEvent({ id: "b1", type: "BREEDING", eventAt: "2026-09-01T10:00:00Z" }),
      makeEvent({ id: "p1", type: "PREG_CHECK", eventAt: "2026-10-10T10:00:00Z" }),
    ];
    const nodes = buildReproductionTimeline({
      today,
      dim: 100,
      lastBreeding: "2026-09-01",
      expectedCalvingDate: "2027-06-11",
      pregnant: true,
      events,
    });
    expect(
      nodes.map((n) => (n.kind === "event" ? `event:${n.event.type}` : `milestone:${n.marker.key}`)),
    ).toEqual([
      "event:CALVING",
      "event:BREEDING",
      "milestone:vwp",
      "event:PREG_CHECK",
      "milestone:due",
    ]);
  });

  it("keeps calving, bred, and check milestones when no matching recorded events exist", () => {
    const nodes = buildReproductionTimeline({
      today,
      dim: 100,
      lastBreeding: "2026-09-01",
      expectedCalvingDate: "2027-06-11",
      pregnant: true,
      events: [],
    });
    expect(nodes.map((n) => (n.kind === "milestone" ? n.marker.key : n.event.type))).toEqual([
      "calving",
      "bred",
      "vwp",
      "check",
      "due",
    ]);
  });

  it("places recorded events before milestones on the same date and tie-breaks events by eventAt then id", () => {
    const events: TimelineEvent[] = [
      makeEvent({ id: "b", type: "HEAT", eventAt: "2026-09-01T08:00:00Z" }),
      makeEvent({ id: "a", type: "HEAT", eventAt: "2026-09-01T08:00:00Z" }),
    ];
    const nodes = buildReproductionTimeline({
      today,
      dim: 100,
      lastBreeding: "2026-09-01",
      expectedCalvingDate: null,
      pregnant: false,
      events,
    });
    const sameDay = nodes.filter((n) => n.date === "2026-09-01");
    expect(sameDay.map((n) => n.id)).toEqual(["event:a", "event:b", "milestone:bred"]);
  });
});
