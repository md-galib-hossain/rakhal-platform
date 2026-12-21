/**
 * Pure, framework-free helpers that derive a Medicine's stock and expiry state.
 *
 * Kept in `domain/` so both the service (list presentation) and any future
 * treatment-selection logic (FIFO / expired-blocked) share one source of truth.
 */

/** Days-before-expiry window that counts as "expiring soon" (PRD §15.2). */
export const EXPIRY_SOON_DAYS = 30;

export type StockStatus = 'out' | 'low' | 'adequate';
export type ExpiryStatus = 'expired' | 'expiring_soon' | 'ok';

/**
 * Classify stock level against the configured low-stock threshold.
 * `out` when nothing remains, `low` at/below threshold, else `adequate`.
 */
export function computeStockStatus(
  currentStock: number,
  lowStockThreshold: number,
): StockStatus {
  if (currentStock <= 0) return 'out';
  if (currentStock <= lowStockThreshold) return 'low';
  return 'adequate';
}

/**
 * SQL mirror of {@link computeStockStatus} for list filtering (T-20261208-galib-04).
 *
 * Returns the prisma filter to place on a model's stock column so the rows it
 * selects are exactly the rows {@link computeStockStatus} classifies as
 * `stock` — used by Medicine and Equipment, whose `currentStock` /
 * `lowStockThreshold` are real columns. FeedItem must NOT use this: its
 * presented stock is the SUM of its `FeedItemBatch` lots (RAKHAL-450), so its
 * list filter needs the aggregate-aware `$queryRaw` in
 * `FeedItemService.stockStatusIds` instead.
 *
 * `lowStockThresholdFieldRef` is a Prisma *field reference*
 * (`prisma.<model>.fields.lowStockThreshold`, GA since Prisma 4.3), which lets
 * one typed `where` compare two columns — no raw SQL, and cursor pagination
 * composes unchanged. Keep the branches in lockstep with the function above:
 * `out` = stock ≤ 0 · `low` = 0 < stock ≤ threshold · `adequate` = stock > threshold.
 */
export function stockStatusCurrentStockFilter<F>(
  stock: StockStatus,
  lowStockThresholdFieldRef: F,
): { gt?: number | F; lte?: number | F } {
  switch (stock) {
    case 'out':
      return { lte: 0 };
    case 'low':
      return { gt: 0, lte: lowStockThresholdFieldRef };
    case 'adequate':
      return { gt: lowStockThresholdFieldRef };
  }
}

/**
 * Classify shelf life relative to `now`.
 * `expired` once the date has passed, `expiring_soon` within
 * {@link EXPIRY_SOON_DAYS}, otherwise `ok`.
 */
export function computeExpiryStatus(
  expiryDate: Date,
  now: Date = new Date(),
): ExpiryStatus {
  if (expiryDate.getTime() <= now.getTime()) return 'expired';

  const soonThreshold = now.getTime() + EXPIRY_SOON_DAYS * 24 * 60 * 60 * 1000;
  if (expiryDate.getTime() <= soonThreshold) return 'expiring_soon';

  return 'ok';
}

/**
 * Whether a medicine is expired as of `now`. Treatment logging must reject
 * expired batches (PRD business rule HLT-02 / INV expiry block).
 */
export function isExpired(expiryDate: Date, now: Date = new Date()): boolean {
  return expiryDate.getTime() <= now.getTime();
}
