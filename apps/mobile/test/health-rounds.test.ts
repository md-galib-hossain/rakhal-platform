import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byUrgency, dayToIso, needsAttention, parseGrid, parseRounds, parseTask, recordRequest } from '../src/health/rounds-model.ts';

const round = (key: string, extra: Record<string, unknown> = {}) => ({
  roundKey: key,
  healthPlan: { id: 'p1', name: 'FMD' },
  startDate: '2026-12-01',
  status: 'RUNNING',
  ...extra,
});

test('rounds sort by late, then due today, then next step', () => {
  const rounds = parseRounds([
    round('later', { nextDueDate: '2026-12-30' }),
    round('none'),
    round('today', { stepsDueToday: 2 }),
    round('late', { stepsOverdue: 1 }),
  ]);
  assert.deepEqual([...rounds].sort(byUrgency).map((r) => r.key), ['late', 'today', 'later', 'none']);
  assert.deepEqual(rounds.map(needsAttention), [false, false, true, true]);
});

test('grid cells keep the server state and the next page cursor', () => {
  const grid = parseGrid(
    {
      round: round('a'),
      columns: [{ key: 's1', dayNumber: 1, title: 'Dose 1' }],
      rows: [{ runKey: 'r1', healthCaseId: null, cattle: { id: 'c', tagNumber: 'A-1' }, cells: { s1: { taskId: 't1', state: 'overdue', dueDate: '2026-12-02' } } }],
    },
    { hasNextPage: true, endCursor: 'next' },
  );
  assert.equal(grid.rows[0]?.cells.s1?.state, 'overdue');
  assert.equal(grid.nextCursor, 'next');
});

test('recording sends no medicine or dose: the server takes them from the step', () => {
  const now = Date.parse('2026-12-24T06:00:00.000Z');
  const at = '2026-12-24T06:00:00.000Z';
  assert.deepEqual(recordRequest(parseTask({ id: 't1', healthCaseId: 'h1', medicineName: 'Oxy', doseAmount: '5', doseUnit: 'ml' }), now), {
    path: '/health/cases/h1/log-treatment',
    body: { healthTaskId: 't1', administeredAt: at },
  });
  assert.deepEqual(recordRequest(parseTask({ id: 't2', medicineId: 'm1' }), now), {
    path: '/health/tasks/t2/log-treatment',
    body: { administeredAt: at },
  });
  assert.deepEqual(recordRequest(parseTask({ id: 't3', healthCaseId: 'h1' }), now), { path: '/health/tasks/t3/complete', body: {} });
});

test('a picked day stays on that farm day', () => {
  assert.equal(new Date(dayToIso('2026-12-31')).getDate(), 31);
});
