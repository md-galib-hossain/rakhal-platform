import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReportWrite,
  canReportSickness,
  seenAtFrom,
  buildSickBayQuery,
  dayOfIllness,
  emptyReportForm,
  findBlockingCase,
  nextStepWhen,
  parseCaseDetail,
  parseHeldPage,
  parseHerdHealth,
  parseSummary,
  parseSickBayPage,
  readTemperature,
  validateReport,
} from '../src/health/health-model.ts';

const NOW = Date.parse('2026-12-24T06:00:00.000Z'); // 12:00 in Dhaka
const COW = { id: 'c1', tagNumber: 'A-101', name: 'Lakshmi' };

test('summary: badges and held animals', () => {
  const summary = parseSummary({ sick: { cases: 3, animals: 2 }, work: { late: 2, today: 1, later: 9 }, withholding: { animals: 1, milk: 1, meat: 0 } });
  assert.deepEqual(summary, { sickCases: 3, workDue: 3, heldAnimals: 1, sickAnimals: 2, dueAnimals: 0, herd: { animals: 0, healthy: 0, healthyPct: null } });
});

test('herd health figures and held animals are read from the server shapes', () => {
  assert.deepEqual(parseHerdHealth({ herdHealthScore: 90, healthyAnimalCount: 18, totalAnimalCount: 20, medicineExpense: 1500 }), {
    healthyPct: 90,
    healthy: 18,
    total: 20,
    medicineExpense: 1500,
    month: { newCases: 0, recovered: 0, deaths: 0, cost: 0 },
  });
  const page = parseHeldPage(
    [{ cattle: { id: 'c1', tagNumber: 'A-1', name: null }, milkHeld: true, meatHeld: false, milkUntil: '2026-12-30T00:00:00.000Z', meatUntil: null, releasable: false }],
    { hasNextPage: false, endCursor: 'x' },
  );
  assert.equal(page.nextCursor, null);
  assert.equal(page.items[0]?.milkUntil, '2026-12-30T00:00:00.000Z');
  assert.equal(page.items[0]?.meatUntil, null);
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

test('the report is an ILLNESS animal event, stamped when saved, without empty fields', () => {
  const bare = buildReportWrite({ ...emptyReportForm(COW), condition: 'FEVER' }, NOW);
  assert.equal(bare.path, '/cattle/c1/events');
  assert.deepEqual(Object.keys(bare.body).sort(), ['eventAt', 'payload', 'type']);
  assert.equal(bare.body.type, 'ILLNESS');
  assert.equal(bare.body.eventAt, '2026-12-24T06:00:00.000Z');
  const { animalLabel, ...payload } = bare.body.payload as Record<string, unknown>;
  assert.equal(typeof animalLabel, 'string');
  assert.deepEqual(payload, { condition: 'FEVER', severity: 'MEDIUM', careType: 'CURATIVE' });

  const full = buildReportWrite(
    { ...emptyReportForm(COW), condition: 'MASTITIS', symptoms: ['Fever'], otherSymptoms: 'Shivering, Fever, ', temperature: '40', note: ' hot udder ', seenAt: NOW - 86_400_000 },
    NOW,
  );
  const sent = full.body.payload as Record<string, unknown>;
  assert.deepEqual(sent.symptoms, ['Fever', 'Shivering']);
  assert.equal(sent.temperature, 40);
  assert.equal(full.body.notes, 'hot udder');
  assert.equal(full.body.eventAt, '2026-12-23T06:00:00.000Z');
});

test('a picked time is read on the phone clock and cannot be in the future', () => {
  assert.equal(seenAtFrom('2026-12-20', 7, 30), new Date(2026, 11, 20, 7, 30).getTime());
  const form = { ...emptyReportForm(COW), condition: 'FEVER' as const };
  assert.equal(validateReport({ ...form, seenAt: NOW + 60_000 }, NOW).seenAt, 'health.report.error.future');
  assert.equal(validateReport({ ...form, seenAt: NOW }, NOW).seenAt, undefined);
});

test('reporting needs both cattle.event and healthcare.report-sickness', () => {
  assert.equal(canReportSickness(['cattle.event', 'healthcare.report-sickness']), true);
  assert.equal(canReportSickness(['healthcare.report-sickness']), false);
  assert.equal(canReportSickness(['cattle.event']), false);
});

test('only an open case with the same condition blocks a new report', () => {
  const cases = parseSickBayPage([{ id: 'h1', condition: 'MASTITIS' }], {}).items;
  assert.equal(findBlockingCase(cases, 'MASTITIS')?.id, 'h1');
  assert.equal(findBlockingCase(cases, 'FEVER'), undefined);
  assert.equal(findBlockingCase(cases, null), undefined);
});
