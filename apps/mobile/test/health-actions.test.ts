import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compatibleUnits,
  lineProblem,
  mortalityBody,
  newLine,
  parseMedicines,
  parseUnits,
  readFee,
  treatmentBody,
  updateBody,
  type Medicine,
} from '../src/health/case-actions-model.ts';
import { parseCaseDetail } from '../src/health/health-model.ts';

const UNITS = parseUnits([
  { id: 'ml', name: 'millilitre', symbol: 'ml', dimension: 'VOLUME', conversionToBase: '1' },
  { id: 'l', name: 'litre', symbol: 'L', dimension: 'VOLUME', conversionToBase: 1000 },
  { id: 'pc', name: 'piece', symbol: 'pc', dimension: 'COUNT', conversionToBase: 1 },
  { id: 'box', name: 'box', symbol: 'box', dimension: 'COUNT', conversionToBase: 10 },
]);

const [OXY] = parseMedicines({
  items: [{ id: 'm1', name: 'Oxytetracycline', currentStock: '40', unit: { id: 'ml', symbol: 'ml' } }],
}) as [Medicine];

test('dose units are only those the server can convert to the stock unit', () => {
  assert.deepEqual(compatibleUnits(UNITS, 'ml').map((u) => u.id), ['ml', 'l']);
  assert.deepEqual(compatibleUnits(UNITS, 'pc').map((u) => u.id), ['pc']);
  assert.deepEqual(compatibleUnits(UNITS, null), []);
});

test('a treatment line needs a medicine, a dose and a unit', () => {
  const line = newLine('1', false);
  assert.equal(lineProblem(line, true), 'health.treat.error.medicine');
  assert.equal(lineProblem({ ...line, medicine: OXY }, true), 'health.treat.error.dose');
  assert.equal(lineProblem({ ...line, medicine: OXY, dose: '0' }, true), 'health.treat.error.dose');
  assert.equal(lineProblem({ ...line, medicine: OXY, dose: '5' }, true), 'health.treat.error.unit');
  assert.equal(lineProblem({ ...line, medicine: OXY, dose: '৫', unitId: 'ml' }, true), null);
  assert.equal(lineProblem(newLine('2', true), false), 'health.treat.error.name');
  assert.equal(lineProblem({ ...newLine('2', true), name: 'Herbal', dose: '1', unitText: 'cup' }, false), null);
});

test('treatment body: inventory takes stock, a typed name does not, no account is ever sent', () => {
  const picked = { ...newLine('1', false), medicine: OXY, dose: '5', unitId: 'ml' };
  assert.deepEqual(treatmentBody(picked, UNITS, 200), {
    medicineId: 'm1',
    medicineName: 'Oxytetracycline',
    route: 'IM',
    doseAmount: 5,
    doseUnit: 'ml',
    doseUnitId: 'ml',
    vetCost: 200,
  });
  assert.deepEqual(treatmentBody({ ...newLine('2', true, 'ORAL'), name: ' Herbal ', dose: '1.5', unitText: 'cup' }, [], null), {
    outsideInventory: true,
    medicineName: 'Herbal',
    route: 'ORAL',
    doseAmount: 1.5,
    doseUnit: 'cup',
  });
});

test('fee: empty and zero send nothing, junk blocks', () => {
  assert.deepEqual(readFee(''), { ok: true, amount: null });
  assert.deepEqual(readFee('0'), { ok: true, amount: null });
  assert.deepEqual(readFee('৫০০'), { ok: true, amount: 500 });
  assert.equal(readFee('abc').ok, false);
});

test('health update always sends symptoms and omits what was not picked', () => {
  assert.deepEqual(
    updateBody({ progress: 'WORSENING', symptoms: [], temperature: 40.1, appetite: null, appearance: null, observation: '  ' }),
    { clinicalProgress: 'WORSENING', symptoms: [], temperature: 40.1 },
  );
});

test('mortality body carries the required facts and drops empty ones', () => {
  const now = Date.parse('2026-12-24T06:00:00.000Z');
  assert.deepEqual(
    mortalityBody(
      {
        cause: 'Old age',
        vetSignOff: '',
        symptoms: ['Fever'],
        postMortem: false,
        disposalMethod: null,
        disposalCost: null,
        disposalLocation: ' ',
        notes: ' found in the morning ',
      },
      now,
    ),
    {
      deathDate: '2026-12-24T06:00:00.000Z',
      primaryCauseOfDeath: 'Old age',
      postMortemPerformed: false,
      symptoms: ['Fever'],
      additionalNotes: 'found in the morning',
    },
  );
});

test('a health update temperature sent as a decimal string is kept', () => {
  const detail = parseCaseDetail({
    id: 'h1',
    cattle: { id: 'c1' },
    healthUpdates: [{ id: 'u1', clinicalProgress: 'IMPROVING', temperature: '38.6', recordedAt: '2026-12-24T06:00:00.000Z' }],
  });
  const update = detail.events.find((e) => e.kind === 'update');
  assert.equal(update?.kind === 'update' ? update.temperature : null, 38.6);
});
