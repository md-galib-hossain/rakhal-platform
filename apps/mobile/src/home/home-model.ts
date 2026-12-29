/**
 * Pure domain model for the Mobile Home dashboard (no React, no React Native: node --test imports this file).
 *
 * Computes live herd counts from SQLite cached `cattle` rows (falling back to the cached `/dashboard/herd-status`
 * snapshot when local cattle is empty), extracts disposed/fattening/repeat-breeder counts from live or cached
 * `/dashboard/herd-status`, and computes Today's Milk Pulse and today's tasks from local SQLite rows.
 */

import { parseCowTasks, taskDueDayDiff, todayIso, type CowTaskItem } from '../cattle/cattle-detail-model.ts';
import { groupTasks } from '../tasks/tasks-model.ts';

export interface HerdCategoryBreakdown {
  calf: number;
  heifer: number;
  cow: number;
  bull: number;
  steer: number;
}

export interface HerdProductionBreakdown {
  milking: number;
  dry: number;
  fresh: number;
}

export interface HerdReproductiveBreakdown {
  open: number;
  inseminated: number;
  pregnant: number;
  dryPeriod: number;
}

export interface HerdHealthBreakdown {
  healthy: number;
  sick: number;
  inTreatment: number;
  withholding: number;
}

export interface HerdDisposedBreakdown {
  total: number;
  sold: number;
  culled: number;
  deceased: number;
}

export interface HerdStatusSnapshot {
  totalActive: number;
  categoryBreakdown: HerdCategoryBreakdown;
  productionBreakdown: HerdProductionBreakdown;
  reproductiveBreakdown: HerdReproductiveBreakdown;
  healthBreakdown: HerdHealthBreakdown;
  disposedBreakdown: HerdDisposedBreakdown;
  fatteningCount: number;
  repeatBreederCount: number;
}

export interface FinancialMetric {
  current: number;
  previous: number;
  changePct: number | null;
}

export interface FinancialSnapshot {
  period: string;
  income: FinancialMetric;
  expenses: FinancialMetric;
  profit: FinancialMetric;
}

export interface HomeHerdCounts {
  totalActive: number;
  categories: {
    cows: number;
    heifers: number;
    bulls: number;
    calves: number;
    steers: number;
  };
  states: {
    sick: number;
    fresh: number;
    milking: number;
    pregnant: number;
    inseminated: number;
    open: number;
    dry: number;
    repeatBreeder: number;
    fattening: number;
  };
  disposed: HerdDisposedBreakdown;
  source: 'sqlite' | 'snapshot' | 'empty';
}

export interface TodayMilkPulse {
  totalLitres: number;
  loggedCowsCount: number;
  expectedCowsCount: number;
}

export interface WeatherSnapshot {
  tempC: number | null;
  humidityPct: number | null;
}

export interface Milk7DaySeries {
  days: number[];
  total7d: number;
  todayLitres: number;
  avgDaily: number;
  deltaPct: number | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asNum(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asNullableNum(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asStr(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function parseMetric(raw: unknown): FinancialMetric {
  const rec = asRecord(raw);
  return {
    current: asNum(rec?.current),
    previous: asNum(rec?.previous),
    changePct: asNullableNum(rec?.changePct),
  };
}

/** Parse a `/dashboard/herd-status` response or cached meta snapshot; returns null if missing/invalid. */
export function parseHerdStatusSnapshot(raw: unknown): HerdStatusSnapshot | null {
  const rec = asRecord(raw);
  if (!rec) return null;

  const cat = asRecord(rec.categoryBreakdown);
  const prod = asRecord(rec.productionBreakdown);
  const repro = asRecord(rec.reproductiveBreakdown);
  const health = asRecord(rec.healthBreakdown);
  const disposed = asRecord(rec.disposedBreakdown);

  const hasAny =
    typeof rec.totalActive === 'number' ||
    cat !== null ||
    prod !== null ||
    repro !== null ||
    health !== null ||
    disposed !== null;

  if (!hasAny) return null;

  return {
    totalActive: asNum(rec.totalActive),
    categoryBreakdown: {
      calf: asNum(cat?.calf),
      heifer: asNum(cat?.heifer),
      cow: asNum(cat?.cow),
      bull: asNum(cat?.bull),
      steer: asNum(cat?.steer),
    },
    productionBreakdown: {
      milking: asNum(prod?.milking),
      dry: asNum(prod?.dry),
      fresh: asNum(prod?.fresh),
    },
    reproductiveBreakdown: {
      open: asNum(repro?.open),
      inseminated: asNum(repro?.inseminated),
      pregnant: asNum(repro?.pregnant),
      dryPeriod: asNum(repro?.dryPeriod),
    },
    healthBreakdown: {
      healthy: asNum(health?.healthy),
      sick: asNum(health?.sick),
      inTreatment: asNum(health?.inTreatment),
      withholding: asNum(health?.withholding),
    },
    disposedBreakdown: {
      total: asNum(disposed?.total),
      sold: asNum(disposed?.sold),
      culled: asNum(disposed?.culled),
      deceased: asNum(disposed?.deceased),
    },
    fatteningCount: asNum(rec.fatteningCount),
    repeatBreederCount: asNum(rec.repeatBreederCount),
  };
}

/** Parse a `/dashboard/financial-snapshot` response; returns null if missing/invalid. */
export function parseFinancialSnapshot(raw: unknown): FinancialSnapshot | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  if (!rec.income && !rec.expenses && !rec.profit) return null;
  return {
    period: asStr(rec.period) ?? '',
    income: parseMetric(rec.income),
    expenses: parseMetric(rec.expenses),
    profit: parseMetric(rec.profit),
  };
}

/**
 * Compute Home herd counts:
 * - `totalActive`, 5 categories, and 7 core states are computed live from SQLite `cattle` rows when non-empty,
 *   falling back to `cachedHerdStatus` / `liveHerdStatus` if local cattle is empty.
 * - `disposed`, `repeatBreeder`, and `fattening` come from `liveHerdStatus` when online, falling back to
 *   `cachedHerdStatus` when offline.
 */
export function computeHomeHerdCounts(
  cattleRows: readonly Record<string, unknown>[],
  liveHerdStatus: HerdStatusSnapshot | null,
  cachedHerdStatus: HerdStatusSnapshot | null,
): HomeHerdCounts {
  const snapshot = liveHerdStatus ?? cachedHerdStatus;
  const disposed: HerdDisposedBreakdown = snapshot?.disposedBreakdown ?? {
    total: 0,
    sold: 0,
    culled: 0,
    deceased: 0,
  };
  const repeatBreeder = snapshot?.repeatBreederCount ?? 0;
  const fattening = snapshot?.fatteningCount ?? 0;

  if (cattleRows.length > 0) {
    let totalActive = 0;
    let cows = 0;
    let heifers = 0;
    let bulls = 0;
    let calves = 0;
    let steers = 0;

    let sick = 0;
    let fresh = 0;
    let milking = 0;
    let pregnant = 0;
    let inseminated = 0;
    let open = 0;
    let dry = 0;

    for (const row of cattleRows) {
      const herdStatus = asStr(row.herdStatus)?.toUpperCase();
      if (herdStatus && herdStatus !== 'ACTIVE') continue;

      totalActive += 1;

      const cat = asStr(row.animalCategory)?.toUpperCase();
      if (cat === 'COW') cows += 1;
      else if (cat === 'HEIFER') heifers += 1;
      else if (cat === 'BULL') bulls += 1;
      else if (cat === 'CALF') calves += 1;
      else if (cat === 'STEER') steers += 1;

      const health = asStr(row.healthStatus)?.toUpperCase();
      if (health === 'SICK' || health === 'IN_TREATMENT' || health === 'QUARANTINE') {
        sick += 1;
      }

      const lactation = asStr(row.lactationStage)?.toUpperCase();
      if (lactation === 'FRESH') {
        fresh += 1;
      }

      const prod = asStr(row.productionStatus)?.toUpperCase();
      if (prod === 'MILKING') milking += 1;
      else if (prod === 'DRY') dry += 1;

      const repro = asStr(row.reproductiveStatus)?.toUpperCase();
      if (repro === 'PREGNANT') pregnant += 1;
      else if (repro === 'BRED_AWAITING_CONFIRMATION') inseminated += 1;
      else if (repro === 'OPEN') open += 1;
    }

    return {
      totalActive,
      categories: { cows, heifers, bulls, calves, steers },
      states: {
        sick,
        fresh,
        milking,
        pregnant,
        inseminated,
        open,
        dry,
        repeatBreeder,
        fattening,
      },
      disposed,
      source: 'sqlite',
    };
  }

  if (snapshot) {
    return {
      totalActive: snapshot.totalActive,
      categories: {
        cows: snapshot.categoryBreakdown.cow,
        heifers: snapshot.categoryBreakdown.heifer,
        bulls: snapshot.categoryBreakdown.bull,
        calves: snapshot.categoryBreakdown.calf,
        steers: snapshot.categoryBreakdown.steer,
      },
      states: {
        sick: snapshot.healthBreakdown.sick + snapshot.healthBreakdown.inTreatment,
        fresh: snapshot.productionBreakdown.fresh,
        milking: snapshot.productionBreakdown.milking,
        pregnant: snapshot.reproductiveBreakdown.pregnant,
        inseminated: snapshot.reproductiveBreakdown.inseminated,
        open: snapshot.reproductiveBreakdown.open,
        dry: snapshot.productionBreakdown.dry,
        repeatBreeder,
        fattening,
      },
      disposed,
      source: 'snapshot',
    };
  }

  return {
    totalActive: 0,
    categories: { cows: 0, heifers: 0, bulls: 0, calves: 0, steers: 0 },
    states: {
      sick: 0,
      fresh: 0,
      milking: 0,
      pregnant: 0,
      inseminated: 0,
      open: 0,
      dry: 0,
      repeatBreeder: 0,
      fattening: 0,
    },
    disposed,
    source: 'empty',
  };
}

/** Sum today's milk yield and cow logging progress from SQLite `milkLog` rows. */
export function computeTodayMilkPulse(milkLogRows: readonly Record<string, unknown>[]): TodayMilkPulse {
  let total = 0;
  let loggedCowsCount = 0;

  for (const row of milkLogRows) {
    const log = asRecord(row.log);
    if (!log) continue;

    const sessions = [
      asNullableNum(log.morningL),
      asNullableNum(log.noonL),
      asNullableNum(log.eveningL),
      asNullableNum(log.nightL),
    ];

    const hasSessionValue = sessions.some((v) => v !== null);
    let cowSum = 0;
    if (hasSessionValue) {
      for (const v of sessions) {
        if (v !== null && v > 0) cowSum += v;
      }
    } else {
      const totalL = asNullableNum(log.totalL);
      if (totalL !== null && totalL > 0) cowSum = totalL;
    }

    if (hasSessionValue || cowSum > 0) {
      loggedCowsCount += 1;
    }
    total += cowSum;
  }

  return {
    totalLitres: Math.round(total * 10) / 10,
    loggedCowsCount,
    expectedCowsCount: milkLogRows.length,
  };
}

/** Rows shown in the Home "Today's Tasks" section before "+N more". */
export const HOME_TASK_LIMIT = 3;

export interface HomeTasks {
  /** Late work (an earlier day, or past its time today), oldest first. */
  overdue: CowTaskItem[];
  /** Open work due later today. */
  dueToday: CowTaskItem[];
  /** Tasks due today that are done, out of every task due today (cancelled ones are not counted). */
  doneToday: number;
  totalToday: number;
}

export interface HomeTasksOptions {
  /** Cached `cattle` rows, to name the animal (the task cache only keeps its id). */
  cattleRows?: readonly Record<string, unknown>[];
  /** Tasks completed on this device and still waiting in the outbox. */
  queuedDoneIds?: ReadonlySet<string>;
}

/**
 * Today's work from the SQLite `tasks` rows, grouped exactly like the Tasks hub (`groupTasks`). The cache keeps no
 * `displayStatus`, so it is derived here with the server rule: an open, unblocked task past `dueAt` is overdue.
 * Future and cancelled tasks are left out.
 */
export function computeHomeTasks(
  taskRows: readonly Record<string, unknown>[],
  now: Date,
  { cattleRows = [], queuedDoneIds }: HomeTasksOptions = {},
): HomeTasks {
  const today = todayIso(now);
  const cattle = new Map(cattleRows.map((row) => [asStr(row.id), row]));
  const open: CowTaskItem[] = [];
  let doneToday = 0;
  let totalToday = 0;

  for (const task of parseCowTasks(taskRows)) {
    if (task.status === 'CANCELLED') continue;
    const dueToday = taskDueDayDiff(task.dueAt, today) === 0;
    if (dueToday) totalToday += 1;
    if (task.status === 'COMPLETED' || task.completedAt !== null || queuedDoneIds?.has(task.id)) {
      if (dueToday) doneToday += 1;
      continue;
    }
    const late = task.status !== 'BLOCKED' && Date.parse(task.dueAt) < now.getTime();
    const cow = task.relatedCattleId ? cattle.get(task.relatedCattleId) : undefined;
    const tagNumber = asStr(cow?.tagNumber);
    open.push({
      ...task,
      displayStatus: late ? 'overdue' : task.displayStatus,
      relatedCattle: tagNumber ? { id: task.relatedCattleId!, tagNumber, name: asStr(cow?.name) } : task.relatedCattle,
    });
  }

  open.sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const groups = groupTasks(open, 'all', today);
  const items = (kind: 'overdue' | 'today') => groups.find((group) => group.kind === kind)?.items ?? [];

  return { overdue: items('overdue'), dueToday: items('today'), doneToday, totalToday };
}

/** Parse an optional `/dashboard/weather` response; returns null if missing or invalid. */
export function parseWeatherSnapshot(raw: unknown): WeatherSnapshot | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const tempC =
    asNullableNum(rec.tempC) ??
    asNullableNum(rec.temperatureC) ??
    asNullableNum(rec.temperature) ??
    asNullableNum(rec.temp);
  const humidityPct =
    asNullableNum(rec.humidityPct) ??
    asNullableNum(rec.humidity) ??
    asNullableNum(rec.rh);
  if (tempC === null && humidityPct === null) return null;
  return {
    tempC: tempC !== null ? Math.round(tempC) : null,
    humidityPct: humidityPct !== null ? Math.round(humidityPct) : null,
  };
}

function rowMilkYield(row: Record<string, unknown>): number {
  const log = asRecord(row.log);
  if (log) {
    const sessions = [
      asNullableNum(log.morningL),
      asNullableNum(log.noonL),
      asNullableNum(log.eveningL),
      asNullableNum(log.nightL),
    ];
    if (sessions.some((v) => v !== null)) {
      let sum = 0;
      for (const v of sessions) {
        if (v !== null && v > 0) sum += v;
      }
      return sum;
    }
    const totalL = asNullableNum(log.totalL);
    if (totalL !== null && totalL > 0) return totalL;
  }
  const direct = asNullableNum(row.totalL) ?? asNullableNum(row.yieldL);
  return direct !== null && direct > 0 ? direct : 0;
}

function shiftIsoDay(isoDay: string, deltaDays: number): string {
  const parts = isoDay.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return isoDay;
  const ms = Date.UTC(parts[0]!, parts[1]! - 1, parts[2]! + deltaDays);
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Compute a 7-day milk series (oldest -> today) from SQLite `milkLog` rows.
 * - If rows carry explicit `date` / `milkDate` fields, buckets them into the 7 days ending at `todayIso`.
 * - Otherwise (standard daily `milkLog` cache from `pull.ts`), uses today's `log` for day 6,
 *   `prevDayYieldL` (or `avgYield7d`) for day 5, and `avgYield7d` for days 0..4.
 */
export function compute7DayMilkSeries(
  milkLogRows: readonly Record<string, unknown>[],
  todayIso: string,
): Milk7DaySeries {
  const dayKeys = Array.from({ length: 7 }, (_, i) => shiftIsoDay(todayIso, i - 6));
  const hasExplicitDates = milkLogRows.some((r) => asStr(r.date ?? r.milkDate) !== null);

  let days: number[];
  if (hasExplicitDates) {
    const buckets = new Map<string, number>(dayKeys.map((k) => [k, 0]));
    for (const row of milkLogRows) {
      const rawDate = asStr(row.date ?? rDateFallback(row));
      if (!rawDate) continue;
      const key = rawDate.slice(0, 10);
      if (buckets.has(key)) {
        buckets.set(key, (buckets.get(key) ?? 0) + rowMilkYield(row));
      }
    }
    days = dayKeys.map((k) => Math.round((buckets.get(k) ?? 0) * 10) / 10);
  } else {
    let todaySum = 0;
    let prevDaySum = 0;
    let avgSum = 0;
    for (const row of milkLogRows) {
      todaySum += rowMilkYield(row);
      const avg7d = asNullableNum(row.avgYield7d);
      const prevDay = asNullableNum(row.prevDayYieldL);
      const safeAvg = avg7d !== null && avg7d > 0 ? avg7d : 0;
      const safePrev = prevDay !== null && prevDay >= 0 ? prevDay : safeAvg;
      avgSum += safeAvg;
      prevDaySum += safePrev;
    }
    const prior = Math.round(avgSum * 10) / 10;
    const yesterday = Math.round(prevDaySum * 10) / 10;
    const today = Math.round(todaySum * 10) / 10;
    days = [prior, prior, prior, prior, prior, yesterday, today];
  }

  const total7d = Math.round(days.reduce((a, b) => a + b, 0) * 10) / 10;
  const todayLitres = days[6] ?? 0;
  const avgDaily = Math.round((total7d / 7) * 10) / 10;
  const prevSixSum = days.slice(0, 6).reduce((a, b) => a + b, 0);
  const prevSixAvg = prevSixSum / 6;
  const deltaPct =
    prevSixAvg > 0 ? Math.round(((todayLitres - prevSixAvg) / prevSixAvg) * 1000) / 10 : null;

  return {
    days,
    total7d,
    todayLitres,
    avgDaily,
    deltaPct,
  };
}

function rDateFallback(row: Record<string, unknown>): unknown {
  return row.milkDate ?? null;
}
