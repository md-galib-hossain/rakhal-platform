/**
 * One online, cursor-paged list (T-20261221-galib-01). The same loop as `useTasksScreen`: a request-sequence guard so a
 * slow answer for an old query never overwrites a newer one, cursor append, pull-to-refresh that keeps the rows, a failed
 * "load more" that keeps them and offers a retry, and a failed first load that is the error state. Online only: the
 * formulator reads live stock and prices, so there is no offline cache for it (ADR-006 section 2 lists no feed write).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import type { InventoryPage } from '../inventory/inventory-model.ts';

export type PagedStatus = 'loading' | 'ready' | 'error';

export interface PagedList<T> {
  status: PagedStatus;
  items: T[];
  hasMore: boolean;
  loadingMore: boolean;
  refreshing: boolean;
  moreFailed: boolean;
  /** Why the first load failed (status `error`), for screens that treat some answers differently (403). */
  error: unknown;
  /** First load again (skeleton). */
  reload: () => void;
  /** Pull-to-refresh: keeps the rows while the request runs. */
  refresh: () => void;
  loadMore: () => void;
}

export interface PagedListSpec<T> {
  path: string;
  /** Called with the cursor of the page to fetch (null = first page). Must be stable per query (useCallback/useMemo). */
  buildQuery: (cursor: string | null) => Record<string, string | number | boolean | null | undefined>;
  parse: (data: unknown, meta: unknown) => InventoryPage<T>;
  /** False = do not fetch (a closed sheet). */
  enabled?: boolean;
}

export function usePagedList<T>({ path, buildQuery, parse, enabled = true }: PagedListSpec<T>): PagedList<T> {
  const { client } = useAuth();
  const [status, setStatus] = useState<PagedStatus>('loading');
  const [items, setItems] = useState<T[]>([]);
  const [page, setPage] = useState<{ nextCursor: string | null; hasMore: boolean }>({ nextCursor: null, hasMore: false });
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  const seq = useRef(0);
  const countRef = useRef(0);
  countRef.current = items.length;

  const fetchPage = useCallback(
    async (cursor: string | null): Promise<void> => {
      const run = (seq.current += 1);
      try {
        const res = await client.get<unknown>(path, { query: buildQuery(cursor) });
        if (run !== seq.current) return;
        const parsed = parse(res.data, res.meta);
        setItems((prev) => (cursor ? [...prev, ...parsed.items] : parsed.items));
        setPage({ nextCursor: parsed.nextCursor, hasMore: parsed.hasMore });
        setMoreFailed(false);
        setStatus('ready');
      } catch (cause) {
        if (run !== seq.current) return;
        if (cursor !== null) setMoreFailed(true);
        else {
          setError(cause);
          setStatus(countRef.current > 0 ? 'ready' : 'error');
        }
      } finally {
        if (run === seq.current) {
          setLoadingMore(false);
          setRefreshing(false);
        }
      }
    },
    [client, path, buildQuery, parse],
  );

  // A new query / retry starts from the skeleton.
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
    if (!page.hasMore || !page.nextCursor || loadingMore) return;
    setLoadingMore(true);
    setMoreFailed(false);
    void fetchPage(page.nextCursor);
  }, [fetchPage, page, loadingMore]);

  return { status, items, hasMore: page.hasMore, loadingMore, refreshing, moreFailed, error, reload, refresh, loadMore };
}
