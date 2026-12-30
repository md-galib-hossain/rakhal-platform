/**
 * `GET /health/plans` with cursor pages: a sequence guard, a failed refresh keeps the rows, a failed first load is the
 * error state (same loop as `useHealthScreen`).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { NetworkError } from '@rakhal/api-client';
import { useAuth } from '../../auth/AuthProvider.tsx';
import { parsePlanPage, planQuery, type HealthPlan, type PlanKindFilter } from './plans-model.ts';

/** `enabled` false = the tab was never opened: nothing is asked for. */
export function useHealthPlans(kind: PlanKindFilter, search: string, enabled = true) {
  const { client } = useAuth();
  const [load, setLoad] = useState<'loading' | 'ready' | 'offline' | 'error'>('loading');
  const [items, setItems] = useState<HealthPlan[]>([]);
  const [page, setPage] = useState<{ nextCursor: string | null; hasMore: boolean }>({ nextCursor: null, hasMore: false });
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);

  const seq = useRef(0);
  const countRef = useRef(0);
  countRef.current = items.length;

  const fetchPage = useCallback(
    async (cursor: string | null) => {
      const run = (seq.current += 1);
      try {
        const res = await client.get<unknown>('/health/plans', { query: planQuery(kind, search, cursor) });
        if (run !== seq.current) return;
        const parsed = parsePlanPage(res.data, res.meta);
        setItems((prev) => (cursor ? [...prev, ...parsed.items] : parsed.items));
        setPage({ nextCursor: parsed.nextCursor, hasMore: parsed.hasMore });
        setMoreFailed(false);
        setLoad('ready');
      } catch (error) {
        if (run !== seq.current) return;
        if (cursor !== null) setMoreFailed(true);
        else setLoad(countRef.current > 0 ? 'ready' : error instanceof NetworkError ? 'offline' : 'error');
      } finally {
        if (run === seq.current) {
          setLoadingMore(false);
          setRefreshing(false);
        }
      }
    },
    [client, kind, search],
  );

  const reload = useCallback(() => {
    setLoad('loading');
    setItems([]);
    setPage({ nextCursor: null, hasMore: false });
    setMoreFailed(false);
    void fetchPage(null);
  }, [fetchPage]);

  useEffect(() => {
    if (enabled) reload();
  }, [reload, enabled]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    void fetchPage(null);
  }, [fetchPage]);

  const loadMore = useCallback(() => {
    if (!page.hasMore || !page.nextCursor || loadingMore || refreshing) return;
    setLoadingMore(true);
    setMoreFailed(false);
    void fetchPage(page.nextCursor);
  }, [fetchPage, page, loadingMore, refreshing]);

  return { load, items, hasMore: page.hasMore, loadingMore, moreFailed, refreshing, reload, refresh, loadMore };
}
