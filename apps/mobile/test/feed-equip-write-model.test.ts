/**
 * Feed + Equipment write-model tests (T-20261207-galib-05, node:test). Payload exactness mirrors
 * the medicine suite: the API whitelist pipe rejects any undeclared field, and the feed service
 * rejects creates without an ingredient link — both are pinned here.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { messages } from '../src/i18n/messages.ts';
import {
  EMPTY_EQUIPMENT_FORM,
  EMPTY_FEED_FORM,
  EQUIPMENT_TYPE_VALUES,
  FEED_CLASS_VALUES,
  FEED_SUBTYPE_VALUES,
  adjustStockEndpoint,
  buildEquipmentPayload,
  buildFeedCreatePayload,
  buildFeedUpdatePayload,
  equipmentFormFromRow,
  EQUIPMENT_ADJUST_REASON_KEYS,
  EQUIPMENT_ADJUST_REASON_VALUES,
  feedFormFromRow,
  FEED_ADJUST_REASON_KEYS,
  FEED_ADJUST_REASON_VALUES,
  filterIngredients,
  ingredientLabel,
  toIngredientOptions,
  validateEquipmentForm,
  validateFeedForm,
} from '../src/inventory/feed-equip-write-model.ts';
import { FEED_SUBTYPE_KEYS, type EquipmentRow, type FeedRow } from '../src/inventory/inventory-model.ts';

const identity = (k: string) => k;

const feedFull = {
  ...EMPTY_FEED_FORM,
  name: ' Maize ',
  feedClass: 'CONCENTRATE',
  feedSubType: 'GRAIN',
  ingredientId: 'feed_maize_grain',
  unitId: 'unit_kg',
  currentStock: 400,
  costPerUnit: 32,
  purchaseDate: '2026-12-01',
  batchCode: ' LOT-7 ',
  kgPerUnit: 50,
  lowStockThreshold: 20,
  moisturePct: 12,
  supplier: ' Hat ',
  notes: ' dry ',
};

test('enums match the server', () => {
  assert.deepEqual(FEED_CLASS_VALUES, ['FORAGE', 'CONCENTRATE', 'MINERAL', 'VITAMIN', 'ADDITIVE', 'OTHER']);
  assert.equal(FEED_SUBTYPE_VALUES.length, 12);
  assert.deepEqual(EQUIPMENT_TYPE_VALUES, ['EQUIPMENT', 'MACHINERY', 'TOOL', 'SUPPLY', 'OTHER']);
});

test('manual adjust reasons: the MANUAL sets only (PURCHASE/SALE rejected over HTTP), labels resolve in both languages', () => {
  assert.deepEqual(FEED_ADJUST_REASON_VALUES, ['DISTRIBUTION', 'ADJUSTMENT', 'CORRECTION']);
  assert.deepEqual(EQUIPMENT_ADJUST_REASON_VALUES, ['ADJUSTMENT', 'DISPOSED', 'CORRECTION']);
  for (const reason of [...FEED_ADJUST_REASON_VALUES, ...EQUIPMENT_ADJUST_REASON_VALUES]) {
    assert.ok(!['PURCHASE', 'SALE'].includes(reason), reason);
  }
  for (const key of Object.values(FEED_ADJUST_REASON_KEYS)) {
    assert.ok(messages.en[key] && messages.bn[key], String(key));
  }
  for (const key of Object.values(EQUIPMENT_ADJUST_REASON_KEYS)) {
    assert.ok(messages.en[key] && messages.bn[key], String(key));
  }
});

test('adjustStockEndpoint: the per-category POST paths (verified in openapi/customer-api.json)', () => {
  assert.equal(adjustStockEndpoint('medicine', 'm1'), '/inventory/medicines/m1/adjust-stock');
  assert.equal(adjustStockEndpoint('feed', 'f1'), '/inventory/feed-items/f1/adjust-stock');
  assert.equal(adjustStockEndpoint('equipment', 'e1'), '/inventory/equipment/e1/adjust-stock');
});

test('feed subtype label keys resolve in both languages', () => {
  for (const key of Object.values(FEED_SUBTYPE_KEYS)) {
    assert.ok(messages.en[key] && messages.bn[key], String(key));
  }
});

test('buildFeedCreatePayload: exact CreateFeedItemDto fields, trimmed; never nutrition/farmId', () => {
  const body = buildFeedCreatePayload(feedFull);
  assert.deepEqual(Object.keys(body).sort(), [
    'batchCode',
    'costPerUnit',
    'currentStock',
    'feedClass',
    'feedSubType',
    'ingredientId',
    'kgPerUnit',
    'lowStockThreshold',
    'moisturePct',
    'name',
    'notes',
    'purchaseDate',
    'supplier',
    'unitId',
  ]);
  assert.equal(body.name, 'Maize');
  assert.equal(body.batchCode, 'LOT-7');
  assert.equal(body.supplier, 'Hat');
  assert.equal(body.notes, 'dry');
  assert.ok(!('nutrition' in body));
  assert.ok(!('farmId' in body));
});

test('buildFeedUpdatePayload: UpdateFeedItemDto set (no batchCode)', () => {
  const body = buildFeedUpdatePayload(feedFull);
  assert.ok(!('batchCode' in body));
  assert.ok('ingredientId' in body);
});

test('buildFeed payloads omit blank optionals', () => {
  const body = buildFeedCreatePayload({
    ...EMPTY_FEED_FORM,
    ...feedFull,
    feedSubType: '',
    batchCode: '  ',
    kgPerUnit: null,
    lowStockThreshold: null,
    moisturePct: null,
    supplier: '',
    notes: '',
  });
  assert.deepEqual(Object.keys(body).sort(), [
    'costPerUnit',
    'currentStock',
    'feedClass',
    'ingredientId',
    'name',
    'purchaseDate',
    'unitId',
  ]);
});

test('validateFeedForm: ingredient link is REQUIRED (nutrition rule), plus basics', () => {
  assert.deepEqual(validateFeedForm(feedFull, identity), {});
  const errs = validateFeedForm({ ...EMPTY_FEED_FORM }, identity);
  for (const f of ['name', 'feedClass', 'unitId', 'currentStock', 'costPerUnit', 'purchaseDate']) {
    assert.ok(errs[f as keyof typeof errs], f);
  }
  assert.equal(errs.ingredientId, 'inventory.form.ingredientRequired');
  assert.equal(validateFeedForm({ ...feedFull, currentStock: -1 }, identity).currentStock, 'inventory.form.nonNegative');
  assert.equal(validateFeedForm({ ...feedFull, moisturePct: 101 }, identity).moisturePct, 'inventory.form.percentRange');
  assert.equal(validateFeedForm({ ...feedFull, moisturePct: 100 }, identity).moisturePct, undefined);
});

test('feedFormFromRow maps the read row back into the form', () => {
  const row: FeedRow = {
    id: 'f1',
    name: 'Napier',
    feedClass: 'FORAGE',
    feedSubType: 'GREEN_FODDER',
    ingredientId: 'feed_napier',
    unitId: 'unit_kg',
    unitSymbol: 'kg',
    kgPerUnit: null,
    currentStock: 10,
    costPerUnit: 5,
    lowStockThreshold: 2,
    moisturePct: 80,
    purchaseDate: '2026-11-02T10:00:00.000Z',
    stockStatus: 'adequate',
    kgEquivalent: 10,
    supplier: null,
    notes: null,
    batches: [],
  };
  const form = feedFormFromRow(row);
  assert.equal(form.ingredientId, 'feed_napier');
  assert.equal(form.kgPerUnit ?? null, null);
  assert.equal(form.unitId, 'unit_kg');
  assert.equal(form.purchaseDate, '2026-11-02');
  assert.equal(form.moisturePct, 80);
  assert.equal(form.supplier, '');
});

const equipFull: EquipmentFormFixture = {
  ...EMPTY_EQUIPMENT_FORM,
  name: ' Chaff cutter ',
  assetId: ' AST-1 ',
  type: 'MACHINERY',
  unitId: 'unit_kg',
  currentStock: 2,
  costPerUnit: 15000,
  lowStockThreshold: 1,
  purchaseDate: '2026-01-10',
  notes: ' shed ',
};

type EquipmentFormFixture = typeof EMPTY_EQUIPMENT_FORM;

test('buildEquipmentPayload: exact DTO fields; no supplier field on equipment', () => {
  const body = buildEquipmentPayload(equipFull);
  assert.deepEqual(Object.keys(body).sort(), [
    'assetId',
    'costPerUnit',
    'currentStock',
    'lowStockThreshold',
    'name',
    'notes',
    'purchaseDate',
    'type',
    'unitId',
  ]);
  assert.equal(body.name, 'Chaff cutter');
  assert.ok(!('supplier' in body));
  assert.ok(!('farmId' in body));
});

test('equipment optionals omitted; required validated', () => {
  const body = buildEquipmentPayload({ ...EMPTY_EQUIPMENT_FORM, ...equipFull, assetId: '', type: '', unitId: '', lowStockThreshold: null, notes: '' });
  assert.deepEqual(Object.keys(body).sort(), ['costPerUnit', 'currentStock', 'name', 'purchaseDate']);
  const errs = validateEquipmentForm({ ...EMPTY_EQUIPMENT_FORM }, identity);
  for (const f of ['name', 'currentStock', 'costPerUnit', 'purchaseDate']) {
    assert.ok(errs[f as keyof typeof errs], f);
  }
  assert.deepEqual(validateEquipmentForm(equipFull, identity), {});
});

test('equipmentFormFromRow', () => {
  const row: EquipmentRow = {
    id: 'e1',
    name: 'Tubewell',
    assetId: 'A-1',
    type: 'PUMP',
    unitId: 'unit_kg',
    unitSymbol: 'kg',
    currentStock: 1,
    costPerUnit: 100,
    lowStockThreshold: null,
    purchaseDate: '2026-02-01T00:00:00.000Z',
    stockStatus: 'adequate',
    notes: null,
  };
  const form = equipmentFormFromRow(row);
  assert.equal(form.assetId, 'A-1');
  assert.equal(form.type, 'PUMP');
  assert.equal(form.purchaseDate, '2026-02-01');
});

test('ingredient catalogue parse + locale label + filter', () => {
  const opts = toIngredientOptions([
    { id: 'i1', name_en: 'Maize grain (crushed)', name_bn: 'ভুট্টার দানা', feed_class: 'CONCENTRATE' },
    { id: 'i2', name_en: 'Napier grass', name_bn: null, feed_class: 'FORAGE' },
    { id: '', name_en: 'broken' },
    null,
    'junk',
  ]);
  assert.deepEqual(opts.map((o) => o.id), ['i1', 'i2']);
  assert.equal(ingredientLabel(opts[0]!, 'bn'), 'ভুট্টার দানা');
  assert.equal(ingredientLabel(opts[1]!, 'bn'), 'Napier grass', 'bn falls back to en');
  assert.equal(ingredientLabel(opts[0]!, 'en'), 'Maize grain (crushed)');
  assert.deepEqual(filterIngredients(opts, 'napier').map((o) => o.id), ['i2']);
  assert.deepEqual(filterIngredients(opts, 'দানা').map((o) => o.id), ['i1']);
  assert.equal(filterIngredients(opts, '  ').length, 2);
  assert.deepEqual(toIngredientOptions(undefined), []);
});
