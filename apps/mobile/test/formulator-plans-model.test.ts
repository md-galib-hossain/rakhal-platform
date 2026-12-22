/**
 * Feed plans data model (node --test): parsers of the real API shapes, draft validation, request bodies, the fit rows.
 * Fixtures copy the shape of real `/feed/plans` and `/feed/plans/preview-fit` responses (ids shortened, synthetic values).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addPlanLine,
  applyError,
  buildApplyBody,
  buildCreatePlanBody,
  buildPlanQuery,
  buildPreviewBody,
  buildUpdatePlanBody,
  draftFromPlan,
  emptyPlanDraft,
  isApplied,
  parseApplyResult,
  parsePlanFit,
  planDraftError,
  removePlanLine,
  setPlanLineKg,
  toPlanRow,
} from '../src/formulator/plans-model.ts';

const PLAN = {
  id: 'p1',
  name: 'Lactation ration',
  kind: 'PLAN',
  notes: 'Winter mix',
  made_for_cattle_id: null,
  made_for_animal_group_id: null,
  is_active: true,
  applied_to: { cattle_ids: ['c1', 'c2'], group_ids: ['g1'], herd: false },
  lines: [
    { id: 'l1', line_type: 'FEED_ITEM', feed_item_id: 'f1', concentration_id: null, name: 'Green maize', recipe_kind: null, kg_per_day: 12, sort_order: 0 },
    { id: 'l2', line_type: 'PREPARED', feed_item_id: null, concentration_id: 'r1', name: 'Dairy mix', recipe_kind: 'CONCENTRATE_TEMPLATE', kg_per_day: 3.5, sort_order: 1 },
  ],
  total_kg_per_day: 15.5,
  created_at: '2026-12-01T00:00:00.000Z',
  updated_at: '2026-12-02T00:00:00.000Z',
};

test('toPlanRow reads a plan, its lines and where it is applied', () => {
  const p = toPlanRow(PLAN);
  assert.ok(p);
  assert.equal(p.name, 'Lactation ration');
  assert.equal(p.kind, 'PLAN');
  assert.equal(p.notes, 'Winter mix');
  assert.equal(p.active, true);
  assert.equal(p.appliedCows, 2);
  assert.equal(p.appliedGroups, 1);
  assert.equal(p.appliedHerd, false);
  assert.equal(p.totalKgPerDay, 15.5);
  assert.deepEqual(
    p.lines.map((l) => [l.lineType, l.feedItemId, l.concentrationId, l.kgPerDay]),
    [
      ['FEED_ITEM', 'f1', null, 12],
      ['PREPARED', null, 'r1', 3.5],
    ],
  );
  assert.equal(isApplied(p), true);
});

test('toPlanRow survives odd rows: no id, bad lines, missing applied_to, archived', () => {
  assert.equal(toPlanRow({ name: 'x' }), null);
  assert.equal(toPlanRow({ id: 'p', name: 7 }), null);
  const p = toPlanRow({ id: 'p', name: 'Bare', is_active: false, lines: [null, { id: 'x' }, { id: 'l', line_type: 'FEED_ITEM', kg_per_day: 'oops' }] });
  assert.ok(p);
  assert.equal(p.active, false);
  assert.equal(p.lines.length, 0);
  assert.equal(p.kind, 'PLAN');
  assert.equal(isApplied(p), false);
  assert.equal(p.totalKgPerDay, 0);
});

test('a decimal that arrives as a string still reads', () => {
  const p = toPlanRow({ id: 'p', name: 'S', lines: [{ id: 'l', line_type: 'FEED_ITEM', feed_item_id: 'f', kg_per_day: '2.50' }] });
  assert.equal(p?.lines[0]?.kgPerDay, 2.5);
  assert.equal(p?.totalKgPerDay, 2.5);
});

test('buildPlanQuery: server-side search, archived on request, cursor, no empty keys', () => {
  assert.deepEqual(buildPlanQuery('', false, null), { limit: 20 });
  assert.deepEqual(buildPlanQuery('  winter ', true, 'c9'), { limit: 20, search: 'winter', includeArchived: true, cursor: 'c9' });
  assert.equal(String(buildPlanQuery('x'.repeat(200), false, null).search).length, 80);
});

test('draft: one line per source, remove, set amount', () => {
  let lines = addPlanLine([], 'FEED_ITEM', 'f1', 'Green maize');
  lines = addPlanLine(lines, 'FEED_ITEM', 'f1', 'Green maize');
  lines = addPlanLine(lines, 'PREPARED', 'f1', 'A recipe with the same id');
  assert.equal(lines.length, 2, 'a feed item and a recipe may share an id, one source once');
  lines = setPlanLineKg(lines, 'FEED_ITEM:f1', 4);
  assert.equal(lines[0]?.kgPerDay, 4);
  assert.equal(removePlanLine(lines, 'FEED_ITEM:f1').length, 1);
});

test('draftFromPlan keeps both line types and drops a line whose source is gone', () => {
  const plan = toPlanRow({ ...PLAN, lines: [...PLAN.lines, { id: 'l3', line_type: 'FEED_ITEM', feed_item_id: null, name: 'Gone', kg_per_day: 1 }] });
  assert.ok(plan);
  const d = draftFromPlan(plan);
  assert.equal(d.name, 'Lactation ration');
  assert.equal(d.notes, 'Winter mix');
  assert.deepEqual(d.lines.map((l) => l.key), ['FEED_ITEM:f1', 'PREPARED:r1']);
});

test('planDraftError: first problem, top to bottom', () => {
  const d = emptyPlanDraft();
  assert.equal(planDraftError(d), 'name');
  assert.equal(planDraftError({ ...d, name: '   ' }), 'name');
  assert.equal(planDraftError({ ...d, name: 'A' }), 'noLines');
  const withLine = { ...d, name: 'A', lines: addPlanLine([], 'FEED_ITEM', 'f1', 'Maize') };
  assert.equal(planDraftError(withLine), 'amount', 'an empty amount blocks saving');
  assert.equal(planDraftError({ ...withLine, lines: setPlanLineKg(withLine.lines, 'FEED_ITEM:f1', 0) }), 'amount');
  assert.equal(planDraftError({ ...withLine, lines: setPlanLineKg(withLine.lines, 'FEED_ITEM:f1', 501) }), 'amount');
  assert.equal(planDraftError({ ...withLine, lines: setPlanLineKg(withLine.lines, 'FEED_ITEM:f1', 0.01) }), null);
  const many = Array.from({ length: 31 }, (_, i) => ({ key: `FEED_ITEM:${i}`, lineType: 'FEED_ITEM' as const, refId: String(i), name: 'n', kgPerDay: 1 }));
  assert.equal(planDraftError({ ...d, name: 'A', lines: many }), 'tooMany');
});

test('create and update bodies: no farm id, line shape per type, notes only when there are some', () => {
  let lines = addPlanLine([], 'FEED_ITEM', 'f1', 'Maize');
  lines = addPlanLine(lines, 'PREPARED', 'r1', 'Dairy mix');
  lines = setPlanLineKg(setPlanLineKg(lines, 'FEED_ITEM:f1', 12), 'PREPARED:r1', 3.5);
  const draft = { ...emptyPlanDraft(), name: '  Ration  ', notes: '   ', lines };
  const create = buildCreatePlanBody(draft);
  assert.deepEqual(create, {
    name: 'Ration',
    lines: [
      { lineType: 'FEED_ITEM', feedItemId: 'f1', kgPerDay: 12 },
      { lineType: 'PREPARED', concentrationId: 'r1', kgPerDay: 3.5 },
    ],
  });
  assert.equal('farmId' in create, false);
  assert.equal('notes' in create, false);
  assert.equal(buildCreatePlanBody({ ...draft, notes: ' Winter ' }).notes, 'Winter');
  const update = buildUpdatePlanBody(draft);
  assert.equal(update.notes, '', 'an empty note clears the old one on an edit');
  assert.equal((update.lines as unknown[]).length, 2);
});

test('buildPreviewBody: only lines with an amount, an average animal or a cow, null when there is nothing to ask', () => {
  let lines = addPlanLine([], 'FEED_ITEM', 'f1', 'Maize');
  const avg = { mode: 'average' as const, weightKg: 550, milkLitres: 20 };
  assert.equal(buildPreviewBody(lines, avg), null, 'no amount yet');
  lines = setPlanLineKg(lines, 'FEED_ITEM:f1', 10);
  assert.deepEqual(buildPreviewBody(lines, avg), {
    lines: [{ lineType: 'FEED_ITEM', feedItemId: 'f1', kgPerDay: 10 }],
    manual: { weightKg: 550, milkTargetL: 20 },
  });
  assert.deepEqual(buildPreviewBody(lines, { mode: 'cow', cattleId: 'c1', label: 'A' }), {
    lines: [{ lineType: 'FEED_ITEM', feedItemId: 'f1', kgPerDay: 10 }],
    cattleId: 'c1',
  });
  assert.equal(buildPreviewBody(lines, { mode: 'cow', cattleId: '', label: '' }), null, 'no cow chosen yet');
  assert.equal(buildPreviewBody(lines, { mode: 'average', weightKg: 5, milkLitres: 20 }), null, 'weight out of range');
  assert.equal(buildPreviewBody(lines, { mode: 'average', weightKg: null, milkLitres: 20 }), null);
});

const PREVIEW = {
  lines: [],
  supply: { as_fed_kg: 15.5, dm_kg: 11.2, cp_kg: 1.9, me_mj: 120 },
  supply_complete: true,
  fit: { severity: 'warn', estimated: false, dm: { delta_pct: -22, severity: 'bad' }, cp: { delta_pct: -5, severity: 'ok' }, me: { delta_pct: -15, severity: 'warn' } },
  nutrients: [
    { key: 'dm', unit: 'kg', supply: 11.2, requirement: 14.4, max: null, delta_pct: -22.2, severity: 'bad', measured: true },
    { key: 'cp', unit: 'kg', supply: 1.9, requirement: 2, max: null, delta_pct: -5, severity: 'ok', measured: true },
    { key: 'me', unit: 'MJ', supply: 120, requirement: 141, max: null, delta_pct: -14.9, severity: 'warn', measured: true },
    { key: 'ndf', unit: 'kg', supply: 5, requirement: 4.5, max: 6, delta_pct: 11, severity: 'ok', measured: true },
    { key: 'calcium', unit: 'kg', supply: 0.05, requirement: 0.06, max: null, delta_pct: -16.7, severity: 'warn', measured: true },
    { key: 'adf', unit: 'kg', supply: 0, requirement: 3, max: null, delta_pct: null, severity: 'unknown', measured: false },
    { key: 'starch', unit: 'kg', supply: 3, requirement: null, max: null, delta_pct: null, severity: 'ok', measured: true },
    { key: 'ca_p_ratio', unit: ': 1', supply: 1.8, requirement: 2, max: null, delta_pct: -10, severity: 'ok', measured: true },
    { key: 'rdp_pct', unit: '% of CP', supply: 60, requirement: 60, max: null, delta_pct: 0, severity: 'ok', measured: true },
  ],
  inputs: {},
  flags: ['weight_estimated'],
};

test('parsePlanFit: rows in display order, minerals in grams, unmeasured is unknown, no requirement is none', () => {
  const fit = parsePlanFit(PREVIEW);
  assert.ok(fit);
  assert.deepEqual(fit.rows.map((r) => r.id), ['dm', 'cp', 'me', 'ndf', 'adf', 'starch', 'calcium']);
  const by = Object.fromEntries(fit.rows.map((r) => [r.id, r]));
  assert.equal(by.dm?.state, 'bad');
  assert.equal(by.cp?.state, 'ok');
  assert.equal(by.me?.state, 'warn');
  assert.equal(by.ndf?.max, 6);
  assert.equal(by.calcium?.supply, 50, 'kg to grams');
  assert.equal(by.calcium?.need, 60);
  assert.equal(by.adf?.state, 'unknown', 'not measured is never ok');
  assert.equal(by.adf?.deltaPct, null);
  assert.equal(by.starch?.state, 'none', 'no requirement: shown for information only');
  assert.equal(by.ca_p_ratio, undefined, 'ratios and % of CP are not rows of the grid');
  assert.equal(fit.severity, 'warn');
  assert.equal(fit.complete, true);
  assert.equal(fit.asFedKg, 15.5);
  assert.deepEqual(fit.flags, ['weight_estimated']);
});

test('parsePlanFit: an incomplete supply is flagged and a bad body is null', () => {
  assert.equal(parsePlanFit({ ...PREVIEW, supply_complete: false })?.complete, false);
  assert.equal(parsePlanFit(null), null);
  assert.equal(parsePlanFit({ nutrients: 'x' }), null);
});

test('apply: body per target, validation, result', () => {
  assert.deepEqual(buildApplyBody({ mode: 'cows', cattleIds: ['c1', 'c2'] }), { targetType: 'INDIVIDUAL', cattleIds: ['c1', 'c2'] });
  assert.deepEqual(buildApplyBody({ mode: 'group', groupId: 'g1' }), { targetType: 'GROUP', animalGroupId: 'g1' });
  assert.deepEqual(buildApplyBody({ mode: 'herd' }), { targetType: 'HERD' });
  assert.equal(applyError({ mode: 'cows', cattleIds: [] }), 'cows');
  assert.equal(applyError({ mode: 'group', groupId: '' }), 'group');
  assert.equal(applyError({ mode: 'herd' }), null);
  const r = parseApplyResult({
    plan_id: 'p1',
    assignments: [{ id: 'a1' }, { id: 'a2' }],
    replaced: [{ plan_name: 'Old' }, { plan_name: 'Old' }, { plan_name: 'Older' }],
    leaves_group_program: [{ cattle_id: 'c1' }],
  });
  assert.deepEqual(r, { assigned: 2, replaced: ['Old', 'Older'], leftGroup: 1 });
  assert.equal(parseApplyResult({}), null);
});
