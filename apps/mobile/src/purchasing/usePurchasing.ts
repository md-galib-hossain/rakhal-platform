/**
 * Purchasing data hooks (T-20261221-galib-02). Same loop as `useTasksScreen`: a request-sequence guard so a slow answer
 * for an old query never overwrites a newer one, cursor append, pull-to-refresh, and a failed refresh keeps the rows (a
 * failed FIRST load is the error state with retry). Online only: purchasing is not an offline-queued write (ADR-006).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { todayIso } from '../cattle/cattle-detail-model.ts';
import {
  buildListQuery,
  parsePage,
  parsePurchaseRow,
  parseDueExpenseRow,
  parseDuePurchaseRow,
  parseExpenseRow,
  parseSummary,
  parseSupplierRow,
  periodRange,
  type ExpenseRow,
  type ListFilters,
  type PurchaseRow,
  type PurchasingKpis,
  type SupplierRow,
} from './purchasing-model.ts';

export type LoadStatus = 'loading' | 'ready' | 'error';

export interface PagedList<T> {
  status: LoadStatus;
  items: T[];
  hasMore: boolean;
  loadingMore: boolean;
  refreshing: boolean;
  moreFailed: boolean;
  reload: () => void;
  refresh: () => void;
  loadMore: () => void;
}

function usePagedList<T>(path: string, parse: (raw: unknown) => T | null, search: string, filters: ListFilters, enabled: boolean): PagedList<T> {
  const { client } = useAuth();
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [items, setItems] = useState<T[]>([]);
  const [page, setPage] = useState<{ nextCursor: string | null; hasMore: boolean }>({ nextCursor: null, hasMore: false });
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const seq = useRef(0);
  const countRef = useRef(0);
  countRef.current = items.length;

  const fetchPage = useCallback(
    async (cursor: string | null): Promise<void> => {
      const run = (seq.current += 1);
      try {
        const res = await client.get<unknown>(path, { query: buildListQuery(search, filters, cursor, todayIso()) });
        if (run !== seq.current) return;
        const parsed = parsePage(res.data, res.meta, parse);
        setItems((prev) => (cursor ? [...prev, ...parsed.items] : parsed.items));
        setPage({ nextCursor: parsed.nextCursor, hasMore: parsed.hasMore });
        setMoreFailed(false);
        setStatus('ready');
      } catch {
        if (run !== seq.current) return;
        if (cursor !== null) setMoreFailed(true);
        else setStatus(countRef.current > 0 ? 'ready' : 'error');
      } finally {
        if (run === seq.current) {
          setLoadingMore(false);
          setRefreshing(false);
        }
      }
    },
    [client, path, parse, search, filters],
  );

  // A new search / filter / retry starts from the skeleton.
  useEffect(() => {
    if (!enabled) return;
    setStatus('loading');
    setItems([]);
    setPage({ nextCursor: null, hasMore: false });
    setMoreFailed(false);
    void fetchPage(null);
  }, [fetchPage, attempt, enabled]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const refresh = useCallback(() => {
    setRefreshing(true);
    void fetchPage(null);
  }, [fetchPage]);
  const loadMore = useCallback(() => {
    if (loadingMore || !page.hasMore || !page.nextCursor) return;
    setLoadingMore(true);
    setMoreFailed(false);
    void fetchPage(page.nextCursor);
  }, [fetchPage, loadingMore, page]);

  return { status, items, hasMore: page.hasMore, loadingMore, refreshing, moreFailed, reload, refresh, loadMore };
}

/**
 * For a filter the server does not have, so rows are dropped on the phone: keep fetching pages until there is enough to
 * fill the screen or nothing is left, and do not call the list empty while pages remain.
 */
export function useFillFiltered<T>(list: PagedList<T>, active: boolean): PagedList<T> {
  const short = active && list.status === 'ready' && list.items.length < 10 && list.hasMore;
  const { loadMore, moreFailed, loadingMore } = list;
  useEffect(() => {
    if (short && !moreFailed && !loadingMore) loadMore();
  }, [short, moreFailed, loadingMore, loadMore]);
  if (!short || list.items.length > 0) return list;
  return { ...list, status: moreFailed ? 'error' : 'loading' };
}

export function usePurchases(search: string, filters: ListFilters, enabled: boolean): PagedList<PurchaseRow> {
  const due = filters.payment === 'DUE';
  const list = usePagedList('/purchasing/purchases', due ? parseDuePurchaseRow : parsePurchaseRow, search, filters, enabled);
  return useFillFiltered(list, due && enabled);
}

export function useExpenses(search: string, filters: ListFilters, enabled: boolean): PagedList<ExpenseRow> {
  const due = filters.payment === 'DUE';
  const list = usePagedList('/purchasing/expenses', due ? parseDueExpenseRow : parseExpenseRow, search, filters, enabled);
  return useFillFiltered(list, due && enabled);
}

/** The four KPI tiles. Figures stay on screen (last trusted values) while a new period loads. */
export function useSummary(filters: ListFilters, enabled: boolean, refreshKey: number): PurchasingKpis | null {
  const { client } = useAuth();
  const [kpis, setKpis] = useState<PurchasingKpis | null>(null);
  const seq = useRef(0);
  useEffect(() => {
    if (!enabled) return;
    const run = (seq.current += 1);
    const range = periodRange(filters.period, todayIso());
    client
      .get<unknown>('/purchasing/summary', { query: { from: range.from, to: range.to } })
      .then((res) => {
        if (run !== seq.current) return;
        const parsed = parseSummary(res.data);
        if (parsed) setKpis(parsed);
      })
      .catch(() => {
        // KPIs are decoration: the list below is the source of truth. Keep the last figures.
      });
  }, [client, filters.period, enabled, refreshKey]);
  return kpis;
}

export interface SuppliersData {
  status: LoadStatus;
  rows: SupplierRow[];
  refreshing: boolean;
  reload: () => void;
  refresh: () => void;
}

/** All suppliers in one request (the endpoint is not paged); search is applied on the phone. */
export function useSuppliers(enabled: boolean): SuppliersData {
  const { client } = useAuth();
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [rows, setRows] = useState<SupplierRow[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const seq = useRef(0);
  const countRef = useRef(0);
  countRef.current = rows.length;

  const load = useCallback(async () => {
    const run = (seq.current += 1);
    try {
      const res = await client.get<unknown>('/purchasing/suppliers');
      if (run !== seq.current) return;
      const list = Array.isArray(res.data) ? res.data : [];
      setRows(list.map(parseSupplierRow).filter((r): r is SupplierRow => r !== null));
      setStatus('ready');
    } catch {
      if (run !== seq.current) return;
      setStatus(countRef.current > 0 ? 'ready' : 'error');
    } finally {
      if (run === seq.current) setRefreshing(false);
    }
  }, [client]);

  useEffect(() => {
    if (!enabled) return;
    setStatus('loading');
    void load();
  }, [load, attempt, enabled]);

  return {
    status,
    rows,
    refreshing,
    reload: useCallback(() => setAttempt((n) => n + 1), []),
    refresh: useCallback(() => {
      setRefreshing(true);
      void load();
    }, [load]),
  };
}
