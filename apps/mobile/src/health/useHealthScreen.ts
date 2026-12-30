/**
 * Sick animals tab data: `GET /health/sick-bay` (cursor pages). Same fetch loop as `useTasksScreen`: a sequence guard,
 * a failed refresh keeps the rows, a failed first load is the error state. A queued report that leaves the phone
 * refreshes.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { NetworkError } from '@rakhal/api-client';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useSync } from '../offline/SyncProvider.tsx';
import {
  appendNew,
  buildSickBayQuery,
  parseSickBayPage,
  type HealthPriority,
  type SickCase,
  type StatusFilter,
} from './health-model.ts';

export function useHealthScreen(status: StatusFilter, priority: HealthPriority | null, search: string) {
  const { client } = useAuth();
  const { snapshot } = useSync();

  const [load, setLoad] = useState<'loading' | 'ready' | 'offline' | 'error'>('loading');
  const [items, setItems] = useState<SickCase[]>([]);
  const [page, setPage] = useState<{ nextCursor: string | null; hasMore: boolean }>({ nextCursor: null, hasMore: false });
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const seq = useRef(0);
  // The cursor already asked for. A ref: the list calls `loadMore` again before the state below has rendered.
  const asked = useRef<string | null>(null);
  const countRef = useRef(0);
  countRef.current = items.length;

  const fetchPage = useCallback(
    async (cursor: string | null) => {
      const run = (seq.current += 1);
      if (cursor === null) asked.current = null;
      try {
        const res = await client.get<unknown>('/health/sick-bay', { query: buildSickBayQuery(status, priority, search, cursor) });
        if (run !== seq.current) return;
        const parsed = parseSickBayPage(res.data, res.meta);
        if (cursor === null) asked.current = null;
        setItems((prev) => (cursor ? appendNew(prev, parsed.items, (row) => row.id) : parsed.items));
        setPage({ nextCursor: parsed.nextCursor, hasMore: parsed.hasMore });
        setMoreFailed(false);
        setLoad('ready');
      } catch (error) {
        if (run !== seq.current) return;
        if (cursor !== null) {
          asked.current = null;
          setMoreFailed(true);
        } else setLoad(countRef.current > 0 ? 'ready' : error instanceof NetworkError ? 'offline' : 'error');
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

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  const refresh = useCallback(() => {
    setRefreshing(true);
    void fetchPage(null);
  }, [fetchPage]);

  // Fewer writes waiting = something reached the server: show it.
  const waiting = useRef(snapshot.waiting);
  useEffect(() => {
    if (snapshot.waiting < waiting.current) refresh();
    waiting.current = snapshot.waiting;
  }, [snapshot.waiting, refresh]);

  const loadMore = useCallback(() => {
    if (!page.hasMore || !page.nextCursor || asked.current === page.nextCursor || refreshing) return;
    asked.current = page.nextCursor;
    setLoadingMore(true);
    setMoreFailed(false);
    void fetchPage(page.nextCursor);
  }, [fetchPage, page, refreshing]);

  return { load, items, hasMore: page.hasMore, loadingMore, moreFailed, refreshing, reload, refresh, loadMore };
}
