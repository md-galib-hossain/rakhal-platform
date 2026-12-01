/** Pure view-model helpers for the cattle detail Finance tab. */

export interface ExpenseBreakdown {
  feed: number;
  health: number;
  breeding: number;
  others: number;
}

export interface SharedScaleWidths {
  scaleMax: number;
  incomePct: number;
  costPct: number;
  expenses: ExpenseBreakdown;
}

function nonNegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Returns `income / cost` rounded to 1 decimal place (e.g. `1.8`) when both are positive finite
 * numbers and the rounded ratio is > 0; otherwise returns `null` (never `Infinity`, `NaN`, or `0.0x`).
 */
export function costRecoveryRatio(income: number, cost: number): number | null {
  if (!Number.isFinite(income) || !Number.isFinite(cost) || income <= 0 || cost <= 0) {
    return null;
  }
  const rounded = Math.round((income / cost) * 10) / 10;
  return rounded > 0 ? rounded : null;
}

/**
 * Computes percentage widths relative to `Math.max(income, totalCost, 1)` so the Income bar and
 * stacked Expense bar (`feed`, `health`, `breeding`, `others`) share a single BDT scale.
 */
export function sharedScaleWidths(income: number, cost: ExpenseBreakdown): SharedScaleWidths {
  const safeIncome = nonNegative(income);
  const feed = nonNegative(cost.feed);
  const health = nonNegative(cost.health);
  const breeding = nonNegative(cost.breeding);
  const others = nonNegative(cost.others);
  const totalCost = feed + health + breeding + others;
  const scaleMax = Math.max(safeIncome, totalCost, 1);

  return {
    scaleMax,
    incomePct: (safeIncome / scaleMax) * 100,
    costPct: (totalCost / scaleMax) * 100,
    expenses: {
      feed: (feed / scaleMax) * 100,
      health: (health / scaleMax) * 100,
      breeding: (breeding / scaleMax) * 100,
      others: (others / scaleMax) * 100,
    },
  };
}

/** Formats monthly net (`income - cost`) as `+৳X` / `-৳Y` for chart hover tooltips. */
export function formatSignedNet(
  income: number,
  cost: number,
  valueFormatter: (value: number) => string = (v) => `৳${v.toLocaleString()}`,
): string {
  const net = income - cost;
  const sign = net >= 0 ? "+" : "-";
  return `${sign}${valueFormatter(Math.abs(net))}`;
}
