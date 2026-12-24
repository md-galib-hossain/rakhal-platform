import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReportBody,
  buildSickBayQuery,
  dayOfIllness,
  emptyReportForm,
  findBlockingCase,
  lateSteps,
  nextStepWhen,
  parseCaseDetail,
  parseDashboard,
  parseSickBayPage,
  readTemperature,
  validateReport,
} from '../src/health/health-model.ts';

const NOW = Date.parse('2026-12-24T06:00:00.000Z'); // 12:00 in Dhaka
const COW = { id: 'c1', tagNumber: 'A-101', name: 'Lakshmi' };

test('dashboard figures and late steps follow the web stat strip', () => {
  const summary = parseDashboard({
    sickBayCount: 2,
    herdHealthScore: 90,
    healthyAnimalCount: 18,
    totalAnimalCount: 20,
    safetyWithdrawalCount: 1,
    medicineExpense: 1500,
  });
  assert.deepEqual(summary, { sick: 2, healthyPct: 90, healthy: 18, total: 20, withheld: 1, medicineExpense: 1500 });
  assert.equal(lateSteps([{ stepsOverdue: 2 }, { stepsOverdue: 0 }, { stepsOverdue: 3 }]), 5);
  assert.equal(lateSteps(null), 0);
});

test('sick bay query sends only what is set', () => {
  assert.deepEqual(buildSickBayQuery('ALL', null, '  ', null), { limit: 20 });
  assert.deepEqual(buildSickBayQuery('STABLE', 'HIGH', ' A-1 ', 'c9'), {
    limit: 20,
    status: 'STABLE',
    priority: 'HIGH',
    search: 'A-1',
    cursor: 'c9',
  });
});

test('a sick bay row is read from the server shape; unknown enums fall back', () => {
  const page = parseSickBayPage(
    [
      {
        id: 'h1',
        cattleId: 'c1',
        caseCode: 'HC-00001',
        cattle: { id: 'c1', tagNumber: 'A-101', name: null },
        condition: 'SOMETHING_NEW',
        priority: 'HIGH',
        status: 'ACTIVE',
        startDate: '2026-12-23T03:00:00.000Z',
        tasks: [{ id: 't1', title: 'Second dose', dueDateTime: '2026-12-22T03:00:00.000Z', status: 'PENDING' }],
        withdrawalDaysLeft: 3,
      },
    ],
    { hasNextPage: true, endCursor: 'h1' },
  );
  assert.equal(page.hasMore, true);
  assert.equal(page.nextCursor, 'h1');
  const row = page.items[0]!;
  assert.equal(row.condition, null);
  assert.equal(row.cow.name, null);
  assert.equal(row.nextTask?.title, 'Second dose');
  assert.equal(row.withdrawalDaysLeft, 3);
});

test('days are farm (Dhaka) days: the report day is day 1', () => {
  // 23:30 Dhaka on the 23rd is 17:30Z; at noon on the 24th that is day 2.
  assert.equal(dayOfIllness('2026-12-23T17:30:00.000Z', NOW), 2);
  assert.equal(dayOfIllness('2026-12-24T01:00:00.000Z', NOW), 1);
  assert.deepEqual(nextStepWhen('2026-12-24T12:00:00.000Z', NOW), { key: 'health.step.today', days: 0, overdue: false });
  assert.equal(nextStepWhen('2026-12-27T03:00:00.000Z', NOW).days, 3);
  assert.deepEqual(nextStepWhen('2026-12-22T03:00:00.000Z', NOW), { key: 'health.step.overdue', days: 2, overdue: true });
});

test('case history: newest first, a logged step shows once, pending steps are not history', () => {
  const detail = parseCaseDetail({
    id: 'h1',
    startDate: '2026-12-20T03:00:00.000Z',
    priority: 'MEDIUM',
    status: 'IMPROVING',
    reportedBy: 'cmabcdefghijklmnopqrstuv',
    tasks: [
      { id: 't1', title: 'Dose 1', dueDateTime: '2026-12-21T03:00:00.000Z', status: 'COMPLETED' },
      { id: 't2', title: 'Dose 2', dueDateTime: '2026-12-26T03:00:00.000Z', status: 'PENDING' },
    ],
    treatmentLogs: [{ id: 'l1', healthTaskId: 't1', administeredAt: '2026-12-21T04:00:00.000Z', medicineName: 'X', doseAmount: 5, doseUnit: 'ml' }],
    healthUpdates: [{ id: 'u1', recordedAt: '2026-12-22T04:00:00.000Z', clinicalProgress: 'IMPROVING', temperature: 39 }],
  });
  assert.deepEqual(
    detail.events.map((e) => e.kind),
    ['update', 'treatment', 'opened'],
  );
  assert.equal(detail.events[2]?.kind === 'opened' && detail.events[2].actor, null);
  assert.equal(detail.nextTask?.title, 'Dose 2');
});

test('temperature: empty is allowed, Bangla digits are read, out of range is refused', () => {
  assert.deepEqual(readTemperature(''), { state: 'empty' });
  assert.deepEqual(readTemperature('৩৯.৫'), { state: 'ok', value: 39.5 });
  assert.equal(readTemperature('34').state, 'invalid');
  assert.equal(readTemperature('46').state, 'invalid');
  assert.equal(readTemperature('abc').state, 'invalid');
});

test('report: animal and condition are required', () => {
  assert.deepEqual(Object.keys(validateReport(emptyReportForm(null))), ['cow', 'condition']);
  assert.deepEqual(validateReport({ ...emptyReportForm(COW), condition: 'FEVER' }), {});
});

test('report body carries the DTO fields, stamps the day seen and drops empty ones', () => {
  const bare = buildReportBody({ ...emptyReportForm(COW), condition: 'FEVER' }, NOW);
  assert.deepEqual(bare, {
    cattleId: 'c1',
    condition: 'FEVER',
    careType: 'CURATIVE',
    priority: 'MEDIUM',
    startDate: '2026-12-24T06:00:00.000Z',
  });
  const full = buildReportBody(
    { ...emptyReportForm(COW), condition: 'MASTITIS', symptoms: ['Fever'], otherSymptoms: 'Shivering, Fever, ', temperature: '40', note: ' hot udder ' },
    NOW,
  );
  assert.deepEqual(full.symptoms, ['Fever', 'Shivering']);
  assert.equal(full.temperature, 40);
  assert.equal(full.note, 'hot udder');
});

test('only an open case with the same condition blocks a new report', () => {
  const cases = parseSickBayPage([{ id: 'h1', condition: 'MASTITIS' }], {}).items;
  assert.equal(findBlockingCase(cases, 'MASTITIS')?.id, 'h1');
  assert.equal(findBlockingCase(cases, 'FEVER'), undefined);
  assert.equal(findBlockingCase(cases, null), undefined);
});
