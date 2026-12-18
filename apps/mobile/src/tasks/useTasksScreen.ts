/**
 * Tasks hub data hook (WP12, T2): one online list over `GET /tasks` for the active tab, search and filters.
 * Same fetch loop as `useInventoryScreen` / `EventsHistoryTab`: a request-sequence guard so a slow answer for an old
 * query never overwrites a newer one, cursor append, pull-to-refresh, and a failed refresh keeps the rows on screen
 * (a failed FIRST load is the error state with retry). The farm-wide counters ride the first page only, so the last
 * trusted values are kept while a later page or a failed reload comes back without them (never a fake zero).
 * A task completed offline (outbox flush bumps `versions.tasks`) refreshes the list when the tab regains focus.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import type { CowTaskItem } from '../cattle/cattle-detail-model.ts';
import { useSafeFocusEffect, useSync } from '../offline/SyncProvider.tsx';
import {
  buildTaskQuery,
  parseTasksPage,
  type TaskFilters,
  type TaskHighlights,
  type TaskTab,
} from './tasks-model.ts';

export type TasksStatus = 'loading' | 'ready' | 'error';

export interface TasksScreenData {
  status: TasksStatus;
  items: CowTaskItem[];
  highlights: TaskHighlights | null;
  hasMore: boolean;
  loadingMore: boolean;
  refreshing: boolean;
  /** A failed "load more": the loaded rows stay, the footer offers a retry. */
  moreFailed: boolean;
  /** First load again (skeleton). */
  reload: () => void;
  /** Pull-to-refresh: keeps the rows while the request runs. */
  refresh: () => void;
  loadMore: () => void;
}

export function useTasksScreen(tab: TaskTab, search: string, filters: TaskFilters): TasksScreenData {
  const { client } = useAuth();
  const { versions } = useSync();
  const lastSeenTasksRef = useRef(versions.tasks);

  const [status, setStatus] = useState<TasksStatus>('loading');
  const [items, setItems] = useState<CowTaskItem[]>([]);
  const [highlights, setHighlights] = useState<TaskHighlights | null>(null);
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
        const res = await client.get<unknown>('/tasks', {
          query: buildTaskQuery(tab, search, filters, cursor, new Date()),
        });
        if (run !== seq.current) return;
        const parsed = parseTasksPage(res.data, res.meta);
        setItems((prev) => (cursor ? [...prev, ...parsed.items] : parsed.items));
        setPage({ nextCursor: parsed.nextCursor, hasMore: parsed.hasMore });
        if (parsed.highlights) setHighlights(parsed.highlights);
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
    [client, tab, search, filters],
  );

  // A new tab / search / filter / retry starts from the skeleton.
  useEffect(() => {
    setStatus('loading');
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

  const loadMore = useCallback(() => {
    if (!page.hasMore || !page.nextCursor || loadingMore) return;
    setLoadingMore(true);
    setMoreFailed(false);
    void fetchPage(page.nextCursor);
  }, [fetchPage, page, loadingMore]);

  useSafeFocusEffect(
    useCallback(() => {
      if (versions.tasks !== lastSeenTasksRef.current) {
        lastSeenTasksRef.current = versions.tasks;
        refresh();
      }
    }, [versions.tasks, refresh]),
  );

  return { status, items, highlights, hasMore: page.hasMore, loadingMore, refreshing, moreFailed, reload, refresh, loadMore };
}
