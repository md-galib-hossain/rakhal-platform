/**
 * Pure tests for the semen physical-storage map (T-20261208-galib-05): free-text slot parsing,
 * grid sizing (declared vs inferred), placement, the never-drop guarantee, caps and the
 * occupancy helpers behind the dewar visual.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SEMEN_MAP_MAX_CANISTERS,
  buildStorageMap,
  canisterSlotOptions,
  gobletSlotOptions,
  ln2Pct,
  parseSlotNumber,
  slotInDeclaredRange,
  storageAffordance,
  strawOccupancyPct,
} from '../src/inventory/semen-storage.ts';
import type { SemenBatchRow } from '../src/inventory/inventory-model.ts';

const TANK = { id: 't1', numCanisters: 4, numGoblets: 6 };

function batch(overrides: Partial<SemenBatchRow> = {}): SemenBatchRow {
  return {
    id: 'b1',
    name: 'Red Bull 07',
    batchCode: null,
    breed: null,
    strawColor: null,
    semenType: null,
    targetSex: null,
    strawQuantity: 10,
    lowStrawThreshold: 0,
    lowStraw: false,
    tankId: TANK.id,
    canister: null,
    goblet: null,
    costPerUnit: null,
    initialVitalityPct: null,
    notes: null,
    ...overrides,
  };
}

// --- parseSlotNumber -----------------------------------------------------------------------

test('parseSlotNumber reads the first digit run out of free-text labels', () => {
  assert.equal(parseSlotNumber('3'), 3);
  assert.equal(parseSlotNumber(' 3 '), 3);
  assert.equal(parseSlotNumber('C2'), 2);
  assert.equal(parseSlotNumber('canister-4'), 4);
  assert.equal(parseSlotNumber('G5'), 5);
  assert.equal(parseSlotNumber('Goblet 6'), 6);
  assert.equal(parseSlotNumber('2nd'), 2);
});

test('parseSlotNumber reads Bangla digits', () => {
  assert.equal(parseSlotNumber('৩'), 3);
  assert.equal(parseSlotNumber('গবেলেট ১২'), 12);
});

test('parseSlotNumber returns null for anything without a positive slot number', () => {
  assert.equal(parseSlotNumber(null), null);
  assert.equal(parseSlotNumber(undefined), null);
  assert.equal(parseSlotNumber(''), null);
  assert.equal(parseSlotNumber('   '), null);
  assert.equal(parseSlotNumber('A'), null);
  assert.equal(parseSlotNumber('unknown'), null);
  // 0 is not a slot number (slots are 1-based); "-1" carries no positive run either.
  assert.equal(parseSlotNumber('0'), null);
  assert.equal(parseSlotNumber('-1'), null);
});

// --- sizing -------------------------------------------------------------------------------

test('grid size comes from the tank when the tank declares it', () => {
  const map = buildStorageMap(TANK, [batch({ canister: '2', goblet: '3' })]);
  assert.equal(map.canisterCount, 4);
  assert.equal(map.gobletCount, 6);
  assert.equal(map.canisterCountDeclared, true);
  assert.equal(map.gobletCountDeclared, true);
  assert.equal(map.canisters.length, 4);
  assert.equal(map.canisters[0]!.goblets.length, 6);
});

test('a tank with no counts infers the grid from the labels and says so', () => {
  const map = buildStorageMap({ id: 't1', numCanisters: null, numGoblets: null }, [
    batch({ id: 'b1', canister: 'C2', goblet: 'G5' }),
    batch({ id: 'b2', canister: 'C3', goblet: 'G1' }),
  ]);
  assert.equal(map.canisterCount, 3);
  assert.equal(map.gobletCount, 5);
  assert.equal(map.canisterCountDeclared, false);
  assert.equal(map.gobletCountDeclared, false);
});

test('empty tank with no counts has an empty grid, not a fake one', () => {
  const map = buildStorageMap({ id: 't1', numCanisters: null, numGoblets: null }, []);
  assert.equal(map.canisterCount, 0);
  assert.equal(map.gobletCount, 0);
  assert.deepEqual(map.canisters, []);
  assert.deepEqual(storageAffordance(map), { key: 'inventory.semen.map.noSlots', params: {} });
});

test('a huge typo in the tank record is capped, and the overflow batches stay visible as unmapped', () => {
  const huge = { id: 't1', numCanisters: 5000, numGoblets: 2 };
  const map = buildStorageMap(huge, [batch({ id: 'in', canister: '2', goblet: '1' }), batch({ id: 'out', canister: '4999', goblet: '1' })]);
  assert.equal(map.canisterCount, SEMEN_MAP_MAX_CANISTERS);
  assert.equal(map.hiddenCanisterCount, 5000 - SEMEN_MAP_MAX_CANISTERS);
  assert.deepEqual(map.unmapped.map((b) => b.id), ['out']);
  assert.equal(map.canisters[1]!.batches.length, 1);
});

// --- placement -----------------------------------------------------------------------------

test('batches land on the goblet their free text names, and slots aggregate straws', () => {
  const map = buildStorageMap(TANK, [
    batch({ id: 'b1', canister: 'Canister 2', goblet: 'G3', strawQuantity: 10 }),
    batch({ id: 'b2', canister: '2', goblet: '3', strawQuantity: 25 }),
    batch({ id: 'b3', canister: '2', goblet: '4', strawQuantity: 5 }),
  ]);
  const c2 = map.canisters[1]!;
  assert.equal(c2.goblets[2]!.batches.map((b) => b.id).join(','), 'b1,b2');
  assert.equal(c2.goblets[2]!.strawCount, 35);
  assert.equal(c2.goblets[3]!.batches.length, 1);
  assert.equal(c2.strawCount, 40);
  assert.equal(c2.usedGobletCount, 2);
  assert.equal(map.placedBatchCount, 3);
  assert.equal(map.placedStrawCount, 40);
  assert.equal(map.usedCanisterCount, 1);
  assert.equal(map.usedGobletCount, 2);
  assert.deepEqual(map.unmapped, []);
});

test('empty slots render empty: they exist with no batches and zero straws', () => {
  const map = buildStorageMap(TANK, [batch({ canister: '1', goblet: '2' })]);
  const first = map.canisters[0]!;
  assert.deepEqual(first.goblets[0]!.batches, []);
  assert.equal(first.goblets[0]!.strawCount, 0);
  assert.equal(first.goblets[0]!.index, 1);
});

test('a batch naming a canister but no usable goblet stays loose in that canister', () => {
  const map = buildStorageMap(TANK, [
    batch({ id: 'nogoblet', canister: '2', goblet: null }),
    batch({ id: 'junkgoblet', canister: '2', goblet: 'side shelf' }),
    batch({ id: 'range', canister: '2', goblet: '99' }),
  ]);
  const c2 = map.canisters[1]!;
  assert.deepEqual(c2.looseBatches.map((b) => b.id).sort(), ['junkgoblet', 'nogoblet', 'range']);
  assert.equal(c2.usedGobletCount, 0);
  assert.equal(c2.batches.length, 3);
  assert.equal(map.placedBatchCount, 3);
  assert.deepEqual(map.unmapped, []);
});

test('unresolvable or out-of-range canister numbers are collected, never dropped', () => {
  const map = buildStorageMap(TANK, [
    batch({ id: 'blank', canister: null, goblet: '1' }),
    batch({ id: 'text', canister: 'top shelf', goblet: '1' }),
    batch({ id: 'range', canister: '9', goblet: '1' }),
    batch({ id: 'ok', canister: '1', goblet: '1' }),
  ]);
  assert.deepEqual(map.unmapped.map((b) => b.id), ['blank', 'text', 'range']);
  // the raw text is kept so the UI can show what the user actually typed.
  assert.equal(map.unmapped[1]!.canister, 'top shelf');
  assert.equal(map.placedBatchCount, 1);
  assert.equal(map.totalBatchCount, 4);
});

test('only the tank\'s own batches are placed', () => {
  const map = buildStorageMap(TANK, [
    batch({ id: 'mine', canister: '1', goblet: '1' }),
    batch({ id: 'other', tankId: 't2', canister: '1', goblet: '1' }),
    batch({ id: 'none', tankId: null, canister: '1', goblet: '1' }),
  ]);
  assert.equal(map.totalBatchCount, 1);
  assert.equal(map.placedBatchCount, 1);
  assert.deepEqual(map.unmapped, []);
});

test('declared grid smaller than a label keeps the batch visible as unmapped', () => {
  const map = buildStorageMap({ id: 't1', numCanisters: 2, numGoblets: 2 }, [batch({ id: 'b1', canister: '5', goblet: '1' })]);
  assert.equal(map.canisterCount, 2);
  assert.deepEqual(map.unmapped.map((b) => b.id), ['b1']);
});

// --- affordance + occupancy helpers ---------------------------------------------------------

test('storageAffordance phrases the grid the data actually has', () => {
  assert.deepEqual(storageAffordance(buildStorageMap(TANK, [])), {
    key: 'inventory.semen.map.canistersAndGoblets',
    params: { canisters: 4, goblets: 6 },
  });
  const onlyCanisters = buildStorageMap({ id: 't1', numCanisters: 3, numGoblets: 0 }, []);
  assert.equal(storageAffordance(onlyCanisters).key, 'inventory.semen.map.canistersOnly');
  const onlyGoblets = buildStorageMap({ id: 't1', numCanisters: 0, numGoblets: 8 }, []);
  assert.equal(storageAffordance(onlyGoblets).key, 'inventory.semen.map.gobletsOnly');
});

test('straw occupancy is clamped and safe on an unknown capacity', () => {
  assert.equal(strawOccupancyPct(10, 100), 10);
  assert.equal(strawOccupancyPct(150, 100), 100);
  assert.equal(strawOccupancyPct(-5, 100), 0);
  assert.equal(strawOccupancyPct(10, 0), 0);
  assert.equal(strawOccupancyPct(Number.NaN, 100), 0);
  assert.equal(strawOccupancyPct(1, 3), 33);
});

test('ln2Pct clamps to a percentage and keeps unknown as null', () => {
  assert.equal(ln2Pct(62.4), 62);
  assert.equal(ln2Pct(140), 100);
  assert.equal(ln2Pct(-3), 0);
  assert.equal(ln2Pct(null), null);
  assert.equal(ln2Pct(Number.NaN), null);
});

// --- picker/write-side slot helpers (T-20261208-galib-07) -----------------------------------

test('slot options are the canonical "C<n>"/"G<n>" labels for a declared count, 1-based', () => {
  assert.deepEqual(canisterSlotOptions(3), ['C1', 'C2', 'C3']);
  assert.deepEqual(gobletSlotOptions(2), ['G1', 'G2']);
  // every option round-trips through the storage-map parser
  for (const value of canisterSlotOptions(6)) assert.equal(parseSlotNumber(value), Number(value.slice(1)));
  for (const value of gobletSlotOptions(6)) assert.equal(parseSlotNumber(value), Number(value.slice(1)));
});

test('slot options are empty when the tank does not declare a usable count', () => {
  assert.deepEqual(canisterSlotOptions(null), []);
  assert.deepEqual(canisterSlotOptions(0), []);
  assert.deepEqual(gobletSlotOptions(undefined), []);
  assert.deepEqual(gobletSlotOptions(-2), []);
});

test('slot options are capped at the storage-map render guard', () => {
  assert.equal(canisterSlotOptions(5000).length, SEMEN_MAP_MAX_CANISTERS);
  assert.equal(canisterSlotOptions(5000).at(-1), `C${SEMEN_MAP_MAX_CANISTERS}`);
});

test('slotInDeclaredRange resolves a stored label only inside the declared range', () => {
  assert.equal(slotInDeclaredRange('C2', 6), 2);
  // non-canonical labels still resolve when they point at a real slot (same as the map)
  assert.equal(slotInDeclaredRange('canister 3', 6), 3);
  assert.equal(slotInDeclaredRange('গবেলেট ১২', 40), 12);
  assert.equal(slotInDeclaredRange('G1', 6), 1);
  // out of range, unparseable, blank, or no declared count → null (text fallback)
  assert.equal(slotInDeclaredRange('C9', 6), null);
  assert.equal(slotInDeclaredRange('top shelf', 6), null);
  assert.equal(slotInDeclaredRange('', 6), null);
  assert.equal(slotInDeclaredRange(null, 6), null);
  assert.equal(slotInDeclaredRange('C2', null), null);
  assert.equal(slotInDeclaredRange('C2', 0), null);
});
