/** Pure view-model helpers for the cattle detail Finance tab. */

export interface MonthlyFinancePoint {
  month: string;
  income: number;
  cost: number;
}

export interface DivergingProfitPoint {
  month: string;
  income: number;
  cost: number;
  net: number;
  marginPct: number | null;
}

export interface DivergingProfitSummary {
  points: DivergingProfitPoint[];
  profitableCount: number;
  totalCount: number;
  totalNet: number;
  hasData: boolean;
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
 * Computes per-month net profit, profit margin percentage (`null` when `income <= 0`),
 * profitable month count (`net > 0`), total net, and whether any month has non-zero activity.
 */
export function divergingProfitSummary(points: ReadonlyArray<MonthlyFinancePoint>): DivergingProfitSummary {
  const mapped: DivergingProfitPoint[] = points.map((p) => {
    const net = p.income - p.cost;
    const marginPct = p.income > 0 ? (net / p.income) * 100 : null;
    return {
      month: p.month,
      income: p.income,
      cost: p.cost,
      net,
      marginPct,
    };
  });

  let profitableCount = 0;
  let totalNet = 0;
  let hasData = false;

  for (const pt of mapped) {
    if (pt.net > 0) profitableCount += 1;
    totalNet += pt.net;
    if (pt.income > 0 || pt.cost > 0) hasData = true;
  }

  return {
    points: mapped,
    profitableCount,
    totalCount: mapped.length,
    totalNet,
    hasData,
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
