/**
 * Feed item picker model (ADR-026, T-20261219-galib-03): zero-stock items stay selectable and visible, items are
 * grouped by feed class, a concentrate mix is tagged, search never drops an item for being out of stock.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupSources, sourceStockKg, toSourceOption, type SourceOption } from '../src/feed/feed-model.ts';
import { toFeedRow } from '../src/inventory/inventory-model.ts';

const label = (cls: string) => cls.toLowerCase();

const raw = (over: Record<string, unknown>) => ({
  id: 'x',
  name: 'Item',
  feedClass: 'FORAGE',
  currentStock: 0,
  inStock: false,
  kgEquivalent: 0,
  unit: { symbol: 'kg' },
  nutrition: { dmPct: 90, cpPct: 10, meMjPerKgDm: 11 },
  ...over,
});

test('toSourceOption keeps a zero-stock item (inStock false) and tags a concentrate mix', () => {
  const zero = toSourceOption(toFeedRow(raw({ id: 'a', name: 'Napier' }))!);
  assert.equal(zero.inStock, false);
  assert.equal(zero.concentrateMix, false);
  assert.equal(zero.stockKg, 0);
  const mix = toSourceOption(toFeedRow(raw({ id: 'b', name: 'Mix', feedClass: 'CONCENTRATE', sourceConcentrationId: 'c1' }))!);
  assert.equal(mix.concentrateMix, true);
});

test('toFeedRow reads the new contract fields; nutrition is parsed with null = not measured', () => {
  const row = toFeedRow(
    raw({
      nutritionProfileId: 'np',
      defaultCostPerUnit: 20,
      effectiveCostPerUnit: 22,
      effectivePricePerKg: 0.44,
      inStock: true,
      currentStock: 5,
      nutrition: { dmPct: 90, cpPct: 10, meMjPerKgDm: 11, fatPct: null },
    }),
  )!;
  assert.equal(row.nutritionProfileId, 'np');
  assert.equal(row.defaultCostPerUnit, 20);
  assert.equal(row.effectivePricePerKg, 0.44);
  assert.equal(row.nutrition?.fatPct, null);
  assert.equal(row.nutrition?.dmPct, 90);
  assert.equal(row.inStock, true);
});

test('sourceStockKg: kg equivalent, else stock when the unit is kg, else unknown', () => {
  assert.equal(sourceStockKg({ kgEquivalent: 3, unitSymbol: 'bag', currentStock: 1 }), 3);
  assert.equal(sourceStockKg({ kgEquivalent: null, unitSymbol: 'kg', currentStock: 4 }), 4);
  assert.equal(sourceStockKg({ kgEquivalent: null, unitSymbol: 'bag', currentStock: 4 }), null);
});

const opt = (id: string, name: string, feedClass: string, inStock: boolean): SourceOption => ({
  id,
  name,
  feedClass,
  inStock,
  concentrateMix: false,
  stockKg: inStock ? 10 : 0,
});
const sources = [
  opt('1', 'Maize', 'CONCENTRATE', true),
  opt('2', 'Napier', 'FORAGE', false),
  opt('3', 'Soy cake', 'CONCENTRATE', false),
];

test('groupSources: grouped by class in first-seen order, zero-stock items included', () => {
  const groups = groupSources(sources, 'all', '', label);
  assert.deepEqual(groups.map((g) => g.cls), ['CONCENTRATE', 'FORAGE']);
  assert.deepEqual(groups[0]!.items.map((i) => i.id), ['1', '3']);
  assert.deepEqual(groups[1]!.items.map((i) => i.id), ['2'], 'the out-of-stock Napier is still listed');
});

test('groupSources: class filter, search by name or class label, plans filter yields none', () => {
  assert.deepEqual(groupSources(sources, 'class:FORAGE', '', label).map((g) => g.cls), ['FORAGE']);
  assert.deepEqual(groupSources(sources, 'all', 'soy', label).flatMap((g) => g.items.map((i) => i.id)), ['3']);
  assert.deepEqual(groupSources(sources, 'all', 'forage', label).flatMap((g) => g.items.map((i) => i.id)), ['2']);
  assert.deepEqual(groupSources(sources, 'plans', '', label), []);
  assert.deepEqual(groupSources([], 'all', '', label), []);
});
