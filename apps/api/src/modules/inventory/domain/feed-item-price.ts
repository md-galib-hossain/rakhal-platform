/**
 * Effective price of a feed item (M28). The newest live lot's cost wins when any lot exists (even an
 * empty one — price memory outlives stock); otherwise the item's own reference price; otherwise 0
 * ("no price known"). Pure — never reads stock quantity.
 */
export function effectiveCostPerUnit(
  newestLotCostPerUnit: number | null | undefined,
  defaultCostPerUnit: number | null | undefined,
): number {
  return newestLotCostPerUnit ?? defaultCostPerUnit ?? 0;
}
