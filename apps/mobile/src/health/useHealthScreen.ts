/**
 * Healthcare page data (T4): `GET /health/sick-bay` (cursor pages) plus the figures of the web stat strip
 * (`/health/dashboard`, running `/health/rounds`). Same fetch loop as `useTasksScreen`: a sequence guard, a failed
 * refresh keeps the rows, a failed first load is the error state. A queued report that leaves the phone refreshes.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { NetworkError } from '@rakhal/api-client';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useSync } from '../offline/SyncProvider.tsx';
import {
  buildSickBayQuery,
  lateSteps,
  parseDashboard,
  parseSickBayPage,
  type HealthPriority,
  type HealthSummary,
  type SickCase,
  type StatusFilter,
} from './health-model.ts';

export function useHealthScreen(status: StatusFilter, priority: HealthPriority | null, search: string) {
  const { client } = useAuth();
  const { snapshot } = useSync();

  const [load, setLoad] = useState<'loading' | 'ready' | 'offline' | 'error'>('loading');
  const [items, setItems] = useState<SickCase[]>([]);
  const [summary, setSummary] = useState<HealthSummary | null>(null);
  const [late, setLate] = useState<number | null>(null);
  const [page, setPage] = useState<{ nextCursor: string | null; hasMore: boolean }>({ nextCursor: null, hasMore: false });
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const seq = useRef(0);
  const countRef = useRef(0);
  countRef.current = items.length;

  const fetchSummary = useCallback(async () => {
    // Each figure is independent: one failing leaves the other as it was ("-" when never loaded).
    await Promise.all([
      client
        .get<unknown>('/health/dashboard')
        .then((res) => setSummary(parseDashboard(res.data)))
        .catch(() => undefined),
      client
        .get<unknown>('/health/rounds', { query: { status: 'RUNNING', limit: 100 } })
        .then((res) => setLate(lateSteps(res.data)))
        .catch(() => undefined),
    ]);
  }, [client]);

  const fetchPage = useCallback(
    async (cursor: string | null) => {
      const run = (seq.current += 1);
      try {
        const res = await client.get<unknown>('/health/sick-bay', { query: buildSickBayQuery(status, priority, search, cursor) });
        if (run !== seq.current) return;
        const parsed = parseSickBayPage(res.data, res.meta);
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
    [client, status, priority, search],
  );

  useEffect(() => {
    setLoad('loading');
    setItems([]);
    setPage({ nextCursor: null, hasMore: false });
    setMoreFailed(false);
    void fetchPage(null);
  }, [fetchPage, attempt]);

  useEffect(() => {
    void fetchSummary();
  }, [fetchSummary, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  const refresh = useCallback(() => {
    setRefreshing(true);
    void fetchSummary();
    void fetchPage(null);
  }, [fetchPage, fetchSummary]);

  // Fewer writes waiting = something reached the server: show it.
  const waiting = useRef(snapshot.waiting);
  useEffect(() => {
    if (snapshot.waiting < waiting.current) refresh();
    waiting.current = snapshot.waiting;
  }, [snapshot.waiting, refresh]);

  const loadMore = useCallback(() => {
    if (!page.hasMore || !page.nextCursor || loadingMore || refreshing) return;
    setLoadingMore(true);
    setMoreFailed(false);
    void fetchPage(page.nextCursor);
  }, [fetchPage, page, loadingMore, refreshing]);

  return { load, items, summary, late, hasMore: page.hasMore, loadingMore, moreFailed, refreshing, reload, refresh, loadMore };
}
