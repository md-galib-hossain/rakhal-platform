/**
 * Data for the Reproduction screen (online only): the dashboard (highlights, needs attention, forecast) and the cursor
 * paged cow list. Same fetch loop as `useTasksScreen`: a sequence guard drops a slow answer for an old filter, a failed
 * refresh keeps what is on screen, and coming back to the screen (after recording an event) refetches silently.
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { parseCowPage, parseDashboard, type CowFilter, type CowRow, type ReproDashboard } from './reproduction-model.ts';

export type LoadStatus = 'loading' | 'ready' | 'error';

const PAGE_SIZE = 20;

export function useReproductionScreen(filter: CowFilter) {
  const { client } = useAuth();

  const [dashboard, setDashboard] = useState<ReproDashboard | null>(null);
  const [dashboardStatus, setDashboardStatus] = useState<LoadStatus>('loading');
  const [cows, setCows] = useState<CowRow[]>([]);
  const [cowsStatus, setCowsStatus] = useState<LoadStatus>('loading');
  const [page, setPage] = useState<{ nextCursor: string | null; hasMore: boolean }>({ nextCursor: null, hasMore: false });
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const dashboardSeq = useRef(0);
  const cowsSeq = useRef(0);
  const focusedOnce = useRef(false);
  const firstPageInFlight = useRef(false);

  const loadDashboard = useCallback(async () => {
    const run = (dashboardSeq.current += 1);
    try {
      const res = await client.get<unknown>('/reproduction/dashboard');
      if (run !== dashboardSeq.current) return;
      setDashboard(parseDashboard(res.data));
      setDashboardStatus('ready');
    } catch {
      if (run !== dashboardSeq.current) return;
      setDashboardStatus((s) => (s === 'ready' ? 'ready' : 'error'));
    }
  }, [client]);

  const loadCows = useCallback(
    async (cursor: string | null) => {
      const run = (cowsSeq.current += 1);
      firstPageInFlight.current = cursor === null;
      try {
        const res = await client.get<unknown>('/reproduction/cows', {
          query: {
            limit: PAGE_SIZE,
            status: filter === 'all' ? undefined : filter,
            cursor: cursor ?? undefined,
          },
        });
        if (run !== cowsSeq.current) return;
        const parsed = parseCowPage(res.data, res.meta);
        setCows((prev) => (cursor ? [...prev, ...parsed.items] : parsed.items));
        setPage({ nextCursor: parsed.nextCursor, hasMore: parsed.hasMore });
        setMoreFailed(false);
        setCowsStatus('ready');
      } catch {
        if (run !== cowsSeq.current) return;
        if (cursor !== null) setMoreFailed(true);
        else setCowsStatus((s) => (s === 'ready' ? 'ready' : 'error'));
      } finally {
        if (run === cowsSeq.current) {
          firstPageInFlight.current = false;
          setLoadingMore(false);
        }
      }
    },
    [client, filter],
  );

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    setCowsStatus('loading');
    setCows([]);
    setPage({ nextCursor: null, hasMore: false });
    setMoreFailed(false);
    void loadCows(null);
  }, [loadCows]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([loadDashboard(), loadCows(null)]);
    setRefreshing(false);
  }, [loadDashboard, loadCows]);

  const retry = useCallback(() => {
    setDashboardStatus((s) => (s === 'ready' ? s : 'loading'));
    setCowsStatus((s) => (s === 'ready' ? s : 'loading'));
    void loadDashboard();
    void loadCows(null);
  }, [loadDashboard, loadCows]);

  const loadMore = useCallback(() => {
    if (!page.hasMore || !page.nextCursor || loadingMore || firstPageInFlight.current) return;
    setLoadingMore(true);
    setMoreFailed(false);
    void loadCows(page.nextCursor);
  }, [loadCows, page, loadingMore]);

  // Read through a ref so a filter change (new `loadCows`) does not count as a second focus and fetch twice.
  const loaders = useRef({ loadDashboard, loadCows });
  loaders.current = { loadDashboard, loadCows };

  useFocusEffect(
    useCallback(() => {
      if (!focusedOnce.current) {
        focusedOnce.current = true;
        return;
      }
      void loaders.current.loadDashboard();
      void loaders.current.loadCows(null);
    }, []),
  );

  return {
    dashboard,
    dashboardStatus,
    cows,
    cowsStatus,
    hasMore: page.hasMore,
    loadingMore,
    moreFailed,
    refreshing,
    refresh,
    retry,
    loadMore,
  };
}
