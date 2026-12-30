import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  draftFrom,
  emptyDraft,
  isDraftValid,
  parsePlan,
  parseShortfalls,
  planBody,
  readTime,
  stepDate,
  stepProblem,
} from '../src/health/plans/plans-model.ts';

const step = { key: 1, day: '1', medicineId: 'm1', medicineName: 'Oxy', stockUnitId: 'ml', dose: '৫', unitId: 'ml', time: '8:00', original: null };

test('a new plan sends the web payload, Bangla digits included', () => {
  const draft = { ...emptyDraft(), name: ' Mastitis ', days: '৩', condition: 'MASTITIS', steps: [step] };
  assert.equal(isDraftValid(draft), true);
  assert.deepEqual(planBody(draft, false), {
    name: 'Mastitis',
    category: 'TREATMENT',
    planType: 'MEDICAL',
    cycleLengthDays: 3,
    condition: 'MASTITIS',
    steps: [
      { dayNumber: 1, title: 'Oxy', actionType: 'MEDICINE', instruction: 'Oxy', medicineId: 'm1', medicineName: 'Oxy', doseAmount: 5, doseUnitId: 'ml', timeOfDay: '08:00' },
    ],
  });
});

test('editing keeps what the form does not show and clears what was removed', () => {
  const plan = parsePlan({
    id: 'p1',
    name: 'Round',
    category: 'VACCINATION',
    cycleLengthDays: 2,
    steps: [
      { dayNumber: 2, title: 'Check', actionType: 'ADMINISTRATIVE' },
      { dayNumber: 1, title: 'FMD', actionType: 'MEDICINE', medicineId: 'm1', medicineName: 'FMD', doseAmount: '2.5', doseUnitId: 'ml', route: 'SC', milkWithdrawalDays: 3, timeOfDay: '09:00' },
    ],
    stats: { kind: 'PREVENTION', appliedTo: 4, inProgress: 1, coverageRate: 75 },
  });
  assert.equal(plan.rate, 75);
  const draft = draftFrom(plan);
  const first = draft.steps[0]!;
  const body = planBody({ ...draft, steps: [{ ...first, time: '' }, draft.steps[1]!] }, true);
  assert.equal(body.description, '');
  assert.equal(body.condition, null);
  const [medicine, other] = body.steps as Record<string, unknown>[];
  assert.equal(medicine!.route, 'SC');
  assert.equal(medicine!.milkWithdrawalDays, 3);
  assert.equal(medicine!.doseAmount, 2.5);
  assert.equal('timeOfDay' in medicine!, false);
  const swapped = planBody({ ...draft, steps: [{ ...first, medicineId: 'm2', medicineName: 'Other' }] }, true).steps[0] as Record<string, unknown>;
  assert.equal('route' in swapped, false);
  assert.equal('milkWithdrawalDays' in swapped, false);
  assert.equal(other!.actionType, 'ADMINISTRATIVE');
  assert.equal('medicineId' in other!, false);
});

test('a step needs a medicine, a dose, a unit and a readable time', () => {
  assert.equal(stepProblem(step), null);
  assert.equal(stepProblem({ ...step, medicineId: null }), 'healthPlans.error.medicine');
  assert.equal(stepProblem({ ...step, dose: '0' }), 'healthPlans.error.dose');
  assert.equal(stepProblem({ ...step, unitId: '' }), 'healthPlans.error.unit');
  assert.equal(stepProblem({ ...step, day: '0' }), 'healthPlans.error.day');
  assert.equal(stepProblem({ ...step, time: '25:00' }), 'healthPlans.error.time');
  assert.equal(readTime(''), '');
});

test('day 1 is the start date; stock is short only when the server says so', () => {
  assert.equal(stepDate('2026-12-31', 2).getFullYear(), 2027);
  assert.equal(stepDate('2026-12-27', 1).getDate(), 27);
  assert.deepEqual(parseShortfalls({ ok: true, shortfalls: [] }), []);
  assert.equal(parseShortfalls({ ok: false, shortfalls: [{ medicineName: 'Oxy', needed: 20, available: 5, unit: 'ml' }] }).length, 1);
});
