/**
 * Pure inventory query tests (T-20261208-galib-04, node:test): the stock-status filter added to
 * the medicine/feed/equipment sheets must count correctly, hit the whitelisted `stock` param,
 * and never leak into routes that do not declare it (milk 400s on anything but `tankType`).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { messages } from '../src/i18n/messages.ts';
import { STOCK_STATUS_FILTER_OPTIONS } from '../src/inventory/inventory-model.ts';
import { EMPTY_FILTERS, activeFilterCount, buildQuery, type InventoryFilters } from '../src/inventory/inventory-query.ts';

function withFilters(overrides: Partial<InventoryFilters>): InventoryFilters {
  return { ...EMPTY_FILTERS, ...overrides };
}

test('EMPTY_FILTERS: every field is the empty (clear) sentinel, including the new stock fields', () => {
  assert.deepEqual(EMPTY_FILTERS, {
    medicineStatus: '',
    medicineCategory: '',
    medicineStock: '',
    feedClass: '',
    feedStock: '',
    equipmentType: '',
    equipmentStock: '',
    milkTankType: '',
  });
});

test('activeFilterCount: medicine counts status + category + stock', () => {
  assert.equal(activeFilterCount('medicine', EMPTY_FILTERS), 0);
  assert.equal(activeFilterCount('medicine', withFilters({ medicineStock: 'out' })), 1);
  assert.equal(activeFilterCount('medicine', withFilters({ medicineStatus: 'expired', medicineStock: 'low' })), 2);
  assert.equal(
    activeFilterCount('medicine', withFilters({ medicineStatus: 'active', medicineCategory: 'VACCINE', medicineStock: 'adequate' })),
    3,
  );
  // Other categories' stock fields never count on the medicine badge.
  assert.equal(activeFilterCount('medicine', withFilters({ feedStock: 'low', equipmentStock: 'out' })), 0);
});

test('activeFilterCount: feed and equipment count class/type + stock; milk and semen do not count stock', () => {
  assert.equal(activeFilterCount('feed', withFilters({ feedClass: 'FORAGE' })), 1);
  assert.equal(activeFilterCount('feed', withFilters({ feedClass: 'FORAGE', feedStock: 'low' })), 2);
  assert.equal(activeFilterCount('feed', withFilters({ feedStock: 'out' })), 1);
  assert.equal(activeFilterCount('equipment', withFilters({ equipmentType: 'TOOL', equipmentStock: 'adequate' })), 2);
  assert.equal(activeFilterCount('equipment', withFilters({ medicineStock: 'low' })), 0);
  // Milk has no stock concept (tank levels, not stock rows); semen has no server filter at all.
  assert.equal(activeFilterCount('milk', withFilters({ milkTankType: 'SELLABLE', medicineStock: 'low' })), 1);
  assert.equal(activeFilterCount('milk', withFilters({ feedStock: 'out' })), 0);
  assert.equal(activeFilterCount('semen', withFilters({ medicineStock: 'low', equipmentStock: 'out' })), 0);
});

test('buildQuery: stock lands on the whitelisted `stock` param for the three stock categories', () => {
  assert.equal(buildQuery('medicine', '', withFilters({ medicineStock: 'out' }), null).stock, 'out');
  assert.equal(buildQuery('feed', '', withFilters({ feedStock: 'low' }), null).stock, 'low');
  assert.equal(buildQuery('equipment', '', withFilters({ equipmentStock: 'adequate' }), null).stock, 'adequate');
  // Combines with the other params and cursor paging stays intact.
  const q = buildQuery('medicine', 'oxy', withFilters({ medicineStatus: 'active', medicineCategory: 'VACCINE', medicineStock: 'low' }), 'CUR-1');
  assert.deepEqual(q, { limit: '50', search: 'oxy', cursor: 'CUR-1', status: 'active', category: 'VACCINE', stock: 'low' });
});

test('buildQuery: no stock selection omits the param entirely (= all)', () => {
  for (const category of ['medicine', 'feed', 'equipment'] as const) {
    assert.equal(buildQuery(category, '', EMPTY_FILTERS, null).stock, undefined, category);
  }
});

test('buildQuery: milk sends ONLY tankType (whitelist DTO 400s on anything else), semen never stock', () => {
  assert.deepEqual(buildQuery('milk', 'ignored', withFilters({ milkTankType: 'WITHHOLDING', medicineStock: 'out' }), 'CUR-9'), {
    tankType: 'WITHHOLDING',
  });
  assert.deepEqual(buildQuery('milk', '', EMPTY_FILTERS, null), {});
  assert.equal(buildQuery('semen', '', withFilters({ medicineStock: 'out', feedStock: 'low', equipmentStock: 'adequate' }), null).stock, undefined);
});

test('STOCK_STATUS_FILTER_OPTIONS: three chips in owner order, values = API enum, labels = card badge keys', () => {
  assert.deepEqual(
    STOCK_STATUS_FILTER_OPTIONS.map((o) => o.value),
    ['adequate', 'low', 'out'],
  );
  assert.deepEqual(
    STOCK_STATUS_FILTER_OPTIONS.map((o) => o.labelKey),
    ['inventory.stock.adequate', 'inventory.stock.low', 'inventory.stock.out'],
  );
  for (const o of STOCK_STATUS_FILTER_OPTIONS) {
    assert.ok(messages.en[o.labelKey], `en ${o.labelKey}`);
    assert.ok(messages.bn[o.labelKey], `bn ${o.labelKey}`);
  }
});

test('new filter-sheet and card keys exist in both languages with matching placeholders', () => {
  for (const key of ['inventory.filters.stock', 'inventory.card.expiry'] as const) {
    assert.ok(messages.en[key], `en ${key}`);
    assert.ok(messages.bn[key], `bn ${key}`);
    assert.equal(/\{date\}/.test(messages.en[key]), /\{date\}/.test(messages.bn[key]), key);
  }
});
