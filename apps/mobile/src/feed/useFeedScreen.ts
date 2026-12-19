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
import type { PickerDayEntry } from '../components/picker/DateRangePicker.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { parseInventoryPage, toFeedRow } from '../inventory/inventory-model.ts';
import { useSync } from '../offline/SyncProvider.tsx';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import {
  buildEntries,
  defaultSelection,
  filterByStatus,
  feedCalendarEntries,
  filterCows,
  initialLines,
  mergePlanLines,
  needsFeed,
  planToLines,
  removeLine,
  toggleSourceLine,
  sectionOfCow,
  setLineKg,
  toPlanOption,
  totalKg,
  upsertLine,
  type FeedCalendarDay,
  type FeedFilter,
  type FeedGrid,
  type FeedLine,
  type LineSource,
  type PlanOption,
  toSourceOption,
  type SourceOption,
} from './feed-model.ts';

export interface ConfirmResponse {
  id: string;
  date: string;
  total_actual_kg: number;
  total_actual_cost: number;
}

/** How long the "saved" / "not saved" message stays above the Save button before it hides itself. */
export const FEED_MESSAGE_MS = 10_000;

export type LoadState = 'loading' | 'ready' | 'error';
export type SourcesState = 'idle' | 'loading' | 'ready' | 'error';

function linesFromGrid(grid: FeedGrid): Record<string, FeedLine[]> {
  return Object.fromEntries(grid.cows.map((c) => [c.cattle_id, initialLines(c, sectionOfCow(grid, c.cattle_id))]));
}

function planNamesFromGrid(grid: FeedGrid): Record<string, string | null> {
  return Object.fromEntries(grid.cows.map((c) => [c.cattle_id, sectionOfCow(grid, c.cattle_id)?.plan_name ?? null]));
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
  const [planNames, setPlanNames] = useState<Record<string, string | null>>({});
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FeedFilter>('all');
  const [refusals, setRefusals] = useState<Record<string, number | null>>({});
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  const [calendarDays, setCalendarDays] = useState<PickerDayEntry[]>([]);
  const calendarSeq = useRef(0);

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
        setPlanNames(planNamesFromGrid(res.data));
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
    void fetchGrid(date);
  }, [date, fetchGrid]);

  // The result messages above the Save button clear themselves; the close button clears them sooner. A new message
  // (even with the same text) is set after `null`, so each one gets its own full window.
  useEffect(() => {
    if (failure === null) return;
    const timer = setTimeout(() => setFailure(null), FEED_MESSAGE_MS);
    return () => clearTimeout(timer);
  }, [failure]);
  useEffect(() => {
    if (savedMessage === null) return;
    const timer = setTimeout(() => setSavedMessage(null), FEED_MESSAGE_MS);
    return () => clearTimeout(timer);
  }, [savedMessage]);
  /** Dots for the month the date picker shows (`YYYY-MM`). A failed or offline call just leaves the dots off. */
  const loadCalendar = useCallback(
    (month: string) => {
      const seq = ++calendarSeq.current;
      void client
        .get<{ days?: FeedCalendarDay[] }>('/feed/grid/calendar', { query: { month } })
        .then((res) => {
          if (seq !== calendarSeq.current) return;
          setCalendarDays(Array.isArray(res.data?.days) ? feedCalendarEntries(res.data.days) : []);
        })
        .catch(() => {
          if (seq === calendarSeq.current) setCalendarDays([]);
        });
    },
    [client],
  );
  const dismissFailure = useCallback(() => setFailure(null), []);
  const dismissSaved = useCallback(() => setSavedMessage(null), []);

  /** Feed items and plans for the add sheet: fetched once the grid has loaded, kept for the session. */
  const loadSources = useCallback(
    async (silent = false) => {
      if (!silent) setSourcesState('loading');
      try {
        // The formulation list: every live item incl. zero stock (cap 500, not paginated), so a pick is never stock-gated.
        const [itemsRes, plansRes] = await Promise.all([
          client.get<unknown>('/inventory/feed-items/formulation'),
          client.get<unknown>('/feed/plans', { query: { limit: 100 } }),
        ]);
        setSources(parseInventoryPage(itemsRes.data, itemsRes.meta, toFeedRow).items.map(toSourceOption));
        setPlans(parseInventoryPage(plansRes.data, plansRes.meta, toPlanOption).items);
        setSourcesState('ready');
      } catch {
        if (!silent) setSourcesState('error');
      }
    },
    [client],
  );

  useEffect(() => {
    if (sourcesState === 'idle' && load === 'ready') void loadSources();
  }, [sourcesState, load, loadSources]);

  const retrySources = useCallback(() => setSourcesState('idle'), []);

  /** A feed item was just created from the picker: refresh the list quietly (it now holds the item). */
  const refreshSources = useCallback(() => loadSources(true), [loadSources]);
  const canCreateItem = can(permissions, 'inventory.create');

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
      setPlanNames((prev) => ({ ...prev, [cattleId]: plan.name }));
    },
    [tick, sources],
  );

  /** "Remove all" for one animal: no feed lines and no plan, for this day only. The shared plan and the other animals are not touched. */
  const removePlan = useCallback((cattleId: string) => {
    setSavedMessage(null);
    setLinesByCow((prev) => ({ ...prev, [cattleId]: [] }));
    setPlanNames((prev) => ({ ...prev, [cattleId]: null }));
  }, []);

  /** The picker's checkbox for a feed item. */
  const toggleSource = useCallback(
    (cattleId: string, source: SourceOption) => {
      setSavedMessage(null);
      tick(cattleId);
      const ref: LineSource = { sourceType: 'FEED_ITEM', itemId: source.id };
      setLinesByCow((prev) => ({ ...prev, [cattleId]: toggleSourceLine(prev[cattleId] ?? [], ref, source.name) }));
    },
    [tick],
  );

  /** Cancel in the picker: put one animal back exactly as she was when it opened (lines, plan, tick). */
  const restoreCow = useCallback((cattleId: string, snap: { lines: FeedLine[]; planName: string | null; ticked: boolean }) => {
    setSavedMessage(null);
    setLinesByCow((prev) => ({ ...prev, [cattleId]: snap.lines }));
    setPlanNames((prev) => ({ ...prev, [cattleId]: snap.planName }));
    setSelected((prev) => {
      const next = new Set(prev);
      if (snap.ticked) next.add(cattleId);
      else next.delete(cattleId);
      return next;
    });
  }, []);

  const clearLines = useCallback((cattleId: string) => {
    setSavedMessage(null);
    setLinesByCow((prev) => ({ ...prev, [cattleId]: [] }));
  }, []);

  /** Select all / clear all for the given animals (the screen passes every listed one: fed, partly fed or not). */
  const setSelectedMany = useCallback((ids: readonly string[], on: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }, []);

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
  /** Animals whose nutrient need for the day is met (not just "fed once"). */
  const fedCount = useMemo(() => cows.filter((c) => !needsFeed(c)).length, [cows]);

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
    setDate: (d: string) => setDate(d > today ? today : d),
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
    planNames,
    removePlan,
    toggleSource,
    clearLines,
    restoreCow,
    setSelectedMany,
    calendarDays,
    loadCalendar,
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
    refreshSources,
    canCreateItem,
    confirm,
    submitting,
    failure,
    savedMessage,
    dismissFailure,
    dismissSaved,
    offline,
    canConfirm,
  };
}
