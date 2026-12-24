/**
 * Sales data hooks (T-20261222-galib-12). Same loop as `usePurchasing`: a request-sequence guard so a slow answer for an
 * old query never overwrites a newer one, cursor append, pull-to-refresh, and a failed refresh keeps the rows (a failed
 * FIRST load is the error state with retry). Online only: sales are not offline-queued writes (ADR-006 section 2).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { todayIso } from '../cattle/cattle-detail-model.ts';
import { useFillFiltered } from '../purchasing/usePurchasing.ts';
import {
  dispatchQuery,
  invoiceQuery,
  parseDispatchRow,
  parseDispatchSummary,
  parseDueInvoiceRow,
  parseInvoiceRow,
  parsePage,
  parsePayments,
  parseSalesSummary,
  summaryQuery,
  type DispatchRow,
  type DispatchSummary,
  type InvoiceRow,
  type PaymentView,
  type SalesFilters,
  type SalesSummary,
} from './sales-model.ts';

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

type QueryValue = string | number | boolean | null | undefined;
type QueryBuilder<F> = (search: string, filters: F, cursor: string | null, today: string) => Record<string, QueryValue>;

export function usePagedList<T, F>(path: string, parse: (raw: unknown) => T | null, build: QueryBuilder<F>, search: string, filters: F, enabled: boolean): PagedList<T> {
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
        const res = await client.get<unknown>(path, { query: build(search, filters, cursor, todayIso()) });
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
    [client, path, parse, build, search, filters],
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

export function useInvoices(search: string, filters: SalesFilters, enabled: boolean): PagedList<InvoiceRow> {
  const due = filters.invoice === 'DUE';
  const list = usePagedList('/sales', due ? parseDueInvoiceRow : parseInvoiceRow, invoiceQuery, search, filters, enabled);
  return useFillFiltered(list, due && enabled);
}

export function useDispatches(filters: SalesFilters, enabled: boolean): PagedList<DispatchRow> {
  return usePagedList('/buyers/dispatches', parseDispatchRow, dispatchQuery, '', filters, enabled);
}

export interface Loaded<T> {
  status: LoadStatus;
  data: T | null;
  refreshing: boolean;
  /** The last request failed (older `data` may still be there). */
  failed: boolean;
  reload: () => void;
  refresh: () => void;
}

/** One GET parsed into a value; the last good value stays on screen while a refresh or a new query loads. */
export function useLoaded<T>(path: string, query: Record<string, QueryValue>, parse: (raw: unknown) => T | null, enabled: boolean, depKey: string): Loaded<T> {
  const { client } = useAuth();
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [data, setData] = useState<T | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const seq = useRef(0);
  const hasData = useRef(false);
  hasData.current = data !== null;
  const queryRef = useRef(query);
  queryRef.current = query;

  const load = useCallback(async () => {
    const run = (seq.current += 1);
    try {
      const res = await client.get<unknown>(path, { query: queryRef.current });
      if (run !== seq.current) return;
      const parsed = parse(res.data);
      if (parsed === null) throw new Error('bad payload');
      setData(parsed);
      setFailed(false);
      setStatus('ready');
    } catch {
      if (run !== seq.current) return;
      setFailed(true);
      setStatus(hasData.current ? 'ready' : 'error');
    } finally {
      if (run === seq.current) setRefreshing(false);
    }
    // depKey stands for the query values (the object itself changes identity every render)
  }, [client, path, parse, depKey]);

  useEffect(() => {
    if (!enabled) return;
    if (!hasData.current) setStatus('loading');
    void load();
  }, [load, attempt, enabled]);

  return {
    status,
    data,
    refreshing,
    failed,
    reload: useCallback(() => setAttempt((n) => n + 1), []),
    refresh: useCallback(() => {
      setRefreshing(true);
      void load();
    }, [load]),
  };
}

export function useSalesSummary(filters: SalesFilters, enabled: boolean): Loaded<SalesSummary> {
  const query = summaryQuery(filters.period, todayIso());
  return useLoaded('/sales/summary', query, parseSalesSummary, enabled, `${filters.period}|${String(query.from)}`);
}

const NO_QUERY: Record<string, QueryValue> = {};
export function useDispatchSummary(enabled: boolean): Loaded<DispatchSummary> {
  return useLoaded('/buyers/dispatches/summary', NO_QUERY, parseDispatchSummary, enabled, 'dispatch-summary');
}

const parsePaymentList = (raw: unknown): PaymentView[] | null => (Array.isArray(raw) ? parsePayments(raw) : null);

/** Payments taken against one sale, oldest first. Nothing is fetched until a sale is open. */
export function useSalePayments(saleId: string | null): Loaded<PaymentView[]> {
  return useLoaded(`/sales/${saleId ?? 'none'}/payments`, NO_QUERY, parsePaymentList, saleId !== null, saleId ?? 'none');
}
