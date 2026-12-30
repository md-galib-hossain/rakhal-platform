/**
 * One animal's detail & workspace (WP9 & Animal Workspace).
 * Cached row displays immediately; live profile + overview + tab data replace it once loaded.
 * Resilient to individual endpoint failures (e.g. finance permission required or non-female animal).
 */
import { ApiError, NetworkError } from '@rakhal/api-client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useSync } from '../offline/SyncProvider.tsx';
import { can } from '../permissions/can.ts';
import { toCattleItem, toPhoto, type CattlePhoto } from './cattle-model.ts';
import {
  fromCacheItem,
  parseCattleFeedProgram,
  parseCowTasks,
  parseDmiComparison,
  parseFeedIntakeTrend,
  parseFeedRequirement,
  parseFeedRequirementDetail,
  parseFinance,
  parseHealthSummary,
  parseOverview,
  parsePedigree,
  parseProfile,
  parseReproductionSummary,
  parseResolvedRation,
  parseTimelineEvents,
  parseUpcomingEvents,
  type CattleDetail,
  type CowTaskItem,
} from './cattle-detail-model.ts';

function filterCowOpenTasks(tasks: CowTaskItem[], cattleId: string): CowTaskItem[] {
  return tasks.filter(
    (t) =>
      (t.relatedCattleId === cattleId || t.cattleIds.includes(cattleId)) &&
      (t.status === 'PENDING' || t.status === 'IN_PROGRESS' || t.status === 'BLOCKED'),
  );
}

export type CattleDetailState =
  | { phase: 'loading' }
  | { phase: 'notFound' }
  | { phase: 'error' }
  | {
      phase: 'ready';
      detail: CattleDetail;
      source: 'online' | 'cache';
      /** Why the cached row is shown instead of live data; null when live. */
      notice: 'offline' | 'failed' | null;
    };

export interface FinanceQueryParams {
  from?: string;
  to?: string;
  allTime?: boolean;
}

export interface UseCattleDetailResult {
  state: CattleDetailState;
  /** When the offline cache was last filled (for the "last updated" note). */
  lastSyncedAt: number | null;
  financeLoading: boolean;
  attempt: number;
  reload(): void;
  /** Apply an upload or removal at once, so a failed reload cannot bring the old photo back. */
  patchPhoto(photo: CattlePhoto | null): void;
  refreshTasks(): Promise<void>;
  refreshFeeding(): Promise<void>;
  ensureFinanceLoaded(): Promise<void>;
  refreshFinance(params: FinanceQueryParams): Promise<void>;
}

export function useCattleDetail(id: string): UseCattleDetailResult {
  const { client, user, permissions } = useAuth();
  const canReadTeam = can(permissions, 'team.read');
  const canReadTasks = can(permissions, 'task.read');
  const canReadFinance = can(permissions, 'finance.read');
  const sync = useSync();
  const readRow = useRef(sync.readCacheRow);
  readRow.current = sync.readCacheRow;
  const readCacheRef = useRef(sync.readCache);
  readCacheRef.current = sync.readCache;
  const ready = sync.ready;

  const [state, setState] = useState<CattleDetailState>({ phase: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [financeLoading, setFinanceLoading] = useState(false);
  const cached = useRef<CattleDetail | null>(null);
  /** Latest photo heard from the server, for reloads where `/cattle/:id` fails. */
  const serverPhoto = useRef<{ id: string; photo: CattlePhoto | null } | null>(null);
  const live = useRef(false);
  const failure = useRef<'offline' | 'failed' | null>(null);
  const financeStatusRef = useRef<'idle' | 'loading' | 'loaded'>('idle');

  // Cache: shown at once (no spinner on a known animal), unless live data already arrived.
  useEffect(() => {
    if (!ready) return undefined;
    let cancelled = false;
    void (async () => {
      try {
        const [row, cachedTaskRows] = await Promise.all([
          readRow.current('cattle', id),
          readCacheRef.current('tasks', { limit: 100 }).catch(() => [] as Record<string, unknown>[]),
        ]);
        const item = row ? toCattleItem(row) : null;
        if (item) {
          const base = fromCacheItem(item, Date.now());
          base.tasks = filterCowOpenTasks(parseCowTasks(cachedTaskRows), id);
          cached.current = base;
        } else {
          cached.current = null;
        }
      } catch {
        cached.current = null;
      }
      if (cancelled || live.current || !cached.current) return;
      setState((prev) =>
        prev.phase === 'loading' || prev.phase === 'error'
          ? { phase: 'ready', detail: cached.current!, source: 'cache', notice: failure.current }
          : prev,
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [id, ready]);

  // Live: independent of the cache, so the database opening late never repeats the requests.
  useEffect(() => {
    let cancelled = false;
    const now = Date.now();
    live.current = false;
    failure.current = null;
    financeStatusRef.current = 'idle';
    setFinanceLoading(false);
    if (!id) {
      setState({ phase: 'notFound' });
      return undefined;
    }
    setState((prev) => (prev.phase === 'ready' ? prev : { phase: 'loading' }));

    void (async () => {
      const encId = encodeURIComponent(id);
      const [profileRes, detailRes, overviewRes] = await Promise.allSettled([
        client.get<unknown>(`/cattle/${encId}/profile`),
        client.get<unknown>(`/cattle/${encId}`),
        client.get<unknown>(`/cattle/${encId}/overview`),
      ]);
      if (cancelled) return;

      if (profileRes.status === 'fulfilled') {
        const parsed = parseProfile(profileRes.value.data, now);
        if (parsed) {
          live.current = true;
          const overview = overviewRes.status === 'fulfilled' ? parseOverview(overviewRes.value.data) : null;
          const rawDetail =
            detailRes.status === 'fulfilled' &&
            typeof detailRes.value.data === 'object' &&
            detailRes.value.data !== null &&
            !Array.isArray(detailRes.value.data)
              ? (detailRes.value.data as Record<string, unknown>)
              : null;
          const liveLactation =
            rawDetail && typeof rawDetail.lactationStage === 'string' ? rawDetail.lactationStage : parsed.lactationStage;
          const liveRepro =
            rawDetail && typeof rawDetail.reproductiveStatus === 'string'
              ? rawDetail.reproductiveStatus
              : parsed.reproductiveStatus;

          if (rawDetail) serverPhoto.current = { id, photo: toPhoto(rawDetail.profile_photo) };

          let detail: CattleDetail = {
            ...parsed,
            // Only `/cattle/:id` carries the photo; keep the last known one if that call failed.
            photo: serverPhoto.current?.id === id ? serverPhoto.current.photo : (cached.current?.photo ?? null),
            lactationStage: liveLactation ?? parsed.lactationStage,
            reproductiveStatus: liveRepro ?? parsed.reproductiveStatus,
            overview,
            avgDailyYield7d: overview?.avg_daily_yield_7d ?? parsed.avgDailyYield7d,
            lastWeightKg: overview?.last_weight_kg ?? parsed.lastWeightKg,
            aqrScore: overview?.aqr_score ?? parsed.aqrScore,
          };

          // Render preliminary ready state with profile + overview
          setState({ phase: 'ready', detail, source: 'online', notice: null });

          // In parallel, load secondary workspace tab queries
          const isFemale = parsed.gender === 'FEMALE';
          const [
            reproRes,
            healthRes,
            pedigreeRes,
            eventsRes,
            upcomingRes,
            tasksRes,
            feedRes,
            programRes,
            rationRes,
            dmiRes,
            intakeTrendRes,
            teamRes,
          ] = await Promise.allSettled([
            isFemale ? client.get<unknown>(`/cattle/${encId}/reproduction-summary`) : Promise.resolve(null),
            client.get<unknown>(`/cattle/${encId}/health-summary`),
            client.get<unknown>(`/cattle/${encId}/pedigree`),
            client.get<unknown>(`/cattle/${encId}/events?limit=30`),
            client.get<unknown>(`/cattle/${encId}/upcoming-events?limit=10`),
            canReadTasks
              ? client.get<unknown>(`/tasks?cattleId=${encId}&status=PENDING,IN_PROGRESS,BLOCKED&sortOrder=asc&limit=20`)
              : Promise.resolve(null),
            client.get<unknown>(`/feed/cattle/${encId}/requirement-override`),
            client.get<unknown>(`/feed/cattle/${encId}/program`),
            client.get<unknown>(`/feed/cattle/${encId}/resolved-ration`),
            client.get<unknown>(`/feed/cattle/${encId}/dmi`),
            client.get<unknown>(`/feed/cattle/${encId}/intake-trend?days=7`),
            canReadTeam
              ? client.get<{ members?: { id: string; name?: string | null; status?: string }[] }>('/settings/team')
              : Promise.resolve(null),
          ]);

          if (cancelled) return;

          const names = new Map<string, string>();
          if (user?.id && typeof user.name === 'string') {
            const selfName = user.name.trim();
            if (selfName) names.set(user.id, selfName);
          }
          if (teamRes.status === 'fulfilled' && teamRes.value) {
            const members = teamRes.value.data?.members;
            if (Array.isArray(members)) {
              for (const member of members) {
                if (member && typeof member.id === 'string' && typeof member.name === 'string') {
                  const trimmed = member.name.trim();
                  if (trimmed) names.set(member.id, trimmed);
                }
              }
            }
          }

          const reproduction =
            reproRes.status === 'fulfilled' && reproRes.value ? parseReproductionSummary(reproRes.value.data) : null;
          const health = healthRes.status === 'fulfilled' ? parseHealthSummary(healthRes.value.data) : null;
          const pedigree = pedigreeRes.status === 'fulfilled' ? parsePedigree(pedigreeRes.value.data) : null;
          const rawTimelineEvents = eventsRes.status === 'fulfilled' ? parseTimelineEvents(eventsRes.value.data) : [];
          const timelineEvents = rawTimelineEvents.map((ev) => ({
            ...ev,
            recordedByName: ev.recordedByName ?? (ev.recordedById ? (names.get(ev.recordedById) ?? null) : null),
          }));
          const upcomingEvents = upcomingRes.status === 'fulfilled' ? parseUpcomingEvents(upcomingRes.value.data) : [];
          const tasks =
            tasksRes.status === 'fulfilled' && tasksRes.value
              ? parseCowTasks(tasksRes.value.data)
              : (cached.current?.tasks ?? []);
          const feedRequirement = feedRes.status === 'fulfilled' ? parseFeedRequirement(feedRes.value.data) : null;
          const feedRequirementDetail =
            feedRes.status === 'fulfilled' ? parseFeedRequirementDetail(feedRes.value.data) : null;
          const feedProgram = programRes.status === 'fulfilled' ? parseCattleFeedProgram(programRes.value.data) : null;
          const resolvedRation = rationRes.status === 'fulfilled' ? parseResolvedRation(rationRes.value.data) : null;
          const dmiComparison = dmiRes.status === 'fulfilled' ? parseDmiComparison(dmiRes.value.data) : null;
          const feedIntakeTrend =
            intakeTrendRes.status === 'fulfilled' ? parseFeedIntakeTrend(intakeTrendRes.value.data) : null;

          const hasMilkHold =
            Boolean(health?.safetyWithdrawalWarning) ||
            Boolean(health?.activeWithdrawals?.some((w) => w.kind === 'milk'));

          detail = {
            ...detail,
            dim: reproduction?.dim ?? detail.dim,
            hasMilkHold,
            reproduction,
            health,
            pedigree,
            timelineEvents,
            upcomingEvents,
            tasks,
            feedRequirement,
            feedRequirementDetail,
            feedProgram,
            resolvedRation,
            dmiComparison,
            feedIntakeTrend,
          };

          setState({ phase: 'ready', detail, source: 'online', notice: null });
          return;
        }
      } else if (profileRes.reason instanceof ApiError && profileRes.reason.status === 404) {
        live.current = true;
        setState({ phase: 'notFound' });
        return;
      }

      const offline = profileRes.status === 'rejected' && profileRes.reason instanceof NetworkError;
      const notice = offline ? 'offline' : 'failed';
      failure.current = notice; // a cache read that finishes later picks this up
      setState((prev) => {
        if (cached.current) return { phase: 'ready', detail: cached.current, source: 'cache', notice };
        if (prev.phase === 'ready') return { ...prev, notice };
        return { phase: 'error' };
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [client, id, attempt, canReadTasks, canReadTeam, user?.id, user?.name]);

  const reload = useCallback(() => {
    financeStatusRef.current = 'idle';
    setAttempt((n) => n + 1);
  }, []);

  const patchPhoto = useCallback(
    (photo: CattlePhoto | null) => {
      serverPhoto.current = { id, photo };
      if (cached.current) cached.current = { ...cached.current, photo };
      setState((prev) => (prev.phase === 'ready' ? { ...prev, detail: { ...prev.detail, photo } } : prev));
    },
    [id],
  );

  const refreshTasks = useCallback(async () => {
    if (!id) return;
    const encId = encodeURIComponent(id);
    if (canReadTasks) {
      try {
        const res = await client.get<unknown>(
          `/tasks?cattleId=${encId}&status=PENDING,IN_PROGRESS,BLOCKED&sortOrder=asc&limit=20`,
        );
        const tasks = parseCowTasks(res.data);
        setState((prev) =>
          prev.phase === 'ready' ? { ...prev, detail: { ...prev.detail, tasks } } : prev,
        );
        return;
      } catch {
        // Fall through to offline cache if request fails
      }
    }
    try {
      const rows = await readCacheRef.current('tasks', { limit: 100 });
      const tasks = filterCowOpenTasks(parseCowTasks(rows), id);
      setState((prev) =>
        prev.phase === 'ready' ? { ...prev, detail: { ...prev.detail, tasks } } : prev,
      );
    } catch {
      // Ignore cache read failures
    }
  }, [canReadTasks, client, id]);

  const refreshFeeding = useCallback(async () => {
    if (!id) return;
    const encId = encodeURIComponent(id);
    const [feedRes, programRes, rationRes, dmiRes, intakeTrendRes] = await Promise.allSettled([
      client.get<unknown>(`/feed/cattle/${encId}/requirement-override`),
      client.get<unknown>(`/feed/cattle/${encId}/program`),
      client.get<unknown>(`/feed/cattle/${encId}/resolved-ration`),
      client.get<unknown>(`/feed/cattle/${encId}/dmi`),
      client.get<unknown>(`/feed/cattle/${encId}/intake-trend?days=7`),
    ]);
    setState((prev) => {
      if (prev.phase !== 'ready') return prev;
      return {
        ...prev,
        detail: {
          ...prev.detail,
          feedRequirement:
            feedRes.status === 'fulfilled' ? parseFeedRequirement(feedRes.value.data) : prev.detail.feedRequirement,
          feedRequirementDetail:
            feedRes.status === 'fulfilled'
              ? parseFeedRequirementDetail(feedRes.value.data)
              : prev.detail.feedRequirementDetail,
          feedProgram:
            programRes.status === 'fulfilled' ? parseCattleFeedProgram(programRes.value.data) : prev.detail.feedProgram,
          resolvedRation:
            rationRes.status === 'fulfilled' ? parseResolvedRation(rationRes.value.data) : prev.detail.resolvedRation,
          dmiComparison:
            dmiRes.status === 'fulfilled' ? parseDmiComparison(dmiRes.value.data) : prev.detail.dmiComparison,
          feedIntakeTrend:
            intakeTrendRes.status === 'fulfilled'
              ? parseFeedIntakeTrend(intakeTrendRes.value.data)
              : prev.detail.feedIntakeTrend,
        },
      };
    });
  }, [client, id]);

  const ensureFinanceLoaded = useCallback(async () => {
    if (!id || !canReadFinance) return;
    if (financeStatusRef.current !== 'idle') return;
    financeStatusRef.current = 'loading';
    setFinanceLoading(true);
    const encId = encodeURIComponent(id);
    try {
      const res = await client.get<unknown>(`/cattle/${encId}/finance`);
      const finance = parseFinance(res.data);
      if (finance) {
        setState((prev) =>
          prev.phase === 'ready' && prev.detail.id === id
            ? { ...prev, detail: { ...prev.detail, finance } }
            : prev,
        );
      }
    } catch {
      // Keep existing finance state on failure
    } finally {
      financeStatusRef.current = 'loaded';
      setFinanceLoading(false);
    }
  }, [canReadFinance, client, id]);

  const refreshFinance = useCallback(
    async (params: FinanceQueryParams) => {
      if (!id || !canReadFinance) return;
      financeStatusRef.current = 'loaded';
      const encId = encodeURIComponent(id);
      const query: Record<string, string | boolean | undefined> = {};
      if (params.allTime) {
        query.allTime = true;
      } else {
        if (params.from) query.from = params.from;
        if (params.to) query.to = params.to;
      }
      try {
        const res = await client.get<unknown>(`/cattle/${encId}/finance`, { query });
        const finance = parseFinance(res.data);
        if (!finance) return;
        setState((prev) =>
          prev.phase === 'ready' && prev.detail.id === id
            ? { ...prev, detail: { ...prev.detail, finance } }
            : prev,
        );
      } catch {
        // Keep existing finance data on failure
      }
    },
    [canReadFinance, client, id],
  );

  return {
    state,
    lastSyncedAt: sync.snapshot.lastSyncedAt,
    financeLoading,
    attempt,
    reload,
    patchPhoto,
    refreshTasks,
    refreshFeeding,
    ensureFinanceLoaded,
    refreshFinance,
  };
}
