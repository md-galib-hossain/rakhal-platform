/**
 * State for the feed grid screen (WP11 / T3). Online-only (ADR-006 section 2): reads `GET /feed/grid`, confirms with
 * `POST /feed/grid/confirm`. Nothing here is queued. A failed confirm leaves every typed refusal on screen so the
 * user can retry without re-entering; the server writes nothing on a refusal (stock is checked before any write).
 */
import { ApiError, NetworkError } from '@rakhal/api-client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useSync } from '../offline/SyncProvider.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { can } from '../permissions/can.ts';
import {
  buildConfirmEntries,
  cowsOfSection,
  filterCows,
  pendingCows,
  shiftDay,
  type FeedCow,
  type FeedGrid,
  type FeedSection,
} from './feed-model.ts';

export interface ConfirmResponse {
  id: string;
  date: string;
  total_actual_kg: number;
  total_actual_cost: number;
}

export type LoadState = 'loading' | 'ready' | 'error';

export function useFeedScreen(today: string) {
  const { client, permissions } = useAuth();
  const sync = useSync();
  const { t } = useLocale();
  const format = useFormat();

  const [date, setDate] = useState(today);
  const [grid, setGrid] = useState<FeedGrid | null>(null);
  const [load, setLoad] = useState<LoadState>('loading');
  const [sectionId, setSectionId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [refusals, setRefusals] = useState<Record<string, number | null>>({});
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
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
        setLoad('ready');
        setSectionId((prev) =>
          prev && res.data.sections.some((s) => s.id === prev) ? prev : (res.data.sections[0]?.id ?? null),
        );
      } catch {
        if (seq !== requestSeq.current) return;
        setLoad('error');
      }
    },
    [client],
  );

  useEffect(() => {
    setRefusals({});
    setFailure(null);
    setSavedMessage(null);
    void fetchGrid(date);
  }, [date, fetchGrid]);

  const section: FeedSection | null = useMemo(
    () => grid?.sections.find((s) => s.id === sectionId) ?? null,
    [grid, sectionId],
  );
  const sectionCows: FeedCow[] = useMemo(
    () => (grid && sectionId ? cowsOfSection(grid, sectionId) : []),
    [grid, sectionId],
  );
  const visibleCows = useMemo(() => filterCows(sectionCows, search), [sectionCows, search]);
  const pendingCount = useMemo(() => (section ? pendingCows(section, sectionCows).length : 0), [section, sectionCows]);

  const setRefusal = useCallback((cattleId: string, kg: number | null) => {
    setRefusals((prev) => ({ ...prev, [cattleId]: kg }));
  }, []);

  const confirm = useCallback(async () => {
    if (!section || inFlight.current || offline || !canConfirm) return;
    const entries = buildConfirmEntries(section, sectionCows, refusals);
    if (entries.length === 0) return;
    inFlight.current = true;
    setSubmitting(true);
    setFailure(null);
    setSavedMessage(null);
    try {
      const res = await client.post<ConfirmResponse>('/feed/grid/confirm', { date, entries });
      setSavedMessage(t('feed.confirmed', { cost: format.money(res.data.total_actual_cost, { fractionDigits: 2 }) }));
      setRefusals({});
      await fetchGrid(date);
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
  }, [section, sectionCows, refusals, client, date, offline, canConfirm, fetchGrid, t, format]);

  const isToday = date === today;

  return {
    date,
    isToday,
    goPrev: () => setDate((d) => shiftDay(d, -1)),
    goNext: () => setDate((d) => (d >= today ? d : shiftDay(d, 1))),
    grid,
    load,
    retry: () => void fetchGrid(date),
    sectionId,
    setSectionId,
    section,
    visibleCows,
    sectionCowCount: sectionCows.length,
    pendingCount,
    search,
    setSearch,
    refusals,
    setRefusal,
    confirm,
    submitting,
    failure,
    savedMessage,
    offline,
    canConfirm,
  };
}
