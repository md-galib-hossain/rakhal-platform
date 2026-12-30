/**
 * Hook managing the milk logging screen state and queued writes (WP10, ADR-006, UI/UX Redesign).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import type { PickerDayEntry } from '../components/picker/DateRangePicker.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useSync } from '../offline/SyncProvider.tsx';
import type { OutboxRow } from '../offline/outbox.ts';
import {
  DEFAULT_SESSIONS,
  defaultSessionByClock,
  parseActiveSessions,
  toIsoDateString,
  type MilkCowRow,
  type MilkCowSessionEntry,
  type MilkEntryStatus,
  type MilkSession,
  type MilkTotals,
} from './milk-model.ts';
import type { MilkTankOption } from './TankSelectorSheet.tsx';

export interface ShedFilterOption {
  id: string;
  name: string;
}

export type MilkStatusFilter = 'all' | 'milking' | 'withheld';
export type MilkScreenTab = 'collection' | 'analytics';

export function useMilkScreen() {
  const sync = useSync();
  const { ready, snapshot } = sync;
  const { client, farmId } = useAuth();
  const { t } = useLocale();
  const toast = useToast();

  const [activeTab, setActiveTab] = useState<MilkScreenTab>('collection');
  const [date, setDate] = useState(() => toIsoDateString());
  const [session, setSession] = useState<MilkSession>(() => defaultSessionByClock());
  const [selectedShedId, setSelectedShedId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<MilkStatusFilter>('all');
  const [search, setSearch] = useState('');
  const [configuredSessions, setConfiguredSessions] = useState<MilkSession[]>(() => [...DEFAULT_SESSIONS]);
  const [sheds, setSheds] = useState<ShedFilterOption[]>([]);
  const [rawCows, setRawCows] = useState<Record<string, unknown>[]>([]);
  const [rawMilkLogs, setRawMilkLogs] = useState<Record<string, unknown>[]>([]);
  const [outboxRows, setOutboxRows] = useState<OutboxRow[]>([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const isSavingRef = useRef(false);

  // Tanks state
  const [tanks, setTanks] = useState<MilkTankOption[]>([]);
  const [selectedTankId, setSelectedTankId] = useState<string | null>(null);

  // Calendar status days (e.g. missing entries)
  const [calendarDays, setCalendarDays] = useState<PickerDayEntry[]>([]);

  // Unsaved typed yields, per cow AND session, so a value never shows (or saves) under another session
  const [multiYieldOverrides, setMultiYieldOverrides] = useState<
    Record<string, Partial<Record<MilkSession, number | null>>>
  >({});

  // Container overrides per cow & session
  const [tankOverrides, setTankOverrides] = useState<
    Record<string, Partial<Record<MilkSession, string>>>
  >({});

  const lastSaveLocalId = useRef<string | null>(null);
  const prevDateRef = useRef(date);

  // Reset unsaved edits and stale logs when date changes
  useEffect(() => {
    setMultiYieldOverrides({});
    setTankOverrides({});
    if (prevDateRef.current !== date) {
      prevDateRef.current = date;
      setRawMilkLogs([]);
    }
  }, [date]);

  // Query calendar days for the active month
  const currentMonth = date.slice(0, 7);
  useEffect(() => {
    let cancelled = false;
    void client
      .get<{ month?: string; days?: Array<{ date: string; status: string }> }>('/milk/log/calendar', {
        query: { month: currentMonth },
      })
      .then((res) => {
        if (cancelled) return;
        const days = res.data?.days;
        if (Array.isArray(days)) {
          const mapped: PickerDayEntry[] = days.map((d) => ({
            date: d.date,
            status: d.status === 'missing' ? 'missing' : d.status === 'complete' ? 'complete' : 'none',
          }));
          setCalendarDays(mapped);
        }
      })
      .catch(() => {
        // Safe offline fallback: network errors do not disrupt the screen
      });

    return () => {
      cancelled = true;
    };
  }, [client, currentMonth]);

  // Load sheds, tanks, and session config from cache
  useEffect(() => {
    if (!ready) return;

    void sync.readCache('sheds').then((rows) => {
      const parsedSheds: ShedFilterOption[] = rows
        .filter((r) => typeof r.id === 'string' && typeof r.name === 'string')
        .map((r) => ({ id: r.id as string, name: r.name as string }));
      setSheds(parsedSheds);
    });

    void sync.readCache('milkTanks').then((rows) => {
      const parsed: MilkTankOption[] = rows
        .filter((r) => typeof r.id === 'string' && typeof r.name === 'string')
        .map((r) => ({
          id: r.id as string,
          name: r.name as string,
          tankType: typeof r.tankType === 'string' ? (r.tankType as 'SELLABLE' | 'WITHHOLDING') : 'SELLABLE',
          totalCapacityL: typeof r.totalCapacityL === 'number' ? r.totalCapacityL : null,
          currentVolumeL: typeof r.currentVolumeL === 'number' ? r.currentVolumeL : null,
          isPrimary: r.isPrimary === true,
        }));
      setTanks(parsed);
      if (parsed.length > 0) {
        setSelectedTankId((prev) => {
          if (prev && parsed.some((t) => t.id === prev)) return prev;
          const primary =
            parsed.find((t) => t.isPrimary) ?? parsed.find((t) => t.tankType === 'SELLABLE') ?? parsed[0];
          return primary ? primary.id : null;
        });
      }
    });

    void sync.readSessionConfig().then((cfg) => {
      const active = parseActiveSessions(cfg);
      if (active.length > 0) {
        setConfiguredSessions(active);
        setSession((prev) => (active.includes(prev) ? prev : defaultSessionByClock(new Date(), active)));
      }
    });
  }, [ready]);

  // Load cached cattle, milk logs (today only), and outbox rows
  const reloadData = useCallback(() => {
    if (!ready) return;

    void sync.readCache('cattle').then(setRawCows);
    if (date === toIsoDateString()) {
      void sync.readCache('milkLog').then((cachedLogs) => {
        setRawMilkLogs((prev) => {
          if (!cachedLogs || cachedLogs.length === 0) return prev;
          const merged = [...cachedLogs];
          for (const prevItem of prev) {
            const idx = merged.findIndex((m) => m.cattleId === prevItem.cattleId);
            if (idx >= 0) {
              const mergedItem = merged[idx]!;
              const mergedLog = (mergedItem.log as Record<string, unknown>) || {};
              const prevLog = (prevItem.log as Record<string, unknown>) || {};
              merged[idx] = {
                ...mergedItem,
                log: {
                  ...mergedLog,
                  morningL: prevLog.morningL ?? mergedLog.morningL,
                  noonL: prevLog.noonL ?? mergedLog.noonL,
                  eveningL: prevLog.eveningL ?? mergedLog.eveningL,
                  nightL: prevLog.nightL ?? mergedLog.nightL,
                },
              };
            } else {
              merged.push(prevItem);
            }
          }
          return merged;
        });
      });
    }
    void sync.list().then((all) => {
      // The outbox holds every farm this user wrote to; this screen shows one.
      const rows = all.filter((r) => r.farmId === farmId);
      setOutboxRows(rows);
      const saves = rows.filter((r) => r.endpoint === 'milk.saveLog' && r.status !== 'done');
      if (saves.length > 0) {
        lastSaveLocalId.current = saves[saves.length - 1]!.localId;
      }
    });
  }, [ready, sync, date, farmId]);

  // A submit must never wait on a save queued for another farm: that farm's rows are not sent from here.
  useEffect(() => {
    lastSaveLocalId.current = null;
  }, [farmId]);

  // Fetch milk logs for the selected date (today uses cache + online refresh; other dates fetch online)
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    const isToday = date === toIsoDateString();

    if (!isToday) {
      setRawMilkLogs([]);
    }
    setIsLoadingLogs(true);

    void client
      .get<{
        entries?: Record<string, unknown>[];
        sessionConfig?: Record<string, unknown> | string[];
      }>('/milk/log', {
        query: { date },
      })
      .then((res) => {
        if (cancelled) return;
        const entries = res.data?.entries;
        if (Array.isArray(entries)) {
          setRawMilkLogs(entries);
        } else if (!isToday) {
          setRawMilkLogs([]);
        }
        const active = parseActiveSessions(res.data?.sessionConfig);
        if (active.length > 0) {
          setConfiguredSessions(active);
          setSession((prev) => (active.includes(prev) ? prev : defaultSessionByClock(new Date(), active)));
        }
      })
      .catch(() => {
        // Safe offline fallback: today keeps cached milkLog; non-today keeps empty rawMilkLogs + outbox rows
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingLogs(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [client, date, ready, snapshot.lastSyncedAt]);

  const isInitialSyncMount = useRef(true);

  // Refresh whenever lastSyncedAt or outbox waiting count changes.
  // Immediate on mount, debounced on subsequent sync draining bursts to
  // prevent rapid SQLite queries and UI re-renders during outbox storm.
  useEffect(() => {
    if (isInitialSyncMount.current) {
      isInitialSyncMount.current = false;
      reloadData();
      return;
    }
    const timer = setTimeout(() => {
      reloadData();
    }, 150);
    return () => clearTimeout(timer);
  }, [reloadData, snapshot.lastSyncedAt, snapshot.waiting, snapshot.conflict, snapshot.failed]);

  // Primary tank & withholding tank lookup
  const primaryTank = tanks.find((t) => t.isPrimary) ?? tanks.find((t) => t.tankType === 'SELLABLE') ?? tanks[0];
  const withholdingTank = tanks.find((t) => t.tankType === 'WITHHOLDING');

  // Build the list of cow rows
  const rows: MilkCowRow[] = useMemo(() => {
    // Index server milk logs by cattleId
    const serverLogByCow = new Map<string, Record<string, unknown>>();
    for (const log of rawMilkLogs) {
      if (typeof log.cattleId === 'string') {
        serverLogByCow.set(log.cattleId, log);
      }
    }

    // Index outbox pending and completed writes per session
    // Map: `${cattleId}:${session}` -> { yieldL, status, localId, tankId, queuedAt, seq }
    const outboxByCowSession = new Map<
      string,
      { yieldL: number | null; status: MilkEntryStatus; localId: string; tankId?: string; queuedAt: number; seq: number }
    >();

    const localSubmittedSessions = new Set<string>();

    for (const ob of outboxRows) {
      if (ob.endpoint === 'milk.submit') {
        const body = ob.body as { date?: string; session?: string } | null;
        if (body && body.date === date && body.session) {
          localSubmittedSessions.add(body.session);
        }
      } else if (ob.endpoint === 'milk.saveLog') {
        const body = ob.body as {
          date?: string;
          session?: string;
          entries?: Array<{ cattleId: string; yieldL: number | null; tankId?: string }>;
        } | null;
        if (body && body.date === date && body.session && Array.isArray(body.entries)) {
          let entryStatus: MilkEntryStatus = ob.status === 'done' ? 'saved' : 'waiting';
          if (ob.status === 'conflict') entryStatus = 'conflict';
          else if (ob.status === 'failed') entryStatus = 'failed';

          for (const entry of body.entries) {
            if (typeof entry.cattleId === 'string') {
              const key = `${entry.cattleId}:${body.session}`;
              const existing = outboxByCowSession.get(key);
              // Always keep the NEWEST write by queuedAt and seq to prevent older outbox writes from overwriting newer saves
              if (
                !existing ||
                ob.queuedAt > existing.queuedAt ||
                (ob.queuedAt === existing.queuedAt && ob.seq >= existing.seq)
              ) {
                outboxByCowSession.set(key, {
                  yieldL: typeof entry.yieldL === 'number' ? entry.yieldL : null,
                  status: entryStatus,
                  localId: ob.localId,
                  tankId: entry.tankId,
                  queuedAt: ob.queuedAt,
                  seq: ob.seq,
                });
              }
            }
          }
        }
      }
    }

    const term = search.trim().toLowerCase();
    const asciiTerm = term.replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6));
    const bengaliTerm = term.replace(/[0-9]/g, (d) => String.fromCharCode(0x09e6 + Number(d)));
    const result: MilkCowRow[] = [];

    for (const cow of rawCows) {
      const id = typeof cow.id === 'string' ? cow.id : null;
      if (!id) continue;

      const gender = typeof cow.gender === 'string' ? cow.gender : null;
      if (gender && gender !== 'FEMALE') continue;

      const herdStatus = typeof cow.herdStatus === 'string' ? cow.herdStatus : null;
      if (herdStatus && herdStatus !== 'ACTIVE') continue;

      const prodStatus = typeof cow.productionStatus === 'string' ? cow.productionStatus : null;
      if (prodStatus === 'DRY') continue;

      const shedId = typeof cow.shedId === 'string' ? cow.shedId : undefined;
      if (selectedShedId && shedId !== selectedShedId) continue;

      const tag = typeof cow.tagNumber === 'string' ? cow.tagNumber : '';
      const name = typeof cow.name === 'string' ? cow.name : null;
      const breed = typeof cow.breedName === 'string' ? cow.breedName : null;
      const shed = typeof cow.shedName === 'string' ? cow.shedName : null;

      if (term) {
        const tagLower = tag.toLowerCase();
        const nameLower = name ? name.toLowerCase() : '';
        const breedLower = breed ? breed.toLowerCase() : '';
        const shedLower = shed ? shed.toLowerCase() : '';

        const matches =
          tagLower.includes(term) ||
          tagLower.includes(asciiTerm) ||
          tagLower.includes(bengaliTerm) ||
          nameLower.includes(term) ||
          nameLower.includes(asciiTerm) ||
          nameLower.includes(bengaliTerm) ||
          breedLower.includes(term) ||
          shedLower.includes(term);

        if (!matches) continue;
      }

      const sLog = serverLogByCow.get(id);
      const logData = (sLog?.log as Record<string, unknown> | undefined) ?? undefined;

      const withholding = Boolean(sLog?.withholding ?? cow.withholding);
      if (statusFilter === 'milking' && withholding) continue;
      if (statusFilter === 'withheld' && !withholding) continue;

      if (selectedTankId) {
        const selectedTank = tanks.find((t) => t.id === selectedTankId);
        if (selectedTank) {
          if (selectedTank.tankType === 'WITHHOLDING' && !withholding) continue;
          if (selectedTank.tankType === 'SELLABLE' && withholding) continue;
        }
      }

      const withholdingReason =
        typeof sLog?.withholdingReason === 'string'
          ? (sLog.withholdingReason as string)
          : typeof cow.withholdingReason === 'string'
            ? (cow.withholdingReason as string)
            : undefined;

      const prevDayYieldL =
        typeof sLog?.prevDayYieldL === 'number'
          ? (sLog.prevDayYieldL as number)
          : typeof cow.prevDayYieldL === 'number'
            ? (cow.prevDayYieldL as number)
            : undefined;

      const avgYield7d =
        typeof sLog?.avgYield7d === 'number'
          ? (sLog.avgYield7d as number)
          : typeof cow.avgYield7d === 'number'
            ? (cow.avgYield7d as number)
            : undefined;

      const serverAnomaly = Boolean(logData?.anomalyFlag);

      const submittedSessions = Array.isArray(logData?.submittedSessions)
        ? (logData.submittedSessions as string[])
        : [];

      const updatedMap =
        logData && typeof logData.updatedAt === 'object' && logData.updatedAt !== null
          ? (logData.updatedAt as Record<string, string>)
          : undefined;
      const baseUpdatedAt = updatedMap?.[session] ?? null;

      // Build session-wise entries
      const sessionsRecord: Record<MilkSession, MilkCowSessionEntry> = {
        MORNING: { yieldL: null },
        NOON: { yieldL: null },
        EVENING: { yieldL: null },
        NIGHT: { yieldL: null },
      };

      let cowTodaySum = 0;

      for (const s of DEFAULT_SESSIONS) {
        const key = `${s.toLowerCase()}L` as 'morningL' | 'noonL' | 'eveningL' | 'nightL';
        const serverSessionYield =
          logData && typeof logData[key] === 'number' ? (logData[key] as number) : null;

        const isSessSubmitted = submittedSessions.includes(s) || localSubmittedSessions.has(s);

        const obSessionEntry = outboxByCowSession.get(`${id}:${s}`);

        let finalSessionYield = serverSessionYield;
        let finalSessionStatus: MilkEntryStatus | null = serverSessionYield !== null ? 'saved' : null;

        // Local outbox write on this device is always authoritative over stale server cache
        if (obSessionEntry) {
          finalSessionYield = obSessionEntry.yieldL;
          finalSessionStatus = obSessionEntry.status;
        }

        // Multi-yield override check
        if (multiYieldOverrides[id]?.[s] !== undefined) {
          finalSessionYield = multiYieldOverrides[id]![s]!;
        }

        // Container assignment
        const assignedTankId =
          tankOverrides[id]?.[s] ??
          obSessionEntry?.tankId ??
          (withholding ? withholdingTank?.id : selectedTankId ?? primaryTank?.id);

        const assignedTank = tanks.find((t) => t.id === assignedTankId);

        sessionsRecord[s] = {
          yieldL: finalSessionYield,
          tankId: assignedTankId,
          tankName: assignedTank?.name ?? (withholding ? 'Withholding Tank' : 'Tank A'),
          status: finalSessionStatus,
          isSubmitted: isSessSubmitted,
        };

        if (typeof finalSessionYield === 'number' && finalSessionYield > 0) {
          cowTodaySum += finalSessionYield;
        }
      }

      const activeSessionEntry = sessionsRecord[session];
      const isCurrentSessionSubmitted = activeSessionEntry.isSubmitted ?? false;

      result.push({
        cattleId: id,
        tag,
        name,
        animalCategory: typeof cow.animalCategory === 'string' ? cow.animalCategory : 'COW',
        breedName: typeof cow.breedName === 'string' ? cow.breedName : undefined,
        shedId,
        shedName: typeof cow.shedName === 'string' ? cow.shedName : undefined,
        withholding,
        withholdingReason,
        sessions: sessionsRecord,
        todayTotalL: Math.round(cowTodaySum * 10) / 10,
        yieldL: activeSessionEntry.yieldL,
        prevDayYieldL,
        avgYield7d,
        anomalyFlag: serverAnomaly,
        status: activeSessionEntry.status ?? null,
        baseUpdatedAt,
        outboxLocalId: outboxByCowSession.get(`${id}:${session}`)?.localId,
        isSubmitted: isCurrentSessionSubmitted,
      });
    }

    return result;
  }, [
    rawCows,
    rawMilkLogs,
    outboxRows,
    session,
    date,
    selectedShedId,
    statusFilter,
    selectedTankId,
    tanks,
    search,
    multiYieldOverrides,
    tankOverrides,
    primaryTank,
    withholdingTank,
  ]);

  // Reactive Live Totals
  const liveTotals: MilkTotals = useMemo(() => {
    let total = 0;
    let sellable = 0;
    let withheld = 0;
    let logged = 0;

    for (const r of rows) {
      const cowTotal = r.todayTotalL ?? (r.yieldL ?? 0);
      if (cowTotal > 0) {
        total += cowTotal;
        logged += 1;
        if (r.withholding) {
          withheld += cowTotal;
        } else {
          sellable += cowTotal;
        }
      }
    }

    return {
      totalL: Math.round(total * 10) / 10,
      sellableL: Math.round(sellable * 10) / 10,
      withheldL: Math.round(withheld * 10) / 10,
      loggedCount: logged,
      totalCows: rows.length,
    };
  }, [rows]);

  const totalLitres = liveTotals.totalL;
  const loggedCowsCount = liveTotals.loggedCount;

  // Is whole session already submitted?
  const isSessionSubmitted = useMemo(() => {
    return rows.length > 0 && rows.every((r) => r.isSubmitted);
  }, [rows]);

  // Update configured sessions (optimistic UI update, persist to server + offline cache, revert on error)
  const updateConfiguredSessions = useCallback(
    async (newSessions: MilkSession[]) => {
      if (newSessions.length === 0) return;
      const prevConfigured = configuredSessions;
      const prevSession = session;
      setConfiguredSessions(newSessions);
      if (!newSessions.includes(session)) {
        setSession(newSessions[0]!);
      }
      try {
        await client.patch('/settings/modules/milk-sessions', {
          active_sessions: newSessions.map((s) => s.toLowerCase()),
        });
        await sync.writeSessionConfig(newSessions);
      } catch {
        setConfiguredSessions(prevConfigured);
        setSession(prevSession);
        toast.show({ message: t('more.milkSessions.saveFailed'), tone: 'error' });
      }
    },
    [client, configuredSessions, session, sync, t, toast],
  );

  const changeDay = useCallback((delta: number) => {
    setDate((cur) => {
      const parts = cur.split('-').map(Number);
      const d = new Date(parts[0]!, parts[1]! - 1, parts[2]!);
      d.setDate(d.getDate() + delta);
      return toIsoDateString(d);
    });
  }, []);

  // Update yield: supports both (cattleId, yieldL) and (cattleId, session, yieldL, tankId)
  // Modern hybrid: updates local React state in memory only (0ms latency, no SQLite or network kicks on keystrokes)
  const updateYield = useCallback(
    (
      cattleId: string,
      sessionOrYield: MilkSession | number | null,
      maybeYield?: number | null,
      tankId?: string,
    ) => {
      let targetSession: MilkSession = session;
      let newYieldL: number | null = null;

      if (typeof sessionOrYield === 'string') {
        targetSession = sessionOrYield;
        newYieldL = maybeYield !== undefined ? maybeYield : null;
      } else {
        newYieldL = sessionOrYield;
      }

      const cow = rows.find((r) => r.cattleId === cattleId);
      if (!cow) return;

      // In-memory optimistic overrides
      setMultiYieldOverrides((prev) => ({
        ...prev,
        [cattleId]: {
          ...(prev[cattleId] || {}),
          [targetSession]: newYieldL,
        },
      }));

      if (tankId) {
        setTankOverrides((prev) => ({
          ...prev,
          [cattleId]: {
            ...(prev[cattleId] || {}),
            [targetSession]: tankId,
          },
        }));
      }
    },
    [rows, session],
  );

  // Update container for a cow & session
  const updateContainer = useCallback((cattleId: string, targetSession: MilkSession, tankId: string) => {
    setTankOverrides((prev) => ({
      ...prev,
      [cattleId]: {
        ...(prev[cattleId] || {}),
        [targetSession]: tankId,
      },
    }));
  }, []);

  // Save all entered drafts across sessions (0ms Optimistic Update with Graceful Rollback)
  const saveAllDrafts = useCallback(async () => {
    if (isSavingRef.current || isSubmitting) return;

    // Snapshot uncommitted draft overrides for graceful rollback on failure
    const prevMultiYieldOverrides = { ...multiYieldOverrides };
    const prevTankOverrides = { ...tankOverrides };
    const prevRawMilkLogs = rawMilkLogs;

    const batchToQueue: Array<{
      endpoint: string;
      method: 'POST';
      path: string;
      body: Record<string, unknown>;
    }> = [];

    for (const s of configuredSessions) {
      // Only save sessions that have explicit draft overrides
      const hasExplicitEdits =
        (s === session && rows.some((r) => r.yieldL !== null && r.status !== 'saved')) ||
        Boolean(Object.keys(multiYieldOverrides).some((id) => multiYieldOverrides[id]?.[s] !== undefined)) ||
        Boolean(Object.keys(tankOverrides).some((id) => tankOverrides[id]?.[s] !== undefined));

      if (!hasExplicitEdits) continue;

      const entriesToSave: Array<{
        cattleId: string;
        yieldL: number | null;
        baseUpdatedAt: string | null;
        tankId?: string | null;
      }> = [];

      for (const r of rows) {
        if (r.withholding) continue;
        const sEntry = r.sessions?.[s];
        const yieldVal = sEntry?.yieldL ?? (s === session ? r.yieldL : null);
        if (typeof yieldVal === 'number' && yieldVal > 0) {
          entriesToSave.push({
            cattleId: r.cattleId,
            yieldL: yieldVal,
            baseUpdatedAt: r.baseUpdatedAt,
            tankId: sEntry?.tankId ?? tankOverrides[r.cattleId]?.[s] ?? selectedTankId,
          });
        }
      }

      if (entriesToSave.length > 0) {
        batchToQueue.push({
          endpoint: 'milk.saveLog',
          method: 'POST',
          path: '/milk/log',
          body: {
            date,
            session: s,
            entries: entriesToSave,
          },
        });
      }
    }

    if (batchToQueue.length === 0) return;

    isSavingRef.current = true;
    setIsSaving(true);

    // 0ms Optimistic Instant Handoff: create synthetic optimistic outbox rows
    const nowMs = Date.now();
    const optimisticQueuedRows: OutboxRow[] = batchToQueue.map((item, i) => ({
      seq: nowMs + i,
      localId: `opt-${nowMs}-${i}`,
      farmId: '',
      userId: '',
      endpoint: item.endpoint,
      method: item.method,
      path: item.path,
      body: item.body,
      dependsOn: null,
      status: 'pending',
      queuedAt: nowMs + i,
      attempts: 0,
      nextAttemptAt: null,
      lastError: null,
      conflict: null,
      result: null,
      doneAt: null,
    }));

    // Update outboxRows and clear overrides in the same React render pass
    setOutboxRows((prev) => [...prev, ...optimisticQueuedRows]);
    setMultiYieldOverrides({});

    // Optimistically update rawMilkLogs in memory so local cache never falls behind
    setRawMilkLogs((prev) => {
      const copy = [...prev];
      for (const item of batchToQueue) {
        if (item.endpoint === 'milk.saveLog') {
          const body = item.body as {
            date?: string;
            session?: MilkSession;
            entries?: Array<{ cattleId: string; yieldL: number | null }>;
          } | null;
          if (body && body.date === date && body.session && Array.isArray(body.entries)) {
            const sessionKey = `${body.session.toLowerCase()}L`;
            for (const entry of body.entries) {
              const idx = copy.findIndex((c) => c.cattleId === entry.cattleId);
              if (idx >= 0) {
                const item = copy[idx]!;
                const itemLog = (item.log as Record<string, unknown>) || {};
                copy[idx] = {
                  ...item,
                  log: {
                    ...itemLog,
                    [sessionKey]: entry.yieldL,
                  },
                };
              } else {
                copy.push({
                  cattleId: entry.cattleId,
                  log: {
                    [sessionKey]: entry.yieldL,
                  },
                });
              }
            }
          }
        }
      }
      return copy;
    });

    // Immediate user feedback (0ms perceived latency)
    toast.show({
      message: t('milk.saveSuccess'),
      tone: 'success',
      bottomOffset: 90,
    });

    try {
      const realQueued = await sync.enqueueBatch(batchToQueue);
      if (realQueued.length > 0) {
        lastSaveLocalId.current = realQueued[realQueued.length - 1]!.localId;
        setOutboxRows((prev) => [
          ...prev.filter(
            (r) =>
              !optimisticQueuedRows.some((o) => o.localId === r.localId) &&
              !realQueued.some((q) => q.localId === r.localId),
          ),
          ...realQueued,
        ]);
      }
      reloadData();
      sync.invalidate(['milk', 'dashboard']);
    } catch (err) {
      console.warn('Failed to queue milk draft save, rolling back optimistic state:', err);
      // Graceful rollback
      setOutboxRows((prev) =>
        prev.filter((r) => !optimisticQueuedRows.some((o) => o.localId === r.localId)),
      );
      setMultiYieldOverrides(prevMultiYieldOverrides);
      setTankOverrides(prevTankOverrides);
      setRawMilkLogs(prevRawMilkLogs);
      toast.show({
        message: t('milk.saveFailed'),
        tone: 'error',
        bottomOffset: 90,
      });
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  }, [
    isSubmitting,
    configuredSessions,
    session,
    rows,
    multiYieldOverrides,
    tankOverrides,
    selectedTankId,
    sync,
    date,
    reloadData,
    toast,
    t,
  ]);

  // Save collection (entries + submit session) (0ms Optimistic Update with Graceful Rollback)
  const saveCollection = useCallback(async () => {
    if (isSavingRef.current || isSubmitting) return;

    // Check if session is already submitted with no new dirty edits
    const hasDirtyEdits =
      Boolean(Object.keys(multiYieldOverrides).some((id) => Object.keys(multiYieldOverrides[id] || {}).length > 0)) ||
      Boolean(Object.keys(tankOverrides).some((id) => Object.keys(tankOverrides[id] || {}).length > 0)) ||
      rows.some((r) => r.yieldL !== null && r.status !== 'saved');

    if (isSessionSubmitted && !hasDirtyEdits) {
      toast.show({
        message: t('milk.alreadySubmitted'),
        tone: 'info',
        bottomOffset: 90,
      });
      return;
    }

    // Snapshot uncommitted draft overrides for graceful rollback on failure
    const prevMultiYieldOverrides = { ...multiYieldOverrides };
    const prevTankOverrides = { ...tankOverrides };
    const prevRawMilkLogs = rawMilkLogs;

    const batchToQueue: Array<{
      endpoint: string;
      method: 'POST';
      path: string;
      body: Record<string, unknown>;
    }> = [];

    for (const s of configuredSessions) {
      // Only save sessions that are the target session or have explicit user edits
      const hasExplicitEdits =
        s === session ||
        Boolean(Object.keys(multiYieldOverrides).some((id) => multiYieldOverrides[id]?.[s] !== undefined)) ||
        Boolean(Object.keys(tankOverrides).some((id) => tankOverrides[id]?.[s] !== undefined));

      if (!hasExplicitEdits) continue;

      const entriesToSave: Array<{
        cattleId: string;
        yieldL: number | null;
        baseUpdatedAt: string | null;
        tankId?: string | null;
      }> = [];

      for (const r of rows) {
        if (r.withholding) continue;
        const sEntry = r.sessions?.[s];
        const yieldVal = sEntry?.yieldL ?? (s === session ? r.yieldL : null);
        if (typeof yieldVal === 'number' && yieldVal > 0) {
          entriesToSave.push({
            cattleId: r.cattleId,
            yieldL: yieldVal,
            baseUpdatedAt: r.baseUpdatedAt,
            tankId: sEntry?.tankId ?? tankOverrides[r.cattleId]?.[s] ?? selectedTankId,
          });
        }
      }

      if (entriesToSave.length > 0) {
        batchToQueue.push({
          endpoint: 'milk.saveLog',
          method: 'POST',
          path: '/milk/log',
          body: {
            date,
            session: s,
            entries: entriesToSave,
          },
        });
      }
    }

    // The server rejects a submit for a session without milk, and the phone would keep it as "Not sent". Look past
    // the rows on screen: a search or shed filter can hide saved litres.
    const sessionKey = `${session.toLowerCase()}L`;
    const sessionHasMilk =
      batchToQueue.some((item) => item.body.session === session) ||
      rawMilkLogs.some((l) => Number((l.log as Record<string, unknown> | undefined)?.[sessionKey]) > 0) ||
      outboxRows.some((ob) => {
        const body = ob.body as { date?: string; session?: string; entries?: Array<{ yieldL: number | null }> } | null;
        return (
          ob.endpoint === 'milk.saveLog' &&
          ob.status !== 'failed' &&
          ob.status !== 'conflict' &&
          body?.date === date &&
          body.session === session &&
          Boolean(body.entries?.some((e) => Number(e.yieldL) > 0))
        );
      });

    // Every saved session needs its own submit, even one submitted before: a cow added later stays a draft and
    // never reaches the tank. The server collects only drafts, and a queued repeat answers 200.
    const sessionsToSubmit = new Set(batchToQueue.map((item) => item.body.session as MilkSession));
    if (!isSessionSubmitted && sessionHasMilk) sessionsToSubmit.add(session);
    for (const s of sessionsToSubmit) {
      batchToQueue.push({
        endpoint: 'milk.submit',
        method: 'POST',
        path: '/milk/submit',
        body: {
          date,
          session: s,
        },
      });
    }

    if (batchToQueue.length === 0) {
      toast.show({ message: t('milk.nothingToSave'), tone: 'info', bottomOffset: 90 });
      return;
    }

    isSavingRef.current = true;
    setIsSaving(true);

    // 0ms Optimistic Instant Handoff: create synthetic optimistic outbox rows
    const nowMs = Date.now();
    const optimisticQueuedRows: OutboxRow[] = batchToQueue.map((item, i) => ({
      seq: nowMs + i,
      localId: `opt-${nowMs}-${i}`,
      farmId: '',
      userId: '',
      endpoint: item.endpoint,
      method: item.method,
      path: item.path,
      body: item.body,
      dependsOn: null,
      status: 'pending',
      queuedAt: nowMs + i,
      attempts: 0,
      nextAttemptAt: null,
      lastError: null,
      conflict: null,
      result: null,
      doneAt: null,
    }));

    // Update outboxRows and clear overrides in the same React render pass
    setOutboxRows((prev) => [...prev, ...optimisticQueuedRows]);
    setMultiYieldOverrides({});

    // Optimistically update rawMilkLogs in memory so local cache never falls behind
    setRawMilkLogs((prev) => {
      const copy = [...prev];
      for (const item of batchToQueue) {
        if (item.endpoint === 'milk.saveLog') {
          const body = item.body as {
            date?: string;
            session?: MilkSession;
            entries?: Array<{ cattleId: string; yieldL: number | null }>;
          } | null;
          if (body && body.date === date && body.session && Array.isArray(body.entries)) {
            const sessionKey = `${body.session.toLowerCase()}L`;
            for (const entry of body.entries) {
              const idx = copy.findIndex((c) => c.cattleId === entry.cattleId);
              if (idx >= 0) {
                const item = copy[idx]!;
                const itemLog = (item.log as Record<string, unknown>) || {};
                copy[idx] = {
                  ...item,
                  log: {
                    ...itemLog,
                    [sessionKey]: entry.yieldL,
                  },
                };
              } else {
                copy.push({
                  cattleId: entry.cattleId,
                  log: {
                    [sessionKey]: entry.yieldL,
                  },
                });
              }
            }
          }
        }
      }
      return copy;
    });

    // Immediate user feedback (0ms perceived latency)
    toast.show({
      message: t('milk.saveSuccess'),
      tone: 'success',
      bottomOffset: 90,
    });

    try {
      // Atomic batch enqueue to SQLite
      const queuedRows = await sync.enqueueBatch(batchToQueue);
      if (queuedRows.length > 0) {
        lastSaveLocalId.current = queuedRows[queuedRows.length - 1]!.localId;
        setOutboxRows((prev) => [
          ...prev.filter(
            (r) =>
              !optimisticQueuedRows.some((o) => o.localId === r.localId) &&
              !queuedRows.some((q) => q.localId === r.localId),
          ),
          ...queuedRows,
        ]);
      }
      reloadData();
      sync.invalidate(['milk', 'dashboard']);
    } catch (err) {
      console.warn('Failed to save milk collection to SQLite, rolling back optimistic state:', err);
      // Graceful rollback: restore uncommitted draft overrides so no inputs are lost
      setOutboxRows((prev) =>
        prev.filter((r) => !optimisticQueuedRows.some((o) => o.localId === r.localId)),
      );
      setMultiYieldOverrides(prevMultiYieldOverrides);
      setTankOverrides(prevTankOverrides);
      setRawMilkLogs(prevRawMilkLogs);
      toast.show({
        message: t('milk.saveFailed'),
        tone: 'error',
        bottomOffset: 90,
      });
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  }, [
    isSubmitting,
    isSessionSubmitted,
    multiYieldOverrides,
    tankOverrides,
    rows,
    configuredSessions,
    session,
    selectedTankId,
    date,
    sync,
    reloadData,
    toast,
    t,
    rawMilkLogs,
    outboxRows,
  ]);

  // Submit current session
  const submitSession = useCallback(async () => {
    if (isSubmitting || isSaving) return;
    setIsSubmitting(true);
    try {
      await sync.enqueue({
        endpoint: 'milk.submit',
        method: 'POST',
        path: '/milk/submit',
        body: {
          date,
          session,
        },
      });
      reloadData();
      sync.invalidate(['milk', 'dashboard']);
      toast.show({
        message: t('milk.saveSuccess'),
        tone: 'success',
        bottomOffset: 90,
      });
    } catch (err) {
      console.warn('Failed to queue milk submit', err);
      toast.show({
        message: t('milk.saveFailed'),
        tone: 'error',
        bottomOffset: 90,
      });
    } finally {
      setIsSubmitting(false);
    }
  }, [isSubmitting, isSaving, sync, date, session, reloadData, toast, t]);

  return {
    activeTab,
    setActiveTab,
    date,
    setDate,
    changeDay,
    session,
    setSession,
    configuredSessions,
    updateConfiguredSessions,
    sheds,
    selectedShedId,
    setSelectedShedId,
    statusFilter,
    setStatusFilter,
    search,
    setSearch,
    rows,
    liveTotals,
    totalLitres,
    loggedCowsCount,
    tanks,
    selectedTankId,
    setSelectedTankId,
    calendarDays,
    isSessionSubmitted,
    isLoadingLogs,
    isSubmitting,
    isSaving,
    updateYield,
    updateContainer,
    saveAllDrafts,
    saveCollection,
    submitSession,
    reloadData,
  };
}
