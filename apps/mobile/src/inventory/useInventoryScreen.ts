/**
 * Inventory screen data hook (T-20261206-galib-05): read-only online lists over the six verified
 * inventory routes, one active category at a time. Mirrors the `EventsHistoryTab` fetch loop
 * (request-sequence guard, cursor append, RefreshControl) and the cattle-list debounce.
 *
 * - Search is server-side (`search` query param), debounced by the screen.
 * - Filters map to real query params: medicine `status`+`category`, feed `feedClass`,
 *   equipment `type`, milk `tankType`. Semen has no server filter (only search over batches).
 * - A failed pull keeps the loaded items and flips `offlineShown` (the screen renders the
 *   "last updated" note); a failed first load is the error state with retry.
 * - No caching layer is added: this slice must not touch `src/offline/**` internals.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useSync } from '../offline/SyncProvider.tsx';
import {
  INVENTORY_PAGE_LIMIT,
  parseInventoryList,
  parseInventoryPage,
  toEquipmentRow,
  toFeedRow,
  toMedicineRow,
  toMilkTankRow,
  toSemenBatchRow,
  toSemenTankRow,
  type EquipmentRow,
  type FeedRow,
  type InventoryCategoryKey,
  type MedicineRow,
  type MilkTankRow,
  type SemenBatchRow,
  type SemenTankRow,
} from './inventory-model.ts';

export type InventoryStatus = 'loading' | 'ready' | 'error';

export interface InventoryFilters {
  medicineStatus: string;
  medicineCategory: string;
  feedClass: string;
  equipmentType: string;
  milkTankType: string;
}

export const EMPTY_FILTERS: InventoryFilters = {
  medicineStatus: '',
  medicineCategory: '',
  feedClass: '',
  equipmentType: '',
  milkTankType: '',
};

function countSet(value: string): number {
  return value ? 1 : 0;
}

export function activeFilterCount(category: InventoryCategoryKey, filters: InventoryFilters): number {
  switch (category) {
    case 'medicine':
      return countSet(filters.medicineStatus) + countSet(filters.medicineCategory);
    case 'feed':
      return countSet(filters.feedClass);
    case 'equipment':
      return countSet(filters.equipmentType);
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
  // B1 (review, live-verified 2026-12-06): `GET /inventory/milk-tanks` is NOT cursor-paginated and
  // its query DTO (`ListMilkTankQueryDto`: `tankType` + `includeArchived` only) runs under the
  // whitelist pipe with forbidNonWhitelisted — `limit`/`cursor`/`search` all 400 with
  // "property limit should not exist". Send ONLY the declared param, nothing else.
  if (category === 'milk') {
    return filters.milkTankType ? { tankType: filters.milkTankType } : {};
  }
  // The remaining four routes (medicines, feed-items, equipment, semen/batches) all extend
  // CursorPaginationQueryDto with a `search` field (DTOs checked + live-verified).
  const q: Record<string, string> = { limit: String(INVENTORY_PAGE_LIMIT) };
  if (search) q.search = search;
  if (cursor) q.cursor = cursor;
  if (category === 'medicine') {
    if (filters.medicineStatus) q.status = filters.medicineStatus;
    if (filters.medicineCategory) q.category = filters.medicineCategory;
  } else if (category === 'feed') {
    if (filters.feedClass) q.feedClass = filters.feedClass;
  } else if (category === 'equipment') {
    if (filters.equipmentType) q.type = filters.equipmentType;
  }
  return q;
}

export interface InventoryScreenData {
  status: InventoryStatus;
  medicine: MedicineRow[];
  feed: FeedRow[];
  equipment: EquipmentRow[];
  semenTanks: SemenTankRow[];
  semenBatches: SemenBatchRow[];
  milkTanks: MilkTankRow[];
  /** Cursor state for the paginated active list (batches for semen; unused for tank routes). */
  hasMore: boolean;
  loadingMore: boolean;
  refreshing: boolean;
  /** True when a refresh failed on the network while earlier-loaded items remain on screen. */
  offlineShown: boolean;
  /** Epoch ms of the last successful load of the active list (drives "Last updated {time}"). */
  fetchedAt: number | null;
  reload: () => void;
  refresh: () => void;
  loadMore: () => void;
}

interface ActiveCounts {
  medicine: number;
  feed: number;
  equipment: number;
  semen: number;
  milk: number;
}

export function useInventoryScreen(
  category: InventoryCategoryKey,
  search: string,
  filters: InventoryFilters,
): InventoryScreenData {
  const { client } = useAuth();
  const sync = useSync();
  const offlineKnown = sync.snapshot.state === 'offline';

  const [status, setStatus] = useState<InventoryStatus>('loading');
  const [medicine, setMedicine] = useState<MedicineRow[]>([]);
  const [feed, setFeed] = useState<FeedRow[]>([]);
  const [equipment, setEquipment] = useState<EquipmentRow[]>([]);
  const [semenTanks, setSemenTanks] = useState<SemenTankRow[]>([]);
  const [semenBatches, setSemenBatches] = useState<SemenBatchRow[]>([]);
  const [milkTanks, setMilkTanks] = useState<MilkTankRow[]>([]);
  const [page, setPage] = useState<{ nextCursor: string | null; hasMore: boolean }>({
    nextCursor: null,
    hasMore: false,
  });
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [offlineShown, setOfflineShown] = useState(false);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);

  const seq = useRef(0);
  // Live item counts per category (updated every render) so a failed refresh can decide
  // "keep what is on screen" without widening the fetch callback's dependencies.
  const countsRef = useRef<ActiveCounts>({ medicine: 0, feed: 0, equipment: 0, semen: 0, milk: 0 });
  countsRef.current = {
    medicine: medicine.length,
    feed: feed.length,
    equipment: equipment.length,
    semen: semenTanks.length + semenBatches.length,
    milk: milkTanks.length,
  };

  const trimmed = search.trim();

  const fetchPage = useCallback(
    async (cursor: string | null): Promise<void> => {
      const run = (seq.current += 1);
      const query = buildQuery(category, trimmed, filters, cursor);
      const hadItems = () =>
        category === 'medicine'
          ? countsRef.current.medicine > 0
          : category === 'feed'
            ? countsRef.current.feed > 0
            : category === 'equipment'
              ? countsRef.current.equipment > 0
              : category === 'semen'
                ? countsRef.current.semen > 0
                : countsRef.current.milk > 0;
      const fail = () => {
        if (run !== seq.current) return;
        if (cursor !== null) {
          // A failed page append never destroys the list that is already shown.
          setLoadingMore(false);
          return;
        }
        if (hadItems()) {
          setOfflineShown(true);
          setStatus('ready');
        } else {
          setStatus('error');
        }
      };

      try {
        if (category === 'semen') {
          // Two routes: unpaginated tanks + cursor-paginated batches (verified live).
          // O1 (review): the tanks route is fetched on the FIRST load only — a cursor page
          // re-fetches batches alone, never the (unpaginated) tanks again.
          const [tanksRes, batchesRes] = await Promise.allSettled([
            cursor === null
              ? client.get<unknown>('/inventory/semen/tanks')
              : Promise.resolve(null),
            client.get<unknown>('/inventory/semen/batches', { query }),
          ]);
          if (run !== seq.current) return;
          if (tanksRes.status === 'rejected' || batchesRes.status === 'rejected') {
            fail();
            return;
          }
          if (tanksRes.value !== null) {
            setSemenTanks(parseInventoryList(tanksRes.value.data, toSemenTankRow));
          }
          const parsed = parseInventoryPage(batchesRes.value.data, batchesRes.value.meta, toSemenBatchRow);
          setSemenBatches((prev) => (cursor ? [...prev, ...parsed.items] : parsed.items));
          setPage({ nextCursor: parsed.nextCursor, hasMore: parsed.hasMore });
        } else if (category === 'milk') {
          const res = await client.get<unknown>('/inventory/milk-tanks', { query });
          if (run !== seq.current) return;
          setMilkTanks(parseInventoryList(res.data, toMilkTankRow));
          setPage({ nextCursor: null, hasMore: false });
        } else {
          const route =
            category === 'medicine'
              ? '/inventory/medicines'
              : category === 'feed'
                ? '/inventory/feed-items'
                : '/inventory/equipment';
          const res = await client.get<unknown>(route, { query });
          if (run !== seq.current) return;
          if (category === 'medicine') {
            const parsed = parseInventoryPage(res.data, res.meta, toMedicineRow);
            setMedicine((prev) => (cursor ? [...prev, ...parsed.items] : parsed.items));
            setPage({ nextCursor: parsed.nextCursor, hasMore: parsed.hasMore });
          } else if (category === 'feed') {
            const parsed = parseInventoryPage(res.data, res.meta, toFeedRow);
            setFeed((prev) => (cursor ? [...prev, ...parsed.items] : parsed.items));
            setPage({ nextCursor: parsed.nextCursor, hasMore: parsed.hasMore });
          } else {
            const parsed = parseInventoryPage(res.data, res.meta, toEquipmentRow);
            setEquipment((prev) => (cursor ? [...prev, ...parsed.items] : parsed.items));
            setPage({ nextCursor: parsed.nextCursor, hasMore: parsed.hasMore });
          }
        }
        if (run !== seq.current) return;
        setOfflineShown(false);
        setFetchedAt(Date.now());
        setStatus('ready');
      } catch {
        fail();
      }
    },
    [category, trimmed, filters, client],
  );

  // Initial / re-query load whenever the category, the debounced search or the filters change;
  // `attempt` bumps re-run the same query (retry after an error).
  useEffect(() => {
    setStatus('loading');
    void fetchPage(null);
  }, [fetchPage, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  const refresh = useCallback(() => {
    setRefreshing(true);
    void fetchPage(null).finally(() => setRefreshing(false));
  }, [fetchPage]);

  const loadMore = useCallback(() => {
    if (loadingMore || !page.hasMore || !page.nextCursor) return;
    setLoadingMore(true);
    void fetchPage(page.nextCursor).finally(() => setLoadingMore(false));
  }, [fetchPage, loadingMore, page.hasMore, page.nextCursor]);

  return {
    status,
    medicine,
    feed,
    equipment,
    semenTanks,
    semenBatches,
    milkTanks,
    hasMore: page.hasMore,
    loadingMore,
    refreshing,
    offlineShown: offlineShown || (offlineKnown && status === 'ready'),
    fetchedAt,
    reload,
    refresh,
    loadMore,
  };
}
