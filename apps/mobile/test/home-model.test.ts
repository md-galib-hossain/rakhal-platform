import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compute7DayMilkSeries,
  computeHomeHerdCounts,
  computeTodayMilkPulse,
  computeTodayTasksPulse,
  getTopPendingTask,
  parseFinancialSnapshot,
  parseHerdStatusSnapshot,
  parseWeatherSnapshot,
} from '../src/home/home-model.ts';
import { parseCategoryFilter } from '../src/cattle/cattle-model.ts';
import { migrate } from '../src/offline/migrations.ts';
import {
  herdStatusKey,
  readHerdStatusSnapshot,
  writeHerdStatusSnapshot,
} from '../src/offline/pull.ts';
import { createSyncEngine } from '../src/offline/sync-engine.ts';
import { apiError, createFakeApi } from './helpers/fake-api.ts';
import { createNodeSqliteDb } from './helpers/node-sqlite-db.ts';

const SAMPLE_SNAPSHOT = {
  totalActive: 42,
  categoryBreakdown: { calf: 10, heifer: 8, cow: 20, bull: 2, steer: 2 },
  productionBreakdown: { milking: 14, dry: 6, fresh: 3 },
  reproductiveBreakdown: { open: 5, inseminated: 4, pregnant: 9, dryPeriod: 2 },
  healthBreakdown: { healthy: 39, sick: 2, inTreatment: 1, withholding: 1 },
  disposedBreakdown: { total: 5, sold: 3, culled: 1, deceased: 1 },
  fatteningCount: 4,
  repeatBreederCount: 2,
};

test('computeHomeHerdCounts computes categories and 7 core states live from SQLite cattle rows', () => {
  const cattleRows = [
    {
      id: '1',
      herdStatus: 'ACTIVE',
      animalCategory: 'COW',
      productionStatus: 'MILKING',
      lactationStage: 'FRESH',
      reproductiveStatus: 'OPEN',
      healthStatus: 'HEALTHY',
    },
    {
      id: '2',
      herdStatus: 'ACTIVE',
      animalCategory: 'COW',
      productionStatus: 'DRY',
      reproductiveStatus: 'PREGNANT',
      healthStatus: 'SICK',
    },
    {
      id: '3',
      herdStatus: 'ACTIVE',
      animalCategory: 'HEIFER',
      reproductiveStatus: 'BRED_AWAITING_CONFIRMATION',
      healthStatus: 'IN_TREATMENT',
    },
    {
      id: '4',
      herdStatus: 'ACTIVE',
      animalCategory: 'BULL',
      healthStatus: 'HEALTHY',
    },
    {
      id: '5',
      herdStatus: 'ACTIVE',
      animalCategory: 'CALF',
      healthStatus: 'HEALTHY',
    },
    {
      id: '6',
      herdStatus: 'ACTIVE',
      animalCategory: 'STEER',
      healthStatus: 'HEALTHY',
    },
    {
      id: '7',
      herdStatus: 'SOLD',
      animalCategory: 'COW',
      productionStatus: 'MILKING',
      healthStatus: 'SICK',
    },
  ];

  const live = parseHerdStatusSnapshot(SAMPLE_SNAPSHOT);
  const counts = computeHomeHerdCounts(cattleRows, live, null);

  assert.equal(counts.source, 'sqlite');
  assert.equal(counts.totalActive, 6);
  assert.deepEqual(counts.categories, { cows: 2, heifers: 1, bulls: 1, calves: 1, steers: 1 });
  assert.deepEqual(counts.states, {
    sick: 2,
    fresh: 1,
    milking: 1,
    pregnant: 1,
    inseminated: 1,
    open: 1,
    dry: 1,
    repeatBreeder: 2,
    fattening: 4,
  });
  assert.deepEqual(counts.disposed, { total: 5, sold: 3, culled: 1, deceased: 1 });
});

test('computeHomeHerdCounts falls back to cached herd-status snapshot when SQLite cattle is empty', () => {
  const cached = parseHerdStatusSnapshot(SAMPLE_SNAPSHOT);
  const counts = computeHomeHerdCounts([], null, cached);

  assert.equal(counts.source, 'snapshot');
  assert.equal(counts.totalActive, 42);
  assert.deepEqual(counts.categories, { cows: 20, heifers: 8, bulls: 2, calves: 10, steers: 2 });
  assert.deepEqual(counts.states, {
    sick: 3,
    fresh: 3,
    milking: 14,
    pregnant: 9,
    inseminated: 4,
    open: 5,
    dry: 6,
    repeatBreeder: 2,
    fattening: 4,
  });
});

test('computeTodayMilkPulse sums session yields and counts logged vs expected cows', () => {
  const pulse = computeTodayMilkPulse([
    { cattleId: 'c1', log: { morningL: 8.5, noonL: null, eveningL: 6.2, nightL: null } },
    { cattleId: 'c2', log: { morningL: 5.0, eveningL: 4.5 } },
    { cattleId: 'c3', log: {} },
  ]);

  assert.equal(pulse.totalLitres, 24.2);
  assert.equal(pulse.loggedCowsCount, 2);
  assert.equal(pulse.expectedCowsCount, 3);
});

test('computeTodayTasksPulse counts pending, completed, and overdue tasks', () => {
  const pulse = computeTodayTasksPulse(
    [
      { id: 't1', dueAt: '2026-12-02T09:00:00Z', status: 'PENDING', completedAt: null },
      { id: 't2', dueAt: '2026-12-02T14:00:00Z', status: 'COMPLETED', completedAt: '2026-12-02T13:00:00Z' },
      { id: 't3', dueAt: '2026-12-01T10:00:00Z', status: 'PENDING', completedAt: null },
      { id: 't4', dueAt: '2026-12-03T10:00:00Z', status: 'PENDING', completedAt: null },
    ],
    '2026-12-02',
  );

  assert.equal(pulse.totalToday, 2);
  assert.equal(pulse.completedToday, 1);
  assert.equal(pulse.pendingToday, 1);
  assert.equal(pulse.overdueCount, 1);
});

test('parseFinancialSnapshot parses valid payload and rejects malformed input', () => {
  const parsed = parseFinancialSnapshot({
    period: '2026-12',
    income: { current: 150000, previous: 120000, changePct: 25 },
    expenses: { current: 80000, previous: 70000, changePct: 14.3 },
    profit: { current: 70000, previous: 50000, changePct: 40 },
  });
  assert.ok(parsed);
  assert.equal(parsed.income.current, 150000);
  assert.equal(parsed.expenses.current, 80000);
  assert.equal(parsed.profit.current, 70000);
  assert.equal(parseFinancialSnapshot(null), null);
});

test('parseCategoryFilter validates and normalizes filter query params', () => {
  assert.equal(parseCategoryFilter('milking'), 'MILKING');
  assert.equal(parseCategoryFilter('BULL'), 'BULL');
  assert.equal(parseCategoryFilter('INSEMINATED'), 'INSEMINATED');
  assert.equal(parseCategoryFilter('unknown_key'), null);
  assert.equal(parseCategoryFilter(undefined), null);
});

test('writeHerdStatusSnapshot and readHerdStatusSnapshot round-trip in meta table', async () => {
  const db = createNodeSqliteDb();
  await migrate(db);
  assert.equal(herdStatusKey('farm-1'), 'herd_status:farm-1');
  assert.equal(await readHerdStatusSnapshot(db, 'farm-1'), null);

  await writeHerdStatusSnapshot(db, 'farm-1', SAMPLE_SNAPSHOT);
  const stored = await readHerdStatusSnapshot(db, 'farm-1');
  assert.deepEqual(stored, SAMPLE_SNAPSHOT);
});

test('sync engine stores /dashboard/herd-status snapshot and ignores 403 without breaking sync', async () => {
  const db = createNodeSqliteDb();
  await migrate(db);

  let return403 = true;
  const fake = createFakeApi((call) => {
    if (call.method === 'GET' && call.path === '/dashboard/herd-status') {
      if (return403) throw apiError(403, 'Forbidden', 'FORBIDDEN');
      return SAMPLE_SNAPSHOT;
    }
    if (call.method === 'GET' && call.path === '/milk/log') {
      return { entries: [] };
    }
    if (call.method === 'GET') {
      return [];
    }
    return {};
  });

  const engine = createSyncEngine({
    db,
    api: fake.api,
    session: { userId: 'u1', farmId: 'f1' },
    probe: async () => true,
    newId: () => 'id-1',
    now: () => Date.UTC(2026, 11, 2, 10, 0, 0),
  });

  await engine.start();
  assert.equal(engine.getSnapshot().state, 'idle');
  assert.equal(engine.getSnapshot().lastError, null);
  assert.equal(await readHerdStatusSnapshot(db, 'f1'), null);

  return403 = false;
  await engine.kick({ pull: true });
  assert.deepEqual(await readHerdStatusSnapshot(db, 'f1'), SAMPLE_SNAPSHOT);
  engine.stop();
});

test('compute7DayMilkSeries computes 7-day series and deltaPct from daily milkLog rows', () => {
  const series = compute7DayMilkSeries(
    [
      { cattleId: 'c1', avgYield7d: 10, prevDayYieldL: 10, log: { morningL: 7, eveningL: 5 } },
      { cattleId: 'c2', avgYield7d: 5, prevDayYieldL: 5, log: { morningL: 3 } },
    ],
    '2026-12-02',
  );

  assert.deepEqual(series.days, [15, 15, 15, 15, 15, 15, 15]);
  assert.equal(series.total7d, 105);
  assert.equal(series.todayLitres, 15);
  assert.equal(series.avgDaily, 15);
  assert.equal(series.deltaPct, 0);

  const growthSeries = compute7DayMilkSeries(
    [{ cattleId: 'c1', avgYield7d: 10, prevDayYieldL: 10, log: { morningL: 6, eveningL: 6 } }],
    '2026-12-02',
  );
  assert.deepEqual(growthSeries.days, [10, 10, 10, 10, 10, 10, 12]);
  assert.equal(growthSeries.total7d, 72);
  assert.equal(growthSeries.deltaPct, 20);
});

test('compute7DayMilkSeries buckets explicit date-tagged milkLog rows over 7 days', () => {
  const series = compute7DayMilkSeries(
    [
      { date: '2026-11-26', totalL: 10 },
      { date: '2026-11-30', totalL: 20 },
      { date: '2026-12-02', log: { morningL: 12, eveningL: 8 } },
    ],
    '2026-12-02',
  );

  assert.deepEqual(series.days, [10, 0, 0, 0, 20, 0, 20]);
  assert.equal(series.total7d, 50);
  assert.equal(series.todayLitres, 20);
  assert.equal(series.deltaPct, 300);
});

test('parseWeatherSnapshot parses temperature and humidity and rejects malformed input', () => {
  assert.deepEqual(parseWeatherSnapshot({ tempC: 29.4, humidityPct: 68.2 }), { tempC: 29, humidityPct: 68 });
  assert.deepEqual(parseWeatherSnapshot({ temperature: 31 }), { tempC: 31, humidityPct: null });
  assert.equal(parseWeatherSnapshot({}), null);
  assert.equal(parseWeatherSnapshot(null), null);
});

test('getTopPendingTask prioritizes overdue tasks then earliest due pending task', () => {
  const top = getTopPendingTask(
    [
      { id: 't1', name: 'Done task', dueAt: '2026-12-01T08:00:00Z', status: 'COMPLETED', completedAt: '2026-12-01T09:00:00Z' },
      { id: 't2', name: 'Today afternoon', dueAt: '2026-12-02T16:00:00Z', status: 'PENDING', completedAt: null },
      { id: 't3', name: 'Overdue vaccination', dueAt: '2026-12-01T10:00:00Z', status: 'PENDING', completedAt: null },
    ],
    '2026-12-02',
  );

  assert.deepEqual(top, {
    id: 't3',
    name: 'Overdue vaccination',
    dueAt: '2026-12-01T10:00:00Z',
    isOverdue: true,
  });

  assert.equal(
    getTopPendingTask([{ id: 't1', name: 'Done', dueAt: '2026-12-02T09:00:00Z', status: 'DONE' }], '2026-12-02'),
    null,
  );
});
