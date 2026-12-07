/**
 * Medicine write-model tests (T-20261207-galib-04, node:test). The payload tests are the
 * whitelist defence: the API runs ValidationPipe with forbidNonWhitelisted, so these assert
 * EXACTLY the DTO fields - no extras, correct types, optionals omitted when blank.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { messages } from '../src/i18n/messages.ts';
import {
  ADJUST_REASON_KEYS,
  ADJUST_REASON_VALUES,
  EMPTY_ADJUST_FORM,
  EMPTY_MEDICINE_FORM,
  MEDICINE_CATEGORY_VALUES,
  MEDICINE_TYPE_VALUES,
  buildAdjustPayload,
  buildMedicinePayload,
  dateOnly,
  medicineErrorMessage,
  medicineFormFromRow,
  toUnitOptions,
  validateAdjustForm,
  validateMedicineForm,
  type MedicineFormValues,
} from '../src/inventory/medicine-write-model.ts';

const identity = (k: string) => k;

const full: MedicineFormValues = {
  ...EMPTY_MEDICINE_FORM,
  name: ' Oxytetracycline ',
  type: 'INJECTABLE',
  category: 'ANTIBIOTIC',
  unitId: 'unit_ml',
  currentStock: 100,
  costPerUnit: 25.5,
  purchaseDate: '2026-12-01',
  expiryDate: '2027-12-01',
  lowStockThreshold: 10,
  milkWithdrawalDays: 3,
  meatWithdrawalDays: 30,
  manufacturer: ' Acme ',
  batchId: ' B-9 ',
  notes: ' cool ',
};

test('enums match the server', () => {
  assert.deepEqual(MEDICINE_TYPE_VALUES, ['LIQUID', 'POWDER', 'TABLET', 'INJECTABLE', 'BOLUS', 'OINTMENT', 'OTHER']);
  assert.deepEqual(MEDICINE_CATEGORY_VALUES, [
    'ANTIBIOTIC',
    'ANTIPARASITIC',
    'VACCINE',
    'VITAMIN',
    'MINERAL',
    'HORMONE',
    'ANTI_INFLAMMATORY',
    'ANALGESIC',
    'OTHER',
  ]);
});

test('adjust reasons: the four manual ones, never PURCHASE or SALE', () => {
  assert.deepEqual(ADJUST_REASON_VALUES, ['TREATMENT', 'ADJUSTMENT', 'EXPIRED_DISPOSED', 'CORRECTION']);
  for (const key of Object.values(ADJUST_REASON_KEYS)) {
    assert.ok(messages.en[key] && messages.bn[key], String(key));
  }
});

test('buildMedicinePayload: exact CreateMedicineDto field set, trimmed values', () => {
  const body = buildMedicinePayload(full);
  assert.deepEqual(Object.keys(body).sort(), [
    'batchId',
    'category',
    'costPerUnit',
    'currentStock',
    'expiryDate',
    'lowStockThreshold',
    'manufacturer',
    'meatWithdrawalDays',
    'milkWithdrawalDays',
    'name',
    'notes',
    'purchaseDate',
    'type',
    'unitId',
  ]);
  assert.equal(body.name, 'Oxytetracycline');
  assert.equal(body.manufacturer, 'Acme');
  assert.equal(body.batchId, 'B-9');
  assert.equal(body.notes, 'cool');
  assert.equal(body.currentStock, 100);
  assert.equal(body.costPerUnit, 25.5);
  assert.equal(body.purchaseDate, '2026-12-01');
});

test('buildMedicinePayload: optionals omitted when blank; never a farmId/imageUrl', () => {
  const body = buildMedicinePayload({ ...EMPTY_MEDICINE_FORM, ...full, lowStockThreshold: null, milkWithdrawalDays: null, meatWithdrawalDays: null, manufacturer: '', batchId: '', notes: '' });
  assert.deepEqual(Object.keys(body).sort(), [
    'category',
    'costPerUnit',
    'currentStock',
    'expiryDate',
    'name',
    'purchaseDate',
    'type',
    'unitId',
  ]);
  assert.ok(!('farmId' in body));
  assert.ok(!('imageUrl' in body));
});

test('withdrawal days are integers on the wire', () => {
  const body = buildMedicinePayload({ ...full, milkWithdrawalDays: 3.9, meatWithdrawalDays: 0 });
  assert.equal(body.milkWithdrawalDays, 3);
  assert.equal(body.meatWithdrawalDays, 0);
});

test('validateMedicineForm: required fields + ranges + expiry >= purchase', () => {
  assert.deepEqual(validateMedicineForm(full, identity), {});
  const errs = validateMedicineForm({ ...EMPTY_MEDICINE_FORM }, identity);
  for (const field of ['name', 'type', 'category', 'unitId', 'currentStock', 'costPerUnit', 'purchaseDate', 'expiryDate']) {
    assert.equal(errs[field as keyof typeof errs], 'inventory.form.required', field);
  }
  assert.equal(validateMedicineForm({ ...full, currentStock: -1 }, identity).currentStock, 'inventory.form.nonNegative');
  assert.equal(validateMedicineForm({ ...full, costPerUnit: -0.5 }, identity).costPerUnit, 'inventory.form.nonNegative');
  assert.equal(validateMedicineForm({ ...full, expiryDate: '2025-01-01' }, identity).expiryDate, 'inventory.form.expiryBeforePurchase');
  assert.equal(validateMedicineForm({ ...full, expiryDate: full.purchaseDate }, identity).expiryDate, undefined, 'equal dates ok');
  assert.equal(validateMedicineForm({ ...full, lowStockThreshold: -1 }, identity).lowStockThreshold, 'inventory.form.nonNegative');
});

test('dateOnly: ISO to day, garbage to empty', () => {
  assert.equal(dateOnly('2026-12-05T17:30:30.484Z'), '2026-12-05');
  assert.equal(dateOnly(null), '');
  assert.equal(dateOnly('nope'), '');
});

test('medicineFormFromRow: prefill maps the row fields', () => {
  const form = medicineFormFromRow({
    id: 'm1',
    name: 'Ivermectin',
    batchId: 'B-1',
    category: 'ANTIPARASITIC',
    type: 'INJECTABLE',
    unitId: 'unit_ml',
    unitSymbol: 'mL',
    currentStock: 5,
    costPerUnit: 40,
    lowStockThreshold: 2,
    purchaseDate: '2026-10-01T00:00:00.000Z',
    expiryDate: '2027-10-01T00:00:00.000Z',
    stockStatus: 'low',
    expiryStatus: 'ok',
    manufacturer: null,
    milkWithdrawalDays: 35,
    meatWithdrawalDays: null,
    notes: 'note',
  });
  assert.equal(form.unitId, 'unit_ml');
  assert.equal(form.purchaseDate, '2026-10-01');
  assert.equal(form.expiryDate, '2027-10-01');
  assert.equal(form.meatWithdrawalDays, null);
  assert.equal(form.manufacturer, '');
});

test('adjust payload: signed amount + reason, notes only when set', () => {
  assert.deepEqual(buildAdjustPayload({ amount: 10, sign: -1, reason: 'TREATMENT', notes: ' ' }), {
    adjustment: -10,
    reason: 'TREATMENT',
  });
  assert.deepEqual(buildAdjustPayload({ amount: 4, sign: 1, reason: 'CORRECTION', notes: ' count fix ' }), {
    adjustment: 4,
    reason: 'CORRECTION',
    notes: 'count fix',
  });
});

test('adjust validation: empty/zero, negatives, over-removal guarded by current stock', () => {
  assert.ok(validateAdjustForm({ ...EMPTY_ADJUST_FORM }, 50).amount);
  assert.ok(validateAdjustForm({ amount: 5, sign: 1, reason: '', notes: '' }, 50).reason);
  assert.equal(validateAdjustForm({ amount: 60, sign: -1, reason: 'CORRECTION', notes: '' }, 50).negative, 'inventory.adjust.wouldGoNegative');
  assert.equal(validateAdjustForm({ amount: 60, sign: 1, reason: 'CORRECTION', notes: '' }, 50).negative, undefined);
  assert.deepEqual(validateAdjustForm({ amount: 5, sign: -1, reason: 'TREATMENT', notes: '' }, 50), {});
});

test('toUnitOptions: defensive parse + dimension asc, symbol asc sort', () => {
  const opts = toUnitOptions([
    { id: 'u3', name: 'Tablet', symbol: 'tab', dimension: 'COUNT' },
    { id: 'u1', name: 'Kilogram', symbol: 'kg', dimension: 'WEIGHT' },
    { id: 'u2', name: 'Millilitre', symbol: 'mL', dimension: 'VOLUME' },
    { id: '', name: 'broken', symbol: 'x' },
    { id: 'u5' },
    'junk',
    null,
  ]);
  assert.deepEqual(opts.map((o) => o.id), ['u3', 'u2', 'u1']);
  assert.equal(opts[0]?.symbol, 'tab');
  assert.deepEqual(toUnitOptions(undefined), []);
});

test('medicineErrorMessage: 409 conflict, server message, generic fallback', () => {
  const texts = { conflict: 'C', fallback: 'F' };
  assert.equal(medicineErrorMessage({ status: 409, message: 'gone' }, texts), 'C');
  assert.equal(medicineErrorMessage(new Error('Name already taken'), texts), 'Name already taken');
  assert.equal(medicineErrorMessage('boom', texts), 'F');
});

test('form label keys exist in both languages', () => {
  for (const key of [
    'inventory.form.addTitle',
    'inventory.form.editTitle',
    'inventory.form.required',
    'inventory.action.edit',
    'inventory.action.adjust',
    'inventory.adjust.title',
  ] as const) {
    assert.ok(messages.en[key] && messages.bn[key], key);
  }
});
