/**
 * Recipe-line identity (M28). A recipe line is backed by exactly one of an inventory product
 * (`feedItemId`, plus an optional pinned lot) or a prepared batch (`feedStockId`). Nutrition and price
 * never depend on stock quantity. Distinct keys let all lines share one lookup map. Pure — no
 * framework/Prisma.
 */
export interface RecipeLineRef {
  feedItemId: string | null;
  feedStockId?: string | null;
  feedItemBatchId?: string | null;
}

export function lineKey(line: RecipeLineRef): string {
  if (line.feedItemId) {
    return line.feedItemBatchId
      ? `${line.feedItemId}:${line.feedItemBatchId}`
      : line.feedItemId;
  }
  if (line.feedStockId) return `stock:${line.feedStockId}`;
  throw new Error('A recipe line needs a feedItemId or a feedStockId');
}

/** True when the line's nutrition comes from an inventory item. */
export const isItemLine = (line: RecipeLineRef): boolean =>
  line.feedItemId != null;
