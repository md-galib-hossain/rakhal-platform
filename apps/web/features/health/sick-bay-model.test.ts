import { describe, expect, it } from "vitest";
import { dayOfIllness, nextStepStatus, holdByCase } from "./sick-bay-model";

const w = (healthCaseId: string, cattleId: string, milk: number | null, meat: number | null) => ({
  healthCaseId,
  cattleId,
  milkDaysRemaining: milk,
  meatDaysRemaining: meat,
});

describe("holdByCase", () => {
  it("keeps milk and meat apart, the longest of each per case, never negative", () => {
    const map = holdByCase([w("c1", "a", 2, 9), w("c1", "a", 5, null), w("c2", "b", null, null), w("c3", "c", -2, null)]);
    expect(map.get("c1")).toEqual({ milk: 5, meat: 9 });
    expect(map.has("c2")).toBe(false);
    expect(map.get("c3")).toEqual({ milk: 0, meat: null });
  });
});

describe("dayOfIllness", () => {
  const now = new Date(2026, 9, 10, 15, 0);
  it("is day 1 on the report day and counts up", () => {
    expect(dayOfIllness(new Date(2026, 9, 10, 8, 0).toISOString(), now)).toBe(1);
    expect(dayOfIllness(new Date(2026, 9, 7, 8, 0).toISOString(), now)).toBe(4);
  });

  it("never goes below 1 for a start date in the future", () => {
    expect(dayOfIllness(new Date(2026, 9, 12).toISOString(), now)).toBe(1);
  });
});

describe("nextStepStatus", () => {
  const now = new Date(2026, 9, 10, 15, 0);
  it("flags a past step as overdue, today as today, later as upcoming", () => {
    expect(nextStepStatus(new Date(2026, 9, 8, 9).toISOString(), now)).toEqual({ days: -2, tone: "overdue" });
    expect(nextStepStatus(new Date(2026, 9, 10, 18).toISOString(), now)).toEqual({ days: 0, tone: "today" });
    expect(nextStepStatus(new Date(2026, 9, 13, 9).toISOString(), now)).toEqual({ days: 3, tone: "upcoming" });
  });
});
