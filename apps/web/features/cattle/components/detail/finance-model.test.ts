import { describe, expect, it } from "vitest";
import { costRecoveryRatio, divergingProfitSummary, formatSignedNet } from "./finance-model";

describe("costRecoveryRatio", () => {
  it("returns income / cost rounded to 1 decimal when both are positive", () => {
    expect(costRecoveryRatio(18_000, 10_000)).toBe(1.8);
    expect(costRecoveryRatio(18_460, 10_000)).toBe(1.8);
    expect(costRecoveryRatio(18_540, 10_000)).toBe(1.9);
    expect(costRecoveryRatio(5_000, 10_000)).toBe(0.5);
  });

  it("returns null when income or cost is zero or negative (never Infinity, NaN, or 0.0x)", () => {
    expect(costRecoveryRatio(0, 10_000)).toBeNull();
    expect(costRecoveryRatio(10_000, 0)).toBeNull();
    expect(costRecoveryRatio(0, 0)).toBeNull();
    expect(costRecoveryRatio(-500, 1_000)).toBeNull();
    expect(costRecoveryRatio(1_000, -500)).toBeNull();
  });

  it("returns null for non-finite inputs or ratios that round to 0.0", () => {
    expect(costRecoveryRatio(Number.NaN, 1_000)).toBeNull();
    expect(costRecoveryRatio(1_000, Number.POSITIVE_INFINITY)).toBeNull();
    expect(costRecoveryRatio(1, 1_000)).toBeNull();
  });
});

describe("divergingProfitSummary", () => {
  it("computes net, marginPct, profitableCount, totalNet, and hasData for mixed months", () => {
    const res = divergingProfitSummary([
      { month: "Jul", income: 20_000, cost: 10_000 }, // net +10k, margin 50%
      { month: "Aug", income: 10_000, cost: 15_000 }, // net -5k, margin -50%
      { month: "Sep", income: 0, cost: 4_000 },       // net -4k, margin null
      { month: "Oct", income: 8_000, cost: 8_000 },   // net 0 (break-even, not profitable), margin 0%
    ]);

    expect(res.profitableCount).toBe(1);
    expect(res.totalCount).toBe(4);
    expect(res.totalNet).toBe(1_000);
    expect(res.hasData).toBe(true);
    expect(res.points).toEqual([
      { month: "Jul", income: 20_000, cost: 10_000, net: 10_000, marginPct: 50 },
      { month: "Aug", income: 10_000, cost: 15_000, net: -5_000, marginPct: -50 },
      { month: "Sep", income: 0, cost: 4_000, net: -4_000, marginPct: null },
      { month: "Oct", income: 8_000, cost: 8_000, net: 0, marginPct: 0 },
    ]);
  });

  it("reports hasData false when all months have zero income and zero cost", () => {
    const res = divergingProfitSummary([
      { month: "Jul", income: 0, cost: 0 },
      { month: "Aug", income: 0, cost: 0 },
    ]);

    expect(res.profitableCount).toBe(0);
    expect(res.totalCount).toBe(2);
    expect(res.totalNet).toBe(0);
    expect(res.hasData).toBe(false);
    expect(res.points.every((p) => p.marginPct === null && p.net === 0)).toBe(true);
  });

  it("handles an empty input array", () => {
    const res = divergingProfitSummary([]);

    expect(res).toEqual({
      points: [],
      profitableCount: 0,
      totalCount: 0,
      totalNet: 0,
      hasData: false,
    });
  });
});

describe("formatSignedNet", () => {
  it("formats positive, zero, and negative monthly net values with explicit sign", () => {
    expect(formatSignedNet(15_000, 10_000)).toBe("+৳5,000");
    expect(formatSignedNet(10_000, 10_000)).toBe("+৳0");
    expect(formatSignedNet(8_000, 10_500)).toBe("-৳2,500");
  });
});
