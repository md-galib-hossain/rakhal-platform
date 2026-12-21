/**
 * Pure inventory model tests (T-20261206-galib-05, node:test).
 * Fixtures mirror the REAL payloads verified against the running API (Demo Farm, 2026-12-06).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { messages } from '../src/i18n/messages.ts';
import type { MessageKey } from '../src/i18n/messages.ts';
import {
  DEFAULT_CATEGORY,
  EQUIPMENT_TYPE_KEYS,
  FEED_CLASS_KEYS,
  INVENTORY_CATEGORIES,
  INVENTORY_ICON_TINTS,
  INVENTORY_PAGE_LIMIT,
  MEDICINE_CATEGORY_KEYS,
  MEDICINE_STATUS_OPTIONS,
  MILK_TANK_TYPE_OPTIONS,
  clampPercent,
  expiryBadge,
  iconTint,
  parseInventoryList,
  parseInventoryPage,
  semenTankNeedsRefill,
  stockBadge,
  stockNumberColor,
  tintIndexOf,
  toEquipmentRow,
  toFeedRow,
  toMedicineRow,
  toMilkTankRow,
  toSemenBatchRow,
  toSemenTankRow,
  volumePercent,
} from '../src/inventory/inventory-model.ts';


test('categories: five, in web order, medicine first', () => {
  assert.deepEqual(INVENTORY_CATEGORIES.map((c) => c.key), ['medicine', 'semen', 'milk', 'feed', 'equipment']);
  assert.equal(DEFAULT_CATEGORY, 'medicine');
  assert.equal(INVENTORY_PAGE_LIMIT, 50);
});

test('every category label exists in both languages', () => {
  for (const c of INVENTORY_CATEGORIES) {
    assert.ok(messages.en[c.labelKey], `en ${c.labelKey}`);
    assert.ok(messages.bn[c.labelKey], `bn ${c.labelKey}`);
  }
});

test('iconTint: deterministic, in-set, matches tintIndexOf', () => {
  const ids = ['m1', 'abcdef', 'x', '', 'unit_ml', 'cmxaounyp000crkfcnden20do'];
  for (const id of ids) {
    const tint = iconTint(id);
    assert.ok(INVENTORY_ICON_TINTS.includes(tint));
    assert.equal(INVENTORY_ICON_TINTS[tintIndexOf(id)], tint);
    assert.equal(iconTint(id), tint, `${id} stable`);
  }
  // Same rotation rule as the web avatar-tint hash: two known ids must land on the same index web uses.
  const webIndex = (id: string) => {
    let hash = 0;
    for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) | 0;
    return Math.abs(hash) % INVENTORY_ICON_TINTS.length;
  };
  assert.equal(tintIndexOf('cmxaounyp000crkfcnden20do'), webIndex('cmxaounyp000crkfcnden20do'));
});

test('stock/expiry mapping: tone + word + number colour token agree', () => {
  assert.deepEqual(stockBadge('adequate'), { tone: 'success', labelKey: 'inventory.stock.adequate' });
  assert.deepEqual(stockBadge('low'), { tone: 'warning', labelKey: 'inventory.stock.low' });
  assert.deepEqual(stockBadge('out'), { tone: 'destructive', labelKey: 'inventory.stock.out' });
  assert.equal(stockBadge(null), null);
  assert.equal(stockNumberColor('low'), 'warningText');
  assert.equal(stockNumberColor('out'), 'destructiveText');
  assert.equal(stockNumberColor(null), 'foreground');
  assert.equal(expiryBadge('ok'), null);
  assert.equal(expiryBadge('expired')?.tone, 'destructive');
  assert.equal(expiryBadge('expiring_soon')?.tone, 'warning');
  for (const b of [stockBadge('low'), expiryBadge('expired')]) {
    assert.ok(b && messages.en[b.labelKey] && messages.bn[b.labelKey]);
  }
});

test('enum → label key records resolve in both languages', () => {
  for (const record of [MEDICINE_CATEGORY_KEYS, FEED_CLASS_KEYS, EQUIPMENT_TYPE_KEYS]) {
    for (const key of Object.values(record)) {
      assert.ok(messages.en[key], `en ${key}`);
      assert.ok(messages.bn[key], `bn ${key}`);
    }
  }
});

test('plural reword guard (T-06): no "{count} <noun>" English plurals on inventory keys', () => {
  // Repo rule: avoid plurals that break in English ("1 lots", "1 days"). The count-safe shapes are
  // "Lots: {count}", "Days: {count}", or a count in parentheses.
  const broken = /^[^{]*\{count\}\s+\w+s\b/;
  for (const key of Object.keys(messages.en) as MessageKey[]) {
    if (!key.startsWith('inventory.')) continue;
    assert.ok(!broken.test(messages.en[key]), `${key}: "${messages.en[key]}" pluralizes a count noun`);
  }
  assert.equal(messages.en['inventory.feed.lots'], 'Lots: {count}');
  assert.equal(messages.en['inventory.field.days'], 'Days: {count}');
  assert.equal(messages.bn['inventory.feed.lots'], 'লট: {count}');
});

test('filter options: first entry is "All" with an empty value', () => {
  assert.equal(MEDICINE_STATUS_OPTIONS[0]?.value, '');
  assert.equal(MEDICINE_STATUS_OPTIONS[0]?.labelKey, 'inventory.option.all');
  assert.equal(MILK_TANK_TYPE_OPTIONS[0]?.value, '');
  assert.deepEqual(MILK_TANK_TYPE_OPTIONS.map((o) => o.value), ['', 'SELLABLE', 'WITHHOLDING']);
});

/* ------------------------------------------------------------------ page parsing */

test('parseInventoryPage: flat array + sibling meta (real envelope shape)', () => {
  const data = [{ id: 'a', name: 'A', currentStock: 1 }, { id: 'b', name: 'B', currentStock: 2 }];
  const meta = { count: 2, limit: 2, hasNextPage: true, hasPreviousPage: false, startCursor: 's', endCursor: 'e' };
  const page = parseInventoryPage(data, meta, (r) => (typeof r.id === 'string' ? r.id : null));
  assert.deepEqual(page.items, ['a', 'b']);
  assert.equal(page.nextCursor, 'e');
  assert.equal(page.hasMore, true);
});

test('parseInventoryPage: legacy nested page object still parses', () => {
  const raw = { data: [{ id: 'x' }], meta: { nextCursor: 'c1', hasMore: true } };
  const page = parseInventoryPage(raw, undefined, (r) => (typeof r.id === 'string' ? r.id : null));
  assert.deepEqual(page.items, ['x']);
  assert.equal(page.nextCursor, 'c1');
  assert.equal(page.hasMore, true);
});

test('parseInventoryPage: junk input degrades to an empty page', () => {
  const page = parseInventoryPage('nope', undefined, () => 'never');
  assert.deepEqual(page.items, []);
  assert.equal(page.nextCursor, null);
  assert.equal(page.hasMore, false);
});

test('parseInventoryList: unpaginated tank routes', () => {
  const rows = parseInventoryList([{ id: 't1', name: 'Tank', strawCapacity: 10, strawInStock: 4 }], toSemenTankRow);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.name, 'Tank');
  assert.equal(parseInventoryList(null, toSemenTankRow).length, 0);
});

/* ------------------------------------------------------------------ row mappers (live-verified shapes) */

const medicineFixture = {
  id: 'cmxaounyp000crkfcnden20do',
  farmId: 'cmuf4t0vk004ahofci4h37826',
  name: 'E2E-481H-vaccine-1796491830026',
  type: 'LIQUID',
  category: 'VACCINE',
  manufacturer: null,
  batchId: 'B-1796491830026',
  unitId: 'unit_ml',
  currentStock: 18,
  costPerUnit: 10,
  lowStockThreshold: 0,
  purchaseDate: '2026-12-05T17:30:30.484Z',
  expiryDate: '2027-12-05T17:30:30.484Z',
  milkWithdrawalDays: 0,
  meatWithdrawalDays: 0,
  notes: null,
  deletedAt: null,
  unit: { id: 'unit_ml', name: 'Millilitre', symbol: 'mL' },
  stockStatus: 'adequate',
  expiryStatus: 'ok',
};

test('toMedicineRow: maps the real payload; bad rows drop out', () => {
  const row = toMedicineRow(medicineFixture);
  assert.ok(row);
  assert.equal(row.name, 'E2E-481H-vaccine-1796491830026');
  assert.equal(row.unitSymbol, 'mL');
  assert.equal(row.currentStock, 18);
  assert.equal(row.stockStatus, 'adequate');
  assert.equal(row.expiryStatus, 'ok');
  assert.equal(row.batchId, 'B-1796491830026');
  assert.equal(toMedicineRow({ ...medicineFixture, id: undefined }), null);
  assert.equal(toMedicineRow({ ...medicineFixture, name: 42 }), null);
  assert.equal(toMedicineRow({ ...medicineFixture, currentStock: 'x' }), null);
});

test('toFeedRow: keeps lots, tolerates missing unit', () => {
  const row = toFeedRow({
    id: 'f1',
    name: 'Maize',
    feedClass: 'CONCENTRATE',
    feedSubType: null,
    currentStock: 3,
    costPerUnit: 10,
    purchaseDate: '2026-12-05T17:27:39.597Z',
    stockStatus: 'low',
    kgEquivalent: null,
    unit: {},
    batches: [{ id: 'b1', currentStock: 1, costPerUnit: 10, purchaseDate: '2026-11-01T00:00:00Z' }, 'junk'],
  });
  assert.ok(row);
  assert.equal(row.unitSymbol, '');
  assert.equal(row.stockStatus, 'low');
  assert.equal(row.batches.length, 1);
  assert.equal(row.batches[0]?.id, 'b1');
});

test('toSemenTankRow: derived availableCapacity fallback', () => {
  const row = toSemenTankRow({ id: 't1', name: 'N', strawCapacity: 200, strawInStock: 10 });
  assert.ok(row);
  assert.equal(row.availableCapacity, 190);
  const withServer = toSemenTankRow({ id: 't1', name: 'N', strawCapacity: 200, strawInStock: 10, availableCapacity: 123 });
  assert.equal(withServer?.availableCapacity, 123);
});

test('toSemenBatchRow: server lowStraw wins; fallback is quantity <= threshold', () => {
  const noFlag = toSemenBatchRow({ id: 'b', name: 'B', strawQuantity: 5, lowStrawThreshold: 5, tankId: null });
  assert.equal(noFlag?.lowStraw, true);
  const flagged = toSemenBatchRow({ id: 'b', name: 'B', strawQuantity: 50, lowStrawThreshold: 5, lowStraw: true });
  assert.equal(flagged?.lowStraw, true);
  assert.equal(toSemenBatchRow({ id: 'b', name: 'B' })?.strawQuantity ?? null, null);
  assert.equal(toSemenBatchRow({ id: 'b', name: 'B', strawQuantity: 'x' }), null);
});

test('toMilkTankRow: fill from server, fallback computed, types clamped', () => {
  const row = toMilkTankRow({
    id: 'm1',
    name: 'Tank A',
    tankType: 'SELLABLE',
    totalCapacityL: 5000,
    currentVolumeL: 4000,
    fillPct: 80,
    isPrimary: true,
    isActive: true,
  });
  assert.ok(row);
  assert.equal(row.fillPct, 80);
  assert.equal(row.isPrimary, true);
  const noFill = toMilkTankRow({ id: 'm2', name: 'B', totalCapacityL: 100, currentVolumeL: 25 });
  assert.equal(noFill?.fillPct, 25);
  assert.equal(noFill?.tankType, 'SELLABLE');
  const weird = toMilkTankRow({ id: 'm3', name: 'C', tankType: 'MYSTERY', totalCapacityL: 0, currentVolumeL: 0 });
  assert.equal(weird?.tankType, 'SELLABLE');
  assert.equal(weird?.fillPct, 0);
  assert.ok(toMilkTankRow({ id: 'm4', name: 'D', tankType: 'WITHHOLDING', totalCapacityL: 10, currentVolumeL: 100 })!.fillPct <= 100);
});

test('toEquipmentRow: null unit stays null (pieces fallback is the screen\'s)', () => {
  const row = toEquipmentRow({ id: 'e1', name: 'Chaff cutter', type: 'MACHINERY', currentStock: 0, stockStatus: 'out' });
  assert.ok(row);
  assert.equal(row.unitSymbol, null);
  assert.equal(row.stockStatus, 'out');
});

/* ------------------------------------------------------------------ heuristics */

test('semenTankNeedsRefill: web rule at exactly 20% is still stable', () => {
  const at = toSemenTankRow({ id: 't', name: 'T', strawCapacity: 100, strawInStock: 20 });
  const below = toSemenTankRow({ id: 't', name: 'T', strawCapacity: 100, strawInStock: 19 });
  const zeroCap = toSemenTankRow({ id: 't', name: 'T', strawCapacity: 0, strawInStock: 0 });
  assert.equal(semenTankNeedsRefill(at!), false);
  assert.equal(semenTankNeedsRefill(below!), true);
  assert.equal(semenTankNeedsRefill(zeroCap!), true);
});

test('clampPercent and volumePercent guard the bar width', () => {
  assert.equal(clampPercent(-5), 0);
  assert.equal(clampPercent(120), 100);
  assert.equal(clampPercent(42.5), 42.5);
  assert.equal(volumePercent(5, 20), 25);
  assert.equal(volumePercent(5, 0), 0);
});
