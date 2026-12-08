/**
 * Semen write-model tests (T-20261207-galib-06, node:test). Payload exactness vs the whitelisted
 * DTOs + the tankId null-vs-omit unassignment rule + capacity/vitality bounds.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { messages } from '../src/i18n/messages.ts';
import {
  EMPTY_BATCH_FORM,
  EMPTY_TANK_FORM,
  SEMEN_TYPE_VALUES,
  TARGET_SEX_VALUES,
  batchFormFromRow,
  buildBatchPayload,
  buildTankPayload,
  placementFieldState,
  slotLabel,
  tankFormFromRow,
  toTankPickOptions,
  validateBatchForm,
  validateTankForm,
  type BatchFormValues,
} from '../src/inventory/semen-write-model.ts';
import type { SemenBatchRow, SemenTankRow } from '../src/inventory/inventory-model.ts';

const identity = (k: string) => k;

test('enums match prisma (reproduction.enums.prisma)', () => {
  assert.deepEqual(SEMEN_TYPE_VALUES, ['CONVENTIONAL', 'SEX_SORTED']);
  assert.deepEqual(TARGET_SEX_VALUES, ['FEMALE', 'MALE']);
});

test('semen form label keys exist in both languages', () => {
  for (const key of [
    'inventory.semen.form.addTankTitle',
    'inventory.semen.form.capacityMin1',
    'inventory.semen.form.selectTank',
    'inventory.semen.form.savedBatch',
  ] as const) {
    assert.ok(messages.en[key] && messages.bn[key], key);
  }
});

test('buildTankPayload: required + trimmed optionals, ints', () => {
  const body = buildTankPayload({
    ...EMPTY_TANK_FORM,
    name: ' Dewar A ',
    strawCapacity: 200,
    modelManufacturer: ' Taylor ',
    storageLocation: ' Breeding ',
    numCanisters: 6,
    numCanes: null,
    numGoblets: 40,
  });
  assert.deepEqual(body, {
    name: 'Dewar A',
    strawCapacity: 200,
    modelManufacturer: 'Taylor',
    storageLocation: 'Breeding',
    numCanisters: 6,
    numGoblets: 40,
  });
  const minimal = buildTankPayload({ ...EMPTY_TANK_FORM, name: 'T', strawCapacity: 1 });
  assert.deepEqual(Object.keys(minimal).sort(), ['name', 'strawCapacity']);
  assert.ok(!('farmId' in body));
});

test('validateTankForm: name + capacity >= 1 + counts >= 0', () => {
  assert.deepEqual(validateTankForm({ ...EMPTY_TANK_FORM, name: 'T', strawCapacity: 10 }, identity), {});
  const errs = validateTankForm({ ...EMPTY_TANK_FORM }, identity);
  assert.equal(errs.name, 'inventory.form.required');
  assert.equal(errs.strawCapacity, 'inventory.form.required');
  assert.equal(validateTankForm({ ...EMPTY_TANK_FORM, name: 'T', strawCapacity: 0 }, identity).strawCapacity, 'inventory.semen.form.capacityMin1');
  assert.equal(validateTankForm({ ...EMPTY_TANK_FORM, name: 'T', strawCapacity: -3 }, identity).strawCapacity, 'inventory.semen.form.capacityMin1');
  assert.equal(validateTankForm({ ...EMPTY_TANK_FORM, name: 'T', strawCapacity: 5, numCanes: -1 }, identity).numCanes, 'inventory.form.nonNegative');
});

test('tankFormFromRow: numCanes stays null so PATCH leaves it untouched', () => {
  const row: SemenTankRow = {
    id: 't1',
    name: 'Dewar',
    strawCapacity: 300,
    strawInStock: 120,
    availableCapacity: 180,
    currentTempC: -196,
    ln2LevelPct: 70,
    storageLocation: 'Shed 2',
    modelManufacturer: 'Taylor-Wharton',
    numCanisters: 6,
    numGoblets: 40,
  };
  const form = tankFormFromRow(row);
  assert.equal(form.strawCapacity, 300);
  assert.equal(form.numCanes, null);
  assert.equal(form.numGoblets, 40);
  const body = buildTankPayload(form);
  assert.ok(!('numCanes' in body));
});

const batchFull: BatchFormValues = {
  ...EMPTY_BATCH_FORM,
  name: ' Sahiwal 07 ',
  strawQuantity: 60,
  costPerUnit: 450,
  batchCode: ' RB07 ',
  breed: ' Sahiwal ',
  strawColor: ' Yellow ',
  initialVitalityPct: 78,
  lowStrawThreshold: 5,
  semenType: 'SEX_SORTED',
  targetSex: 'FEMALE',
  tankId: 't1',
  canister: ' C2 ',
  goblet: ' G5 ',
  notes: ' good ',
};

test('buildBatchPayload: exact required + trimmed optionals; no bull/father/mother from mobile', () => {
  const body = buildBatchPayload(batchFull);
  assert.deepEqual(Object.keys(body).sort(), [
    'batchCode',
    'breed',
    'canister',
    'costPerUnit',
    'goblet',
    'initialVitalityPct',
    'lowStrawThreshold',
    'name',
    'notes',
    'semenType',
    'strawColor',
    'strawQuantity',
    'tankId',
    'targetSex',
  ]);
  assert.equal(body.name, 'Sahiwal 07');
  assert.equal(body.strawQuantity, 60);
  assert.ok(!('bullId' in body) && !('fatherId' in body) && !('motherId' in body));
  assert.ok(!('farmId' in body));
});

test('tankId rule: create omits No-tank; edit un-assigns with null; keeps when it had none', () => {
  const noTank = { ...EMPTY_BATCH_FORM, name: 'B', strawQuantity: 10, costPerUnit: 100 };
  assert.ok(!('tankId' in buildBatchPayload(noTank, { hadTankId: null })), 'create no tank omits');
  assert.deepEqual(
    buildBatchPayload({ ...noTank, tankId: 't9' }, { hadTankId: null }),
    { name: 'B', strawQuantity: 10, costPerUnit: 100, tankId: 't9' },
  );
  const assigned = { ...noTank, tankId: '' };
  assert.equal(buildBatchPayload(assigned, { hadTankId: 't1' }).tankId, null, 'edit -> no tank sends null');
  assert.ok(!('tankId' in buildBatchPayload(assigned, { hadTankId: null })), 'edit kept none stays omitted');
});

test('validateBatchForm: cost REQUIRED (RAKHAL-330), vitality 0-100', () => {
  assert.deepEqual(validateBatchForm(batchFull, identity), {});
  const errs = validateBatchForm({ ...EMPTY_BATCH_FORM }, identity);
  assert.equal(errs.name, 'inventory.form.required');
  assert.equal(errs.strawQuantity, 'inventory.form.required');
  assert.equal(errs.costPerUnit, 'inventory.form.required', 'cost is required on the DTO');
  assert.equal(validateBatchForm({ ...batchFull, initialVitalityPct: 101 }, identity).initialVitalityPct, 'inventory.form.percentRange');
  assert.equal(validateBatchForm({ ...batchFull, initialVitalityPct: 0 }, identity).initialVitalityPct, undefined);
  assert.equal(validateBatchForm({ ...batchFull, strawQuantity: -1 }, identity).strawQuantity, 'inventory.form.nonNegative');
});

test('batchFormFromRow round-trips the row', () => {
  const row: SemenBatchRow = {
    id: 'b1',
    name: 'Red Bull',
    batchCode: 'RB1',
    breed: 'Sahiwal',
    strawColor: 'Red',
    semenType: 'CONVENTIONAL',
    targetSex: null,
    strawQuantity: 12,
    lowStrawThreshold: 5,
    lowStraw: false,
    tankId: 't1',
    canister: 'C1',
    goblet: 'G2',
    costPerUnit: 400,
    initialVitalityPct: 80,
    notes: null,
  };
  const form = batchFormFromRow(row);
  assert.equal(form.tankId, 't1');
  assert.equal(form.targetSex, '');
  assert.equal(form.notes, '');
  const body = buildBatchPayload(form, { hadTankId: row.tankId });
  assert.equal(body.tankId, 't1');
});

test('toTankPickOptions maps loaded tanks with their declared slot counts', () => {
  const opts = toTankPickOptions([
    {
      id: 't1', name: 'A', strawCapacity: 1, strawInStock: 0, availableCapacity: 1,
      currentTempC: null, ln2LevelPct: null, storageLocation: null, modelManufacturer: null,
      numCanisters: 6, numGoblets: 40,
    },
    {
      id: 't2', name: 'B', strawCapacity: 1, strawInStock: 0, availableCapacity: 1,
      currentTempC: null, ln2LevelPct: null, storageLocation: null, modelManufacturer: null,
      numCanisters: null, numGoblets: null,
    },
  ]);
  assert.deepEqual(opts, [
    { id: 't1', name: 'A', numCanisters: 6, numGoblets: 40 },
    { id: 't2', name: 'B', numCanisters: null, numGoblets: null },
  ]);
});

// --- placement field state (T-20261208-galib-07) ---------------------------------------------

test('placementFieldState: tank without declared counts keeps the free-text field, no hint', () => {
  assert.deepEqual(placementFieldState('', null), { kind: 'text', outsideSlots: false });
  assert.deepEqual(placementFieldState('C2', null), { kind: 'text', outsideSlots: false });
  assert.deepEqual(placementFieldState('গবেলেট ১২', 0), { kind: 'text', outsideSlots: false });
  assert.deepEqual(placementFieldState('C2', undefined), { kind: 'text', outsideSlots: false });
});

test('placementFieldState: picker mode with empty value or a value inside the declared slots', () => {
  assert.deepEqual(placementFieldState('', 6), { kind: 'picker', slot: null });
  assert.deepEqual(placementFieldState('C2', 6), { kind: 'picker', slot: 2 });
  // non-canonical stored labels normalise onto their slot in picker mode
  assert.deepEqual(placementFieldState('canister-3', 6), { kind: 'picker', slot: 3 });
  assert.deepEqual(placementFieldState('গোবলেট ১২', 40), { kind: 'picker', slot: 12 });
});

test('placementFieldState: legacy/out-of-range value falls back to text WITH the hint', () => {
  assert.deepEqual(placementFieldState('top shelf', 6), { kind: 'text', outsideSlots: true });
  assert.deepEqual(placementFieldState('C9', 6), { kind: 'text', outsideSlots: true });
  assert.deepEqual(placementFieldState('গবেলেট ১২', 8), { kind: 'text', outsideSlots: true });
});

// --- no-tank lock (T-20261208-galib-08) --------------------------------------------------------

test('placementFieldState: no tank selected -> noTank, regardless of stored value or counts', () => {
  assert.deepEqual(placementFieldState('', 6, false), { kind: 'noTank' });
  assert.deepEqual(placementFieldState('C2', 6, false), { kind: 'noTank' });
  assert.deepEqual(placementFieldState('top shelf', null, false), { kind: 'noTank' });
  assert.deepEqual(placementFieldState('C9', 0, false), { kind: 'noTank' });
  // default keeps the pre-08 two-argument semantics
  assert.deepEqual(placementFieldState('', 6), { kind: 'picker', slot: null });
  assert.deepEqual(placementFieldState('', null), { kind: 'text', outsideSlots: false });
});

test('semen placement no-tank hint keys exist in both languages', () => {
  for (const key of [
    'inventory.semen.form.placementNeedsTank',
    'inventory.semen.form.tankEnablesSlots',
  ] as const) {
    assert.ok(messages.en[key] && messages.bn[key], key);
  }
});

test('slotLabel builds the canonical picker value the storage map parses', () => {
  assert.equal(slotLabel('C', 2), 'C2');
  assert.equal(slotLabel('G', 12), 'G12');
});
