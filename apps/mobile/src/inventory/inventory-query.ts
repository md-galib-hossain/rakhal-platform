/**
 * Inventory filter state + query building (extracted from `useInventoryScreen.ts` in
 * T-20261208-galib-04 so the pure logic runs under `node --test`; same rule as
 * `inventory-model.ts`: no React or React Native imports).
 *
 * The filter object is shared across categories (the sheet edits only the active category's
 * fields), and every field maps 1:1 to a REAL server query param — `''` always means "no
 * filter", both in state and in the whitelist check.
 *
 * Param whitelist (verified against `apps/api/openapi/customer-api.json` after the galib-04
 * regen; unknown params 400 under the API's forbidNonWhitelisted pipe):
 * - medicines:   search, status, category, stock (out|low|adequate), limit, cursor
 * - feed-items:  search, feedClass, stock, limit, cursor
 * - equipment:   search, type, stock, limit, cursor
 * - semen/batches: search, limit, cursor (no server status filter)
 * - milk-tanks:  tankType ONLY (B1, live-verified 2026-12-06: `ListMilkQueryDto` rejects
 *   limit/cursor/search — and there is no stock concept on a tank, so no stock filter here).
 */
import { INVENTORY_PAGE_LIMIT, type InventoryCategoryKey } from './inventory-model.ts';

export interface InventoryFilters {
  medicineStatus: string;
  medicineCategory: string;
  /** '' | 'out' | 'low' | 'adequate' — `?stock=` on GET /inventory/medicines. */
  medicineStock: string;
  feedClass: string;
  /** '' | 'out' | 'low' | 'adequate' — `?stock=` on GET /inventory/feed-items. */
  feedStock: string;
  equipmentType: string;
  /** '' | 'out' | 'low' | 'adequate' — `?stock=` on GET /inventory/equipment. */
  equipmentStock: string;
  milkTankType: string;
}

export const EMPTY_FILTERS: InventoryFilters = {
  medicineStatus: '',
  medicineCategory: '',
  medicineStock: '',
  feedClass: '',
  feedStock: '',
  equipmentType: '',
  equipmentStock: '',
  milkTankType: '',
};

function countSet(value: string): number {
  return value ? 1 : 0;
}

/** Badge on the filter button: how many active filters THIS category has. */
export function activeFilterCount(category: InventoryCategoryKey, filters: InventoryFilters): number {
  switch (category) {
    case 'medicine':
      return countSet(filters.medicineStatus) + countSet(filters.medicineCategory) + countSet(filters.medicineStock);
    case 'feed':
      return countSet(filters.feedClass) + countSet(filters.feedStock);
    case 'equipment':
      return countSet(filters.equipmentType) + countSet(filters.equipmentStock);
    case 'milk':
      return countSet(filters.milkTankType);
    default:
      return 0;
  }
}

/** Query params for the active category (server-side search + filters; empty values omitted). */
export function buildQuery(
  category: InventoryCategoryKey,
  search: string,
  filters: InventoryFilters,
  cursor: string | null,
): Record<string, string> {
  // B1 (review, live-verified 2026-12-06): the milk route's DTO runs under the whitelist pipe
  // with forbidNonWhitelisted — `limit`/`cursor`/`search` all 400 with
  // "property limit should not exist". Send ONLY the declared param, nothing else.
  if (category === 'milk') {
    return filters.milkTankType ? { tankType: filters.milkTankType } : {};
  }
  // The remaining four routes (medicines, feed-items, equipment, semen/batches) all extend
  // CursorPaginationQueryDto with a `search` field (DTOs checked + live-verified), and since the
  // galib-04 API slice medicines/feed-items/equipment also accept `stock` (out|low|adequate).
  const q: Record<string, string> = { limit: String(INVENTORY_PAGE_LIMIT) };
  if (search) q.search = search;
  if (cursor) q.cursor = cursor;
  if (category === 'medicine') {
    if (filters.medicineStatus) q.status = filters.medicineStatus;
    if (filters.medicineCategory) q.category = filters.medicineCategory;
    if (filters.medicineStock) q.stock = filters.medicineStock;
  } else if (category === 'feed') {
    if (filters.feedClass) q.feedClass = filters.feedClass;
    if (filters.feedStock) q.stock = filters.feedStock;
  } else if (category === 'equipment') {
    if (filters.equipmentType) q.type = filters.equipmentType;
    if (filters.equipmentStock) q.stock = filters.equipmentStock;
  }
  return q;
}
