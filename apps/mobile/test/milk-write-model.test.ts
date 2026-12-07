/**
 * Milk write-model tests (T-20261207-galib-07, node:test). Payload exactness vs the whitelisted
 * DTOs; required name/tankType/capacity; percentage bounds; create-only seed; edit OMITS
 * currentVolumeL; adjust signed + non-zero; the activity whitelist EXCLUDES SALE; the
 * negative/over-capacity client guards; the after-preview rounding; the row echo fields.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { messages } from '../src/i18n/messages.ts';
import {
  EMPTY_MILK_ADJUST_FORM,
  EMPTY_MILK_FORM,
  MILK_ADJUST_ACTIVITY_KEYS,
  MILK_ADJUST_ACTIVITY_VALUES,
  MILK_TANK_TYPE_VALUES,
  buildMilkAdjustPayload,
  buildMilkCreatePayload,
  buildMilkEditPayload,
  milkFormFromRow,
  milkVolumeAfter,
  validateMilkAdjustForm,
  validateMilkForm,
  type MilkAdjustFormValues,
  type MilkFormValues,
} from '../src/inventory/milk-write-model.ts';
import { toMilkTankRow, type MilkTankRow } from '../src/inventory/inventory-model.ts';

const identity = (k: string) => k;

const fullForm: MilkFormValues = {
  ...EMPTY_MILK_FORM,
  name: ' Tank A ',
  tankType: 'SELLABLE',
  totalCapacityL: 2000,
  currentVolumeL: 350,
  fatPct: 4.1,
  proteinPct: 3.4,
  snfPct: 8.6,
  targetTempC: 3.5,
  agitationIntervalMin: 30.9,
  smartSensorId: ' SN-12 ',
};

test('enums match prisma (inventory.enums.prisma) and the whitelist excludes SALE', () => {
  assert.deepEqual(MILK_TANK_TYPE_VALUES, ['SELLABLE', 'WITHHOLDING']);
  assert.deepEqual(MILK_ADJUST_ACTIVITY_VALUES, ['COLLECTION', 'ADJUSTMENT', 'TRANSFER', 'CALF_ALLOCATION']);
  assert.ok(!(MILK_ADJUST_ACTIVITY_VALUES as readonly string[]).includes('SALE'), 'SALE is system-written only');
});

test('milk form label keys exist in both languages', () => {
  for (const key of [
    'inventory.milk.form.addTitle',
    'inventory.milk.form.editTitle',
    'inventory.milk.form.tankType',
    'inventory.milk.form.totalCapacity',
    'inventory.milk.form.startVolume',
    'inventory.milk.form.belowCurrent',
    'inventory.milk.form.qualitySection',
    'inventory.milk.form.equipmentSection',
    'inventory.milk.form.targetTemp',
    'inventory.milk.form.agitationInterval',
    'inventory.milk.form.sensorId',
    'inventory.milk.form.saved',
    'inventory.milk.form.failed',
    'inventory.milk.form.conflict',
    'inventory.milk.adjust.action',
    'inventory.milk.adjust.title',
    'inventory.milk.adjust.current',
    'inventory.milk.adjust.capacity',
    'inventory.milk.adjust.amount',
    'inventory.milk.adjust.after',
    'inventory.milk.adjust.source',
    'inventory.milk.adjust.wouldOverflow',
    'inventory.milk.adjust.saved',
    'inventory.milk.adjust.failed',
    'inventory.milk.primary.action',
    'inventory.milk.primary.saved',
    'inventory.milk.primary.failed',
    ...Object.values(MILK_ADJUST_ACTIVITY_KEYS),
  ] as const) {
    assert.ok(messages.en[key] && messages.bn[key], key);
  }
});

test('buildMilkCreatePayload: exact DTO fields, trimmed strings, int truncation', () => {
  const body = buildMilkCreatePayload(fullForm);
  assert.deepEqual(body, {
    name: 'Tank A',
    tankType: 'SELLABLE',
    totalCapacityL: 2000,
    currentVolumeL: 350,
    fatPct: 4.1,
    proteinPct: 3.4,
    snfPct: 8.6,
    targetTempC: 3.5,
    agitationIntervalMin: 30,
    smartSensorId: 'SN-12',
  });
  assert.ok(!('farmId' in body) && !('saleLineId' in body) && !('assignedShedId' in body));
});

test('buildMilkCreatePayload: minimal required set only (optionals omitted, never nulls)', () => {
  const minimal = buildMilkCreatePayload({ ...EMPTY_MILK_FORM, name: 'B', totalCapacityL: 500 });
  assert.deepEqual(Object.keys(minimal).sort(), ['name', 'tankType', 'totalCapacityL']);
  // An explicit 0 seed IS sent (0 is a valid opening volume; null means "not set").
  assert.deepEqual(buildMilkCreatePayload({ ...minimal0(), currentVolumeL: 0 }), {
    name: 'B',
    tankType: 'SELLABLE',
    totalCapacityL: 500,
    currentVolumeL: 0,
  });
});

function minimal0(): MilkFormValues {
  return { ...EMPTY_MILK_FORM, name: 'B', totalCapacityL: 500 };
}

test('validateMilkForm: required name/tankType/capacity; bounds; percent range', () => {
  assert.deepEqual(validateMilkForm(fullForm, identity), {});
  const errs = validateMilkForm({ ...EMPTY_MILK_FORM, tankType: '' }, identity);
  assert.equal(errs.name, 'inventory.form.required');
  assert.equal(errs.tankType, 'inventory.form.required');
  assert.equal(errs.totalCapacityL, 'inventory.form.required');
  assert.equal(validateMilkForm({ ...EMPTY_MILK_FORM, name: 'N', totalCapacityL: -1 }, identity).totalCapacityL, 'inventory.form.nonNegative');
  assert.equal(validateMilkForm({ ...EMPTY_MILK_FORM, name: 'N', totalCapacityL: 10, fatPct: 101 }, identity).fatPct, 'inventory.form.percentRange');
  assert.equal(validateMilkForm({ ...EMPTY_MILK_FORM, name: 'N', totalCapacityL: 10, snfPct: -0.5 }, identity).snfPct, 'inventory.form.percentRange');
  assert.equal(validateMilkForm({ ...EMPTY_MILK_FORM, name: 'N', totalCapacityL: 10, proteinPct: 0 }, identity).proteinPct, undefined);
  assert.equal(validateMilkForm({ ...EMPTY_MILK_FORM, name: 'N', totalCapacityL: 10, agitationIntervalMin: -5 }, identity).agitationIntervalMin, 'inventory.form.nonNegative');
  assert.equal(validateMilkForm({ ...EMPTY_MILK_FORM, name: 'N', totalCapacityL: 10, currentVolumeL: -1 }, identity).currentVolumeL, 'inventory.form.nonNegative');
});

test('validateMilkForm: edit hides the seed rule + blocks capacity below the stored volume', () => {
  const base = { ...EMPTY_MILK_FORM, name: 'N', tankType: 'WITHHOLDING', totalCapacityL: 1000 };
  // A stale seed value never errors in edit mode (the field is not editable there).
  assert.deepEqual(validateMilkForm({ ...base, currentVolumeL: -9 }, identity, { mode: 'edit', existingVolumeL: 100 }), {});
  // Capacity under the current stored volume mirrors the server 400.
  const shrink = validateMilkForm({ ...base, totalCapacityL: 80 }, identity, { mode: 'edit', existingVolumeL: 200, existingVolumeText: '200' });
  assert.equal(shrink.totalCapacityL, 'inventory.milk.form.belowCurrent');
  // Equal to the stored volume is fine (the server rejects only strictly below).
  assert.equal(validateMilkForm({ ...base, totalCapacityL: 200 }, identity, { mode: 'edit', existingVolumeL: 200 }).totalCapacityL, undefined);
});

test('buildMilkEditPayload: never carries the create-only seed', () => {
  const body = buildMilkEditPayload(fullForm);
  assert.ok(!('currentVolumeL' in body), 'PATCH must not set volume — adjust-volume owns it');
  assert.deepEqual(body, {
    name: 'Tank A',
    tankType: 'SELLABLE',
    totalCapacityL: 2000,
    fatPct: 4.1,
    proteinPct: 3.4,
    snfPct: 8.6,
    targetTempC: 3.5,
    agitationIntervalMin: 30,
    smartSensorId: 'SN-12',
  });
});

test('milkFormFromRow: prefills echoes, keeps seed unset, nulls stay omitted', () => {
  const row: MilkTankRow = {
    id: 'm1',
    name: 'Hold',
    tankType: 'WITHHOLDING',
    totalCapacityL: 1500,
    currentVolumeL: 400,
    fillPct: 26.7,
    fatPct: null,
    proteinPct: 3.2,
    snfPct: null,
    targetTempC: 4,
    agitationIntervalMin: null,
    smartSensorId: 'S9',
    isPrimary: false,
    isActive: true,
  };
  const form = milkFormFromRow(row);
  assert.equal(form.currentVolumeL, null);
  assert.equal(form.tankType, 'WITHHOLDING');
  assert.equal(form.targetTempC, 4);
  assert.equal(form.smartSensorId, 'S9');
  const body = buildMilkEditPayload(form);
  assert.deepEqual(body, {
    name: 'Hold',
    tankType: 'WITHHOLDING',
    totalCapacityL: 1500,
    proteinPct: 3.2,
    targetTempC: 4,
    smartSensorId: 'S9',
  });
});

test('toMilkTankRow parses the equipment echo fields (null-safe)', () => {
  const row = toMilkTankRow({
    id: 'm9',
    name: 'Echo',
    tankType: 'SELLABLE',
    totalCapacityL: 100,
    currentVolumeL: 10,
    fillPct: 10,
    isPrimary: true,
    isActive: true,
    targetTempC: 3.5,
    agitationIntervalMin: 15,
    smartSensorId: 'SN-9',
  })!;
  assert.equal(row.targetTempC, 3.5);
  assert.equal(row.agitationIntervalMin, 15);
  assert.equal(row.smartSensorId, 'SN-9');
  const bare = toMilkTankRow({ id: 'm10', name: 'Bare', totalCapacityL: 0, currentVolumeL: 0 })!;
  assert.equal(bare.targetTempC, null);
  assert.equal(bare.agitationIntervalMin, null);
  assert.equal(bare.smartSensorId, null);
});

const adjust = (over: Partial<MilkAdjustFormValues> = {}): MilkAdjustFormValues => ({
  ...EMPTY_MILK_ADJUST_FORM,
  amount: 100,
  sign: 1,
  activity: 'COLLECTION',
  ...over,
});
const limits = { currentVolumeL: 500, totalCapacityL: 1000 };

test('validateMilkAdjustForm: amount required + non-zero, activity required', () => {
  assert.deepEqual(validateMilkAdjustForm(adjust(), limits), {});
  assert.equal(validateMilkAdjustForm(adjust({ amount: null }), limits).amount, 'inventory.form.required');
  assert.equal(validateMilkAdjustForm(adjust({ amount: 0 }), limits).amount, 'inventory.form.required', 'delta 0 is a server 400');
  assert.equal(validateMilkAdjustForm(adjust({ activity: '' }), limits).activity, 'inventory.form.required');
});

test('validateMilkAdjustForm: SALE is never an acceptable manual activity', () => {
  const errs = validateMilkAdjustForm(adjust({ activity: 'SALE' }), limits);
  assert.equal(errs.activity, 'inventory.form.required');
  assert.equal(validateMilkAdjustForm(adjust({ activity: 'NONSENSE' }), limits).activity, 'inventory.form.required');
});

test('validateMilkAdjustForm: negative + over-capacity guards mirror the server', () => {
  assert.equal(validateMilkAdjustForm(adjust({ amount: 600, sign: -1 }), limits).negative, 'inventory.adjust.wouldGoNegative');
  // Exact zero balance is allowed (removing everything).
  assert.equal(validateMilkAdjustForm(adjust({ amount: 500, sign: -1 }), limits).negative, undefined);
  assert.equal(validateMilkAdjustForm(adjust({ amount: 501, sign: 1 }), limits).overflow, 'inventory.milk.adjust.wouldOverflow');
  // Exactly to capacity is allowed.
  assert.equal(validateMilkAdjustForm(adjust({ amount: 500, sign: 1 }), limits).overflow, undefined);
  // A decrease can never overflow.
  assert.equal(validateMilkAdjustForm(adjust({ amount: 500, sign: -1 }), limits).overflow, undefined);
});

test('buildMilkAdjustPayload: signed delta, trimmed optionals, no saleLineId/farmId', () => {
  assert.deepEqual(buildMilkAdjustPayload(adjust({ amount: 120, sign: -1, source: ' Shed 2 ', notes: ' dip loss ' })), {
    delta: -120,
    activityType: 'COLLECTION',
    source: 'Shed 2',
    notes: 'dip loss',
  });
  assert.deepEqual(buildMilkAdjustPayload(adjust({ source: '', notes: '' })), { delta: 100, activityType: 'COLLECTION' });
  const body = buildMilkAdjustPayload(adjust());
  assert.ok(!('saleLineId' in body) && !('farmId' in body));
});

test('milkVolumeAfter: null until usable, signed, float noise rounded', () => {
  assert.equal(milkVolumeAfter(500, null, 1), null);
  assert.equal(milkVolumeAfter(500, 0, 1), null);
  assert.equal(milkVolumeAfter(500, 120, -1), 380);
  assert.equal(milkVolumeAfter(0.1, 0.2, 1), 0.3);
  assert.equal(milkVolumeAfter(1250.5, 25, 1), 1275.5);
});
