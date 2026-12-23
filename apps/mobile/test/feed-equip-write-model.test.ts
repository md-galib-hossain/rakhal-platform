/**
 * Feed + Equipment write-model tests (T-20261207-galib-05, node:test). Payload exactness mirrors
 * the medicine suite: the API whitelist pipe rejects any undeclared field, and a new feed item needs the complete
 * nutrition profile (ADR-026); the zero-stock default and the optional opening stock are pinned here.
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
  EMPTY_NUTRITION,
  OPTIONAL_NUTRIENTS,
  REQUIRED_NUTRIENTS,
  buildNutritionBody,
  buildNutritionPatch,
  validateNutrition,
  validateEquipmentForm,
  validateFeedForm,
} from '../src/inventory/feed-equip-write-model.ts';
import { FEED_SUBTYPE_KEYS, type EquipmentRow, type FeedRow } from '../src/inventory/inventory-model.ts';

const identity = (k: string) => k;

const NUTRITION = { ...EMPTY_NUTRITION, dmPct: 88, cpPct: 9, meMjPerKgDm: 12.5, fatPct: 3.5 };

function feedRow(over: Partial<FeedRow> = {}): FeedRow {
  return {
    id: 'f1',
    name: 'Napier',
    feedClass: 'FORAGE',
    feedSubType: 'GREEN_FODDER',
    nutritionProfileId: 'np1',
    nutrition: NUTRITION,
    defaultCostPerUnit: null,
    effectiveCostPerUnit: null,
    effectivePricePerKg: null,
    sourceConcentrationId: null,
    inStock: true,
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
    ...over,
  };
}


/** A complete form: details + nutrition + reference price; opening stock OFF (the default). */
const feedFull = {
  ...EMPTY_FEED_FORM,
  name: ' Maize ',
  feedClass: 'CONCENTRATE',
  feedSubType: 'GRAIN',
  unitId: 'unit_kg',
  kgPerUnit: 50,
  lowStockThreshold: 20,
  moisturePct: 12,
  supplier: ' Hat ',
  notes: ' dry ',
  nutrition: NUTRITION,
  defaultCostPerUnit: 32,
};

const withOpening = {
  ...feedFull,
  openingStock: true,
  openingQuantity: 400,
  openingCostPerUnit: 30,
  purchaseDate: '2026-12-01',
  batchCode: ' LOT-7 ',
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

test('buildFeedCreatePayload: default creates a ZERO-stock item (no lot fields), nutrition sent, never farmId/ingredient', () => {
  const body = buildFeedCreatePayload(feedFull);
  assert.deepEqual(Object.keys(body).sort(), [
    'defaultCostPerUnit',
    'feedClass',
    'feedSubType',
    'kgPerUnit',
    'lowStockThreshold',
    'moisturePct',
    'name',
    'notes',
    'nutrition',
    'supplier',
    'unitId',
  ]);
  assert.equal(body.name, 'Maize');
  assert.equal(body.supplier, 'Hat');
  assert.equal(body.notes, 'dry');
  for (const lot of ['initialStock', 'costPerUnit', 'purchaseDate', 'batchCode', 'currentStock']) assert.ok(!(lot in body), lot);
  assert.ok(!('farmId' in body));
  assert.ok(!('ingredientId' in body));
});

test('buildFeedCreatePayload: opening stock ON sends the lot fields; quantity 0 sends none', () => {
  const body = buildFeedCreatePayload(withOpening);
  assert.equal(body.initialStock, 400);
  assert.equal(body.costPerUnit, 30);
  assert.equal(body.purchaseDate, '2026-12-01');
  assert.equal(body.batchCode, 'LOT-7');
  const none = buildFeedCreatePayload({ ...withOpening, openingQuantity: 0 });
  assert.ok(!('initialStock' in none) && !('costPerUnit' in none) && !('batchCode' in none));
  const off = buildFeedCreatePayload({ ...withOpening, openingStock: false });
  assert.ok(!('initialStock' in off));
});

test('nutrition body: required three always, optional only when measured (null is never sent as 0)', () => {
  assert.deepEqual(buildNutritionBody(NUTRITION), { dmPct: 88, cpPct: 9, meMjPerKgDm: 12.5, fatPct: 3.5 });
  assert.deepEqual(buildNutritionPatch(NUTRITION), { nutrition: { dmPct: 88, cpPct: 9, meMjPerKgDm: 12.5, fatPct: 3.5 } });
  assert.deepEqual([...REQUIRED_NUTRIENTS], ['dmPct', 'cpPct', 'meMjPerKgDm']);
  assert.equal(OPTIONAL_NUTRIENTS.length, 10);
  assert.ok(!('ndfPct' in buildNutritionBody(NUTRITION)));
});

test('buildFeedUpdatePayload: details + reference price only (no nutrition, no lot, no stock)', () => {
  const body = buildFeedUpdatePayload(withOpening);
  for (const k of ['nutrition', 'initialStock', 'costPerUnit', 'batchCode', 'purchaseDate', 'currentStock']) assert.ok(!(k in body), k);
  assert.equal(body.defaultCostPerUnit, 32);
  assert.equal(body.name, 'Maize');
});

test('buildFeed payloads omit blank optionals', () => {
  const body = buildFeedCreatePayload({
    ...feedFull,
    feedSubType: '',
    kgPerUnit: null,
    lowStockThreshold: null,
    moisturePct: null,
    defaultCostPerUnit: null,
    supplier: '',
    notes: '',
  });
  assert.deepEqual(Object.keys(body).sort(), ['feedClass', 'name', 'nutrition', 'unitId']);
});

test('validateFeedForm: nutrition (DM, CP, ME) is REQUIRED, opening stock is not', () => {
  assert.deepEqual(validateFeedForm(feedFull, identity), {}, 'zero-stock default needs no stock fields');
  const errs = validateFeedForm({ ...EMPTY_FEED_FORM }, identity);
  for (const f of ['name', 'feedClass', 'unitId', 'dmPct', 'cpPct', 'meMjPerKgDm']) assert.ok(errs[f as keyof typeof errs], f);
  assert.ok(!('openingQuantity' in errs) && !('purchaseDate' in errs), 'no stock errors while the switch is off');
  assert.ok(!('fatPct' in errs), 'optional nutrients may stay empty');
  assert.equal(validateFeedForm({ ...feedFull, moisturePct: 101 }, identity).moisturePct, 'inventory.form.percentRange');
  assert.equal(validateFeedForm({ ...feedFull, moisturePct: 100 }, identity).moisturePct, undefined);
  assert.equal(validateFeedForm({ ...feedFull, defaultCostPerUnit: -1 }, identity).defaultCostPerUnit, 'inventory.form.nonNegative');
});

test('validateFeedForm: opening stock ON requires quantity above 0, cost and date', () => {
  assert.deepEqual(validateFeedForm(withOpening, identity), {});
  const errs = validateFeedForm({ ...feedFull, openingStock: true }, identity);
  assert.equal(errs.openingQuantity, 'inventory.form.required');
  assert.equal(errs.openingCostPerUnit, 'inventory.form.required');
  assert.equal(errs.purchaseDate, 'inventory.form.required');
  assert.equal(validateFeedForm({ ...withOpening, openingQuantity: 0 }, identity).openingQuantity, 'inventory.form.positive');
});

test('validateNutrition: ranges 0..100 on required and optional nutrients; 0 is a legal measured value', () => {
  assert.deepEqual(validateNutrition({ ...NUTRITION, fatPct: 0 }, identity), {});
  assert.equal(validateNutrition({ ...NUTRITION, ndfPct: 120 }, identity).ndfPct, 'inventory.form.percentRange');
  assert.equal(validateNutrition({ ...NUTRITION, dmPct: null }, identity).dmPct, 'inventory.form.required');
});

test('feedFormFromRow maps the read row (nutrition + reference price) back into the form; opening stock stays off', () => {
  const row = feedRow({ nutrition: NUTRITION, defaultCostPerUnit: 7 });
  const form = feedFormFromRow(row);
  assert.deepEqual(form.nutrition, NUTRITION);
  assert.equal(form.defaultCostPerUnit, 7);
  assert.equal(form.openingStock, false);
  assert.equal(form.kgPerUnit ?? null, null);
  assert.equal(form.unitId, 'unit_kg');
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

