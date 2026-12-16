/**
 * State for the feeding screen (WP11 / T3, redesigned T-20261216-galib-04). Online-only (ADR-006 section 2): reads
 * `GET /feed/grid`, lists feed items and plans for the add sheet, saves with `POST /feed/grid/confirm`. Nothing is queued.
 *
 * Every animal has her own list of feed lines. A plan only pre-fills them (and tags them "Plan"); anything can be changed,
 * removed or added ("Extra"). A failed save leaves every typed value on screen: the server writes nothing on a refusal.
 */
import { ApiError, NetworkError } from '@rakhal/api-client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { parseInventoryPage, toFeedRow } from '../inventory/inventory-model.ts';
import { useSync } from '../offline/SyncProvider.tsx';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import {
  buildEntries,
  defaultSelection,
  filterByStatus,
  filterCows,
  initialLines,
  mergePlanLines,
  planToLines,
  removeLine,
  sectionOfCow,
  setLineKg,
  shiftDay,
  toPlanOption,
  totalKg,
  upsertLine,
  type FeedFilter,
  type FeedGrid,
  type FeedLine,
  type LineSource,
  type PlanOption,
  type SourceOption,
} from './feed-model.ts';

export interface ConfirmResponse {
  id: string;
  date: string;
  total_actual_kg: number;
  total_actual_cost: number;
}

export type LoadState = 'loading' | 'ready' | 'error';
export type SourcesState = 'idle' | 'loading' | 'ready' | 'error';

function linesFromGrid(grid: FeedGrid): Record<string, FeedLine[]> {
  return Object.fromEntries(grid.cows.map((c) => [c.cattle_id, initialLines(c, sectionOfCow(grid, c.cattle_id))]));
}

export function useFeedScreen(today: string) {
  const { client, permissions } = useAuth();
  const sync = useSync();
  const { t } = useLocale();
  const format = useFormat();

  const [date, setDate] = useState(today);
  const [grid, setGrid] = useState<FeedGrid | null>(null);
  const [load, setLoad] = useState<LoadState>('loading');
  const [linesByCow, setLinesByCow] = useState<Record<string, FeedLine[]>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FeedFilter>('all');
  const [refusals, setRefusals] = useState<Record<string, number | null>>({});
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  const [sources, setSources] = useState<SourceOption[]>([]);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [sourcesState, setSourcesState] = useState<SourcesState>('idle');

  const inFlight = useRef(false); // synchronous guard: a double tap must not double-POST (LESSONS 2026-12-07)
  const requestSeq = useRef(0);

  const offline = sync.snapshot.state === 'offline';
  const canConfirm = can(permissions, 'feed.distribution-log');

  const fetchGrid = useCallback(
    async (day: string) => {
      const seq = ++requestSeq.current;
      setLoad('loading');
      try {
        const res = await client.get<FeedGrid>(`/feed/grid?date=${encodeURIComponent(day)}`);
        if (seq !== requestSeq.current) return; // a newer day was requested
        setGrid(res.data);
        setLinesByCow(linesFromGrid(res.data));
        setSelected(new Set(defaultSelection(res.data)));
        setRefusals({});
        setLoad('ready');
      } catch {
        if (seq !== requestSeq.current) return;
        setLoad('error');
      }
    },
    [client],
  );

  useEffect(() => {
    setFailure(null);
    setSavedMessage(null);
    setExpandedId(null);
    void fetchGrid(date);
  }, [date, fetchGrid]);

  /** Feed items and plans for the add sheet: fetched the first time an animal is opened, kept for the session. */
  const loadSources = useCallback(async () => {
    setSourcesState('loading');
    try {
      const [itemsRes, plansRes] = await Promise.all([
        client.get<unknown>('/inventory/feed-items', { query: { limit: 100 } }),
        client.get<unknown>('/feed/plans', { query: { limit: 100 } }),
      ]);
      const items = parseInventoryPage(itemsRes.data, itemsRes.meta, toFeedRow).items;
      setSources(
        items.map((r) => ({
          id: r.id,
          name: r.name,
          stockKg: r.kgEquivalent ?? (r.unitSymbol === 'kg' ? r.currentStock : null),
        })),
      );
      setPlans(parseInventoryPage(plansRes.data, plansRes.meta, toPlanOption).items);
      setSourcesState('ready');
    } catch {
      setSourcesState('error');
    }
  }, [client]);

  useEffect(() => {
    if (sourcesState === 'idle' && expandedId) void loadSources();
  }, [sourcesState, expandedId, loadSources]);

  const retrySources = useCallback(() => setSourcesState('idle'), []);

  const tick = useCallback((cattleId: string) => {
    setSelected((prev) => (prev.has(cattleId) ? prev : new Set(prev).add(cattleId)));
  }, []);

  const toggleSelected = useCallback((cattleId: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(cattleId)) next.delete(cattleId);
      else next.add(cattleId);
      return next;
    });
  }, []);

  const changeKg = useCallback(
    (cattleId: string, key: string, kg: number | null) => {
      setSavedMessage(null);
      tick(cattleId);
      setLinesByCow((prev) => ({ ...prev, [cattleId]: setLineKg(prev[cattleId] ?? [], key, kg) }));
    },
    [tick],
  );

  const dropLine = useCallback((cattleId: string, key: string) => {
    setSavedMessage(null);
    setLinesByCow((prev) => ({ ...prev, [cattleId]: removeLine(prev[cattleId] ?? [], key) }));
  }, []);

  const addSource = useCallback(
    (cattleId: string, source: SourceOption) => {
      setSavedMessage(null);
      tick(cattleId);
      const ref: LineSource = { sourceType: 'FEED_ITEM', itemId: source.id };
      setLinesByCow((prev) => ({ ...prev, [cattleId]: upsertLine(prev[cattleId] ?? [], ref, source.name, null) }));
    },
    [tick],
  );

  const applyPlan = useCallback(
    (cattleId: string, plan: PlanOption) => {
      setSavedMessage(null);
      tick(cattleId);
      const names = new Map(sources.map((s) => [s.id, s.name]));
      const lines = planToLines(plan).map((l) => ({
        ...l,
        name: l.source ? (names.get(l.source.itemId) ?? l.name) : l.name,
      }));
      setLinesByCow((prev) => ({ ...prev, [cattleId]: mergePlanLines(prev[cattleId] ?? [], lines) }));
    },
    [tick, sources],
  );

  const setRefusal = useCallback((cattleId: string, kg: number | null) => {
    setRefusals((prev) => ({ ...prev, [cattleId]: kg }));
  }, []);

  const cows = useMemo(() => grid?.cows ?? [], [grid]);
  const visibleCows = useMemo(() => filterCows(filterByStatus(cows, filter), search), [cows, filter, search]);
  const selectedIds = useMemo(() => cows.filter((c) => selected.has(c.cattle_id)).map((c) => c.cattle_id), [cows, selected]);
  const entries = useMemo(() => buildEntries(selectedIds, linesByCow, refusals), [selectedIds, linesByCow, refusals]);
  const selectedTotalKg = useMemo(
    () => Math.round(selectedIds.reduce((sum, id) => sum + totalKg(linesByCow[id] ?? []), 0) * 100) / 100,
    [selectedIds, linesByCow],
  );
  const fedCount = useMemo(() => cows.filter((c) => (c.confirmed_offered_kg ?? 0) > 0).length, [cows]);

  const confirm = useCallback(async () => {
    if (inFlight.current || offline || !canConfirm || entries.length === 0) return;
    inFlight.current = true;
    setSubmitting(true);
    setFailure(null);
    setSavedMessage(null);
    try {
      const res = await client.post<ConfirmResponse>('/feed/grid/confirm', { date, entries });
      await fetchGrid(date);
      setSavedMessage(t('feed.confirmed', { cost: format.money(res.data.total_actual_cost, { fractionDigits: 2 }) }));
    } catch (e) {
      const reason =
        e instanceof ApiError && e.message
          ? e.message
          : e instanceof NetworkError
            ? t('feed.offlineReason')
            : t('feed.confirmFailedGeneric');
      setFailure(t('feed.confirmFailed', { reason })); // entries stay: nothing was written
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }, [entries, client, date, offline, canConfirm, fetchGrid, t, format]);

  const isToday = date === today;

  return {
    date,
    isToday,
    goPrev: () => setDate((d) => shiftDay(d, -1)),
    goNext: () => setDate((d) => (d >= today ? d : shiftDay(d, 1))),
    grid,
    load,
    retry: () => void fetchGrid(date),
    cows,
    visibleCows,
    linesByCow,
    selected,
    /** Ticked animals that have something to feed: what "Save daily feeding" would write. */
    savableCount: entries.length,
    tickedCount: selectedIds.length,
    selectedTotalKg,
    fedCount,
    pendingCount: cows.length - fedCount,
    toggleSelected,
    expandedId,
    setExpandedId,
    search,
    setSearch,
    filter,
    setFilter,
    refusals,
    setRefusal,
    changeKg,
    dropLine,
    addSource,
    applyPlan,
    sources,
    plans,
    sourcesState,
    retrySources,
    confirm,
    submitting,
    failure,
    savedMessage,
    offline,
    canConfirm,
  };
}
