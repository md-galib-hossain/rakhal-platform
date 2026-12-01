import { describe, expect, it } from "vitest";
import { costRecoveryRatio, formatSignedNet, sharedScaleWidths } from "./finance-model";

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

describe("sharedScaleWidths", () => {
  it("scales income and stacked expense categories against max(income, totalCost)", () => {
    const res = sharedScaleWidths(20_000, {
      feed: 6_000,
      health: 2_000,
      breeding: 1_000,
      others: 1_000,
    });

    expect(res.scaleMax).toBe(20_000);
    expect(res.incomePct).toBe(100);
    expect(res.costPct).toBe(50);
    expect(res.expenses).toEqual({
      feed: 30,
      health: 10,
      breeding: 5,
      others: 5,
    });
  });

  it("scales against totalCost when cost exceeds income", () => {
    const res = sharedScaleWidths(5_000, {
      feed: 6_000,
      health: 2_000,
      breeding: 1_000,
      others: 1_000,
    });

    expect(res.scaleMax).toBe(10_000);
    expect(res.incomePct).toBe(50);
    expect(res.costPct).toBe(100);
    expect(res.expenses).toEqual({
      feed: 60,
      health: 20,
      breeding: 10,
      others: 10,
    });
  });

  it("handles all-zero and negative/non-finite values safely using Math.max(..., 1)", () => {
    const res = sharedScaleWidths(0, { feed: 0, health: 0, breeding: 0, others: 0 });
    expect(res.scaleMax).toBe(1);
    expect(res.incomePct).toBe(0);
    expect(res.costPct).toBe(0);
    expect(res.expenses).toEqual({ feed: 0, health: 0, breeding: 0, others: 0 });

    const clamped = sharedScaleWidths(-100, {
      feed: Number.NaN,
      health: 50,
      breeding: -10,
      others: 50,
    });
    expect(clamped.scaleMax).toBe(100);
    expect(clamped.incomePct).toBe(0);
    expect(clamped.costPct).toBe(100);
    expect(clamped.expenses).toEqual({ feed: 0, health: 50, breeding: 0, others: 50 });
  });
});

describe("formatSignedNet", () => {
  it("formats positive, zero, and negative monthly net values with explicit sign", () => {
    expect(formatSignedNet(15_000, 10_000)).toBe("+৳5,000");
    expect(formatSignedNet(10_000, 10_000)).toBe("+৳0");
    expect(formatSignedNet(8_000, 10_500)).toBe("-৳2,500");
  });
});
