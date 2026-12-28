/**
 * Feed Formulator data model (node --test): parsers of the real API shapes, draft validation, create payload.
 * Fixtures are copies of real responses (Demo Farm, 2026-12-21) with ids shortened.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addItem,
  buildCreateBody,
  buildPickerQuery,
  buildRecipeQuery,
  buildRequirementBody,
  buildUpdateBody,
  draftError,
  draftFromRecipe,
  editError,
  emptyDraft,
  parseBands,
  parseGroupRequirement,
  parseInventoryCheck,
  parseRequirement,
  parseUsage,
  removeItem,
  setAmount,
  toFeedLookup,
  toMathLines,
  toPickItem,
  toRecipeDetail,
  toRecipeRow,
  validAnimal,
  withKind,
  type PickItem,
} from '../src/formulator/formulator-model.ts';
import { computeFormula } from '../src/formulator/formula-math.ts';
import { DEFAULT_BANDS } from '../src/formulator/fit.ts';

const LIST_ROW = {
  id: 'c1',
  kind: 'FEED_MIXTURE',
  name: 'Lactation TMR',
  target_type: 'HERD',
  cattle_id: null,
  duration_days: 1,
  target_weight_kg: 450,
  target_milk_l: 15,
  totals: { dm_kg: 9, cp_kg: 1.35, me_mj: 99, total_cost_tk: 200 },
  balance_score: 75,
  requirements: { dm_kg: 14.56, cp_kg: 1.65, me_mj: 122.87, ndf_kg: 4.37, fat_kg: 0.58 },
  is_finalized: true,
  created_at: '2026-12-21T05:45:03.576Z',
};

const PREVIEW = {
  requirement_full: { dm_kg: 14.56, cp_kg: 1.65, me_mj: 122.87, ndf_kg: 4.37, fat_kg: 0.58, tdn_kg: 9.9, calcium_kg: 0.03, phosphorus_kg: 0.02, adf_kg: 2.77, ndf_max_kg: 5.82 },
  inputs: { weight_kg: 450, milk_target_l: 15, milk_fat_pct: 4, animal_type: 'COW' },
  flags: ['weight_estimated'],
};

const FEED_ITEM = {
  id: 'f1',
  name: 'Green maize fodder',
  feedClass: 'FORAGE',
  currentStock: 5,
  kgEquivalent: 5,
  effectivePricePerKg: 30,
  nutrition: { dmPct: 22, cpPct: 9, meMjPerKgDm: 9.5, fatPct: 0, ndfPct: null, adfPct: null, rdpPct: null, rupPct: null, starchPct: null, sugarsPct: null, calciumPct: null, phosphorusPct: null, tdnPct: null },
};

test('toRecipeRow reads a list row and keeps the server score and requirement', () => {
  const row = toRecipeRow(LIST_ROW)!;
  assert.equal(row.kind, 'FEED_MIXTURE');
  assert.equal(row.totals.costTk, 200);
  assert.equal(row.balanceScore, 75);
  assert.deepEqual(row.requirement, { dmKg: 14.56, cpKg: 1.65, meMj: 122.87 });
  assert.equal(row.finalized, true);
});

test('a mixer row has no score and no requirement', () => {
  const row = toRecipeRow({ ...LIST_ROW, kind: 'CONCENTRATE_TEMPLATE', balance_score: null, requirements: null, is_finalized: false })!;
  assert.equal(row.balanceScore, null);
  assert.equal(row.requirement, null);
  assert.equal(row.finalized, false);
});

test('rows with a missing id, name or unknown kind are dropped, not thrown', () => {
  assert.equal(toRecipeRow({ ...LIST_ROW, id: undefined }), null);
  assert.equal(toRecipeRow({ ...LIST_ROW, name: 5 }), null);
  assert.equal(toRecipeRow({ ...LIST_ROW, kind: 'OTHER' }), null);
});

test('toRecipeDetail reads the lines and skips a broken one', () => {
  const d = toRecipeDetail({
    ...LIST_ROW,
    lines: [{ name: 'Maize', amount_kg: 10, dm_kg: 2.2, cp_kg: 0.2, me_mj: 20.9, cost_tk: 300, feed_item_id: 'f1', feed_stock_id: null }, { name: 'bad' }, null],
  })!;
  assert.equal(d.lines.length, 1);
  assert.equal(d.lines[0]!.costTk, 300);
  assert.equal(toRecipeDetail(null), null);
});

test('the list query carries kind, search and cursor only when set', () => {
  assert.deepEqual(buildRecipeQuery('ALL', '  ', null), { limit: 20 });
  assert.deepEqual(buildRecipeQuery('FEED_MIXTURE', ' tmr ', 'abc'), { limit: 20, kind: 'FEED_MIXTURE', search: 'tmr', cursor: 'abc' });
  assert.deepEqual(buildPickerQuery('', '', null), { limit: 30 });
  assert.deepEqual(buildPickerQuery('mai', 'FORAGE', 'x'), { limit: 30, search: 'mai', feedClass: 'FORAGE', cursor: 'x' });
});

test('toPickItem takes nutrition and price from the formulation item', () => {
  const it = toPickItem(FEED_ITEM)!;
  assert.equal(it.pricePerKg, 30);
  assert.equal(it.stockKg, 5);
  assert.equal(it.nutrition!.dmPct, 22);
  assert.equal(toPickItem({ name: 'no id' }), null);
});

test('parseRequirement: needs per nutrient, minerals in grams, NDF with its ceiling', () => {
  const r = parseRequirement(PREVIEW)!;
  assert.equal(r.needs.dm!.need, 14.56);
  assert.equal(r.needs.calcium!.need, 30);
  assert.equal(r.needs.phosphorus!.need, 20);
  assert.deepEqual(r.needs.ndf, { need: 4.37, max: 5.82 });
  assert.equal(r.weightKg, 450);
  assert.deepEqual(r.flags, ['weight_estimated']);
  assert.equal(parseRequirement({}), null);
  assert.equal(parseRequirement({ requirement_full: { dm_kg: 1 } }), null);
});

test('requirement body: a cow by id, an average animal by weight and milk (no farmId)', () => {
  assert.deepEqual(buildRequirementBody({ cattleId: 'a' }), { lines: [], cattleId: 'a' });
  assert.deepEqual(buildRequirementBody({ animal: { weightKg: 450, milkLitres: 15 } }), { lines: [], manual: { weightKg: 450, milkTargetL: 15 } });
});

test('parseBands reads the farm alert bands and falls back to the defaults', () => {
  const b = parseBands({ effective: { alertDryMatterBelowPct: 5, alertDryMatterAbovePct: 6, alertProteinBelowPct: 7, alertProteinAbovePct: 8, alertEnergyBelowPct: 9, alertEnergyAbovePct: 11 } });
  assert.deepEqual(b, { dmBelowPct: 5, dmAbovePct: 6, cpBelowPct: 7, cpAbovePct: 8, meBelowPct: 9, meAbovePct: 11 });
  assert.deepEqual(parseBands(null), DEFAULT_BANDS);
  assert.deepEqual(parseBands({ effective: { alertDryMatterBelowPct: -1 } }), DEFAULT_BANDS);
});

test('validAnimal enforces the weight and milk limits', () => {
  assert.deepEqual(validAnimal(450, 15), { weightKg: 450, milkLitres: 15 });
  assert.equal(validAnimal(null, 15), null);
  assert.equal(validAnimal(20, 15), null);
  assert.equal(validAnimal(450, 120), null);
  assert.deepEqual(validAnimal(450, 0), { weightKg: 450, milkLitres: 0 });
});

const maize: PickItem = toPickItem(FEED_ITEM)!;
const grain: PickItem = { ...maize, id: 'f2', name: 'Grain', pricePerKg: 42 };

test('lines: one per item, set and remove by item id', () => {
  let lines = addItem([], maize);
  lines = addItem(lines, maize);
  assert.equal(lines.length, 1);
  lines = addItem(lines, grain);
  lines = setAmount(lines, 'f1', 10);
  assert.equal(lines[0]!.amountKg, 10);
  assert.equal(lines[1]!.amountKg, null);
  assert.equal(removeItem(lines, 'f1').length, 1);
});

test('toMathLines treats an empty amount as 0 and feeds computeFormula', () => {
  const lines = setAmount(addItem([], maize), 'f1', 10);
  const r = computeFormula(toMathLines(lines));
  assert.equal(r.totals.dm, 2.2);
  assert.equal(r.costTk, 300);
  assert.equal(computeFormula(toMathLines(addItem([], maize))).asFedKg, 0);
});

test('draftError goes top to bottom: name, target (TMR), items, amounts', () => {
  const d = emptyDraft('CONCENTRATE_TEMPLATE');
  assert.equal(draftError(d), 'name');
  const named = { ...d, name: ' Mix ' };
  assert.equal(draftError(named), 'noLines');
  const withLine = { ...named, lines: addItem([], maize) };
  assert.equal(draftError(withLine), 'amount');
  assert.equal(draftError({ ...withLine, lines: setAmount(withLine.lines, 'f1', 0) }), 'amount');
  assert.equal(draftError({ ...withLine, lines: setAmount(withLine.lines, 'f1', 5) }), null);
  assert.equal(draftError({ ...withLine, lines: setAmount(withLine.lines, 'f1', 100001) }), 'amount');
});

test('a TMR needs a valid target; switching kind resets it', () => {
  const tmr = withKind({ ...emptyDraft(), name: 'T', lines: setAmount(addItem([], maize), 'f1', 5) }, 'FEED_MIXTURE');
  assert.equal(tmr.target.mode, 'average');
  assert.equal(draftError(tmr), null);
  assert.equal(draftError({ ...tmr, target: { mode: 'average', weightKg: null, milkLitres: 10 } }), 'target');
  assert.equal(draftError({ ...tmr, target: { mode: 'cow', cattleId: '', label: '' } }), 'target');
  assert.equal(withKind(tmr, 'CONCENTRATE_TEMPLATE').target.mode, 'none');
});

test('create body: mixer has no target, TMR for a cow is INDIVIDUAL, average animal is HERD; never a farmId', () => {
  const base = { ...emptyDraft(), name: ' Mix ', lines: setAmount(addItem([], maize), 'f1', 5) };
  assert.deepEqual(buildCreateBody(base), { kind: 'CONCENTRATE_TEMPLATE', name: 'Mix', items: [{ feedItemId: 'f1', amountKg: 5 }] });
  const cow = buildCreateBody({ ...withKind(base, 'FEED_MIXTURE'), target: { mode: 'cow', cattleId: 'cow1', label: 'Lali' } });
  assert.equal(cow.targetType, 'INDIVIDUAL');
  assert.equal(cow.cattleId, 'cow1');
  const herd = buildCreateBody(withKind(base, 'FEED_MIXTURE'));
  assert.equal(herd.targetType, 'HERD');
  assert.equal(herd.targetWeightKg, 550);
  assert.equal(herd.targetMilkL, 20);
  assert.ok(!('farmId' in herd));
});

test('create body: a group recipe is GROUP + animalGroupId, with no cow, no weight and no farmId', () => {
  const base = { ...withKind({ ...emptyDraft(), name: 'Group TMR', lines: setAmount(addItem([], maize), 'f1', 5) }, 'FEED_MIXTURE') };
  const body = buildCreateBody({ ...base, target: { mode: 'group', groupId: 'g1', label: 'High yielders' } });
  assert.equal(body.targetType, 'GROUP');
  assert.equal(body.animalGroupId, 'g1');
  for (const k of ['cattleId', 'targetWeightKg', 'targetMilkL', 'farmId']) assert.ok(!(k in body), k);
  assert.equal(draftError({ ...base, target: { mode: 'group', groupId: '', label: '' } }), 'target');
  assert.equal(draftError({ ...base, target: { mode: 'group', groupId: 'g1', label: 'x' } }), null);
});

test('recipe row carries the group fields; a removed group has no requirement', () => {
  const row = toRecipeRow({
    ...LIST_ROW,
    target_type: 'GROUP',
    animal_group_id: 'g1',
    animal_group_name: 'High yielders',
    group_member_count: 4,
    group_removed: false,
    mixed_group_warning: { nutrient: 'me', max_over_mean_pct: 31, underfed_members: 2, member_count: 4 },
  })!;
  assert.equal(row.animalGroupId, 'g1');
  assert.equal(row.groupMemberCount, 4);
  assert.deepEqual(row.mixedWarning, { nutrient: 'me', maxOverMeanPct: 31, underfedMembers: 2, memberCount: 4 });
  const gone = toRecipeRow({ ...LIST_ROW, target_type: 'GROUP', animal_group_id: null, group_removed: true, requirements: null })!;
  assert.equal(gone.groupRemoved, true);
  assert.equal(gone.requirement, null);
});

test('parseGroupRequirement reads the mean requirement and refuses a live group without one', () => {
  const ok = parseGroupRequirement({
    animal_group_id: 'g1',
    animal_group_name: 'High yielders',
    group_member_count: 3,
    group_removed: false,
    mixed_group_warning: null,
    requirements: { dm_kg: 18, cp_kg: 3, me_mj: 200, ndf_kg: 6, fat_kg: 0.8 },
  })!;
  assert.equal(ok.requirement!.needs.dm!.need, 18);
  assert.equal(ok.memberCount, 3);
  assert.equal(parseGroupRequirement({ group_removed: false, requirements: null }), null);
  assert.equal(parseGroupRequirement({ group_removed: true, requirements: null })!.requirement, null);
});

test('parseInventoryCheck reads shortfalls and refuses a body without can_finalize', () => {
  const c = parseInventoryCheck({ can_finalize: false, lines: [], missing: [], shortfalls: [{ name: 'Green maize fodder', needed_kg: 10, available_kg: 5 }, { name: 1 }] })!;
  assert.equal(c.canFinalize, false);
  assert.deepEqual(c.shortfalls, [{ name: 'Green maize fodder', neededKg: 10, availableKg: 5 }]);
  assert.equal(parseInventoryCheck({}), null);
  assert.deepEqual(parseInventoryCheck({ can_finalize: true, missing: [{ name: 'X' }, 'Y'] })!.missing, ['X', 'Y']);
});

/* ---- editing a saved recipe ---- */

const line = (patch: Record<string, unknown>) => ({ name: 'Maize', amount_kg: 10, dm_kg: 2.2, cp_kg: 0.2, me_mj: 22, cost_tk: 300, feed_item_id: 'f1', ...patch });
const saved = (lines: unknown[], patch: Record<string, unknown> = {}) => toRecipeDetail({ ...LIST_ROW, ...patch, lines })!;
const FEEDS = new Map([['f1', toFeedLookup(FEED_ITEM)]]);

test('the edit draft uses the item figures for a plain line and the saved figures for a lot or a batch', () => {
  const d = draftFromRecipe(
    saved([line({}), line({ feed_item_batch_id: 'b1' }), line({ feed_item_id: null, feed_stock_id: 's1', name: 'Mix', fat_kg: 0 })]),
    FEEDS,
    '',
  );
  assert.deepEqual(d.lines.map((l) => l.item.id), ['f1', 'f1#b1', 'stock:s1']);
  assert.equal(d.lines[0]!.item.pricePerKg, 30);
  assert.equal(Math.round(d.lines[2]!.item.nutrition!.dmPct!), 22);
  assert.equal(d.lines[2]!.item.nutrition!.fatPct, null, 'a saved 0 means not measured');
  assert.equal(d.lines[2]!.item.pricePerKg, 30);
  assert.deepEqual(d.target, { mode: 'average', weightKg: 450, milkLitres: 15 });
});

test('two lines of one feed become one row with the summed amount', () => {
  const d = draftFromRecipe(saved([line({ amount_kg: 1.1 }), line({ amount_kg: 2.2 })]), FEEDS, '');
  assert.equal(d.lines.length, 1);
  assert.equal(d.lines[0]!.amountKg, 3.3);
});

test('the update body holds only what changed and keeps lot and batch references', () => {
  const original = draftFromRecipe(saved([line({}), line({ feed_item_batch_id: 'b1' }), line({ feed_item_id: null, feed_stock_id: 's1' })]), FEEDS, '');
  assert.deepEqual(buildUpdateBody(original, original), {});
  assert.deepEqual(buildUpdateBody(original, { ...original, name: ' New ' }), { name: 'New' });
  assert.deepEqual(buildUpdateBody(original, { ...original, lines: setAmount(original.lines, 'f1', 4) }), {
    items: [
      { feedItemId: 'f1', amountKg: 4 },
      { feedItemId: 'f1', feedItemBatchId: 'b1', amountKg: 10 },
      { feedStockId: 's1', amountKg: 10 },
    ],
  });
});

test('moving from one cow to an average animal clears the cow', () => {
  const original = draftFromRecipe(saved([line({})], { target_type: 'INDIVIDUAL', cattle_id: 'c9' }), FEEDS, 'RK-9');
  assert.deepEqual(original.target, { mode: 'cow', cattleId: 'c9', label: 'RK-9' });
  assert.deepEqual(buildUpdateBody(original, { ...original, target: { mode: 'average', weightKg: 500, milkLitres: 10 } }), {
    targetType: 'HERD',
    targetWeightKg: 500,
    targetMilkL: 10,
    cattleId: null,
  });
});

test('an archived feed allows a rename but not a changed ingredient list', () => {
  const feeds = new Map([['f1', toFeedLookup({ ...FEED_ITEM, deletedAt: '2026-12-01T00:00:00.000Z' })]]);
  const original = draftFromRecipe(saved([line({})]), feeds, '');
  assert.equal(editError(original, { ...original, name: 'New' }), null);
  assert.equal(editError(original, { ...original, lines: setAmount(original.lines, 'f1', 4) }), 'archivedFeed');
});

test('a recipe whose group was removed must be given a new target', () => {
  const original = draftFromRecipe(saved([line({})], { target_type: 'GROUP', animal_group_id: null, group_removed: true }), FEEDS, '');
  assert.equal(editError(original, original), 'target');
});

test('usage: plans first, applied flag, and an unreadable answer is null rather than "not used"', () => {
  assert.deepEqual(parseUsage({ plans: [{ id: 'p', name: 'Plan', applied: true }], recipes: [{ id: 'r', name: 'TMR' }] }), { names: ['Plan', 'TMR'], applied: true });
  assert.deepEqual(parseUsage({ plans: [], recipes: [] }), { names: [], applied: false });
  assert.equal(parseUsage(null), null);
});
