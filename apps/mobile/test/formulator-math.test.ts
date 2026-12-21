/**
 * Feed Formulator maths and fit (node --test). The reference numbers are the real API results recorded in
 * docs/mobile/formulator-findings-2026-12-21.md (Demo Farm, 2026-12-21): green maize fodder 10 kg + crushed maize 5 kg.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { FeedNutrition } from '../src/inventory/inventory-model.ts';
import { balanceScore, computeFormula, dmPctOfAsFed, dmSharesPct, scaleToDm, type MathLine } from '../src/formulator/formula-math.ts';
import { DEFAULT_BANDS, classifyDelta, fitRows, overallFit } from '../src/formulator/fit.ts';

const NONE: FeedNutrition = {
  dmPct: null,
  cpPct: null,
  meMjPerKgDm: null,
  fatPct: null,
  ndfPct: null,
  adfPct: null,
  rdpPct: null,
  rupPct: null,
  starchPct: null,
  sugarsPct: null,
  calciumPct: null,
  phosphorusPct: null,
  tdnPct: null,
};
const nutr = (p: Partial<FeedNutrition>): FeedNutrition => ({ ...NONE, ...p });

const GREEN_MAIZE: MathLine = {
  amountKg: 10,
  nutrition: nutr({ dmPct: 22, cpPct: 9, meMjPerKgDm: 9.5 }),
  pricePerKg: 30,
};
const CRUSHED_MAIZE: MathLine = {
  amountKg: 5,
  nutrition: nutr({ dmPct: 88, cpPct: 9, meMjPerKgDm: 13.5 }),
  pricePerKg: 42,
};

test('matches the API for the two-item recipe (dm 6.6, me 80.3, cost 510)', () => {
  const r = computeFormula([GREEN_MAIZE, CRUSHED_MAIZE]);
  assert.equal(r.asFedKg, 15);
  assert.equal(r.totals.dm, 6.6);
  assert.equal(r.totals.me, 80.3);
  assert.equal(r.costTk, 510);
  assert.equal(r.unpricedLines, 0);
});

test('CP is summed unrounded, then rounded once: 0.59, not the per-line 0.6 of the web (finding W8)', () => {
  const r = computeFormula([GREEN_MAIZE, CRUSHED_MAIZE]);
  // 2.2 x 9% + 4.4 x 9% = 0.594
  assert.equal(r.totals.cp, 0.59);
});

test('a nutrient the items do not measure is reported unmeasured, not 0 (finding W6)', () => {
  const r = computeFormula([GREEN_MAIZE, CRUSHED_MAIZE]);
  assert.ok(r.unmeasured.includes('ndf'));
  assert.ok(r.unmeasured.includes('calcium'));
  assert.ok(!r.unmeasured.includes('cp'));
  assert.ok(!r.unmeasured.includes('me'));
});

test('an item with no profile makes every nutrient unmeasured but still counts weight and cost', () => {
  const r = computeFormula([{ amountKg: 4, nutrition: null, pricePerKg: 10 }]);
  assert.equal(r.asFedKg, 4);
  assert.equal(r.costTk, 40);
  assert.equal(r.totals.dm, 0);
  assert.equal(r.unmeasured.length, 12);
});

test('a line without a price is counted and the cost stays a lower bound', () => {
  const r = computeFormula([GREEN_MAIZE, { ...CRUSHED_MAIZE, pricePerKg: null }]);
  assert.equal(r.costTk, 300);
  assert.equal(r.unpricedLines, 1);
});

test('lines with a zero or negative amount are ignored', () => {
  const r = computeFormula([{ ...GREEN_MAIZE, amountKg: 0 }, { ...CRUSHED_MAIZE, amountKg: -1 }]);
  assert.equal(r.asFedKg, 0);
  assert.equal(r.unmeasured.length, 0);
});

test('minerals are in grams and RDP/RUP come off the CP', () => {
  const full = nutr({ dmPct: 100, cpPct: 10, meMjPerKgDm: 10, calciumPct: 1, phosphorusPct: 0.5, rdpPct: 60, rupPct: 40 });
  const r = computeFormula([{ amountKg: 10, nutrition: full, pricePerKg: null }]);
  assert.equal(r.totals.calcium, 100); // 10 kg DM x 1% = 0.1 kg = 100 g
  assert.equal(r.totals.phosphorus, 50);
  assert.equal(r.totals.cp, 1);
  assert.equal(r.totals.rdp, 0.6);
  assert.equal(r.totals.rup, 0.4);
});

test('dm shares sum to about 100 and as-fed DM percentage is right', () => {
  const lines = [GREEN_MAIZE, CRUSHED_MAIZE];
  const shares = dmSharesPct(lines);
  assert.deepEqual(shares, [33.3, 66.7]);
  assert.equal(dmPctOfAsFed(computeFormula(lines)), 44);
});

test('scaleToDm hits the target dry matter (finding W3: only the DM)', () => {
  const lines = [GREEN_MAIZE, CRUSHED_MAIZE];
  const scaled = scaleToDm(lines, 17.85);
  const r = computeFormula(lines.map((l, i) => ({ ...l, amountKg: scaled[i]! })));
  assert.ok(Math.abs(r.totals.dm - 17.85) < 0.02);
  // The real call in the findings: 27.05 + 13.52 kg.
  assert.ok(Math.abs(scaled[0]! - 27.05) < 0.05);
  assert.ok(Math.abs(scaled[1]! - 13.52) < 0.05);
});

test('scaleToDm leaves the amounts alone when there is no DM or no target', () => {
  assert.deepEqual(scaleToDm([{ amountKg: 3, nutrition: null, pricePerKg: null }], 10), [3]);
  assert.deepEqual(scaleToDm([GREEN_MAIZE], 0), [10]);
});

test('balance score is the mean of capped ratios (server balanceScore)', () => {
  const need = { dm: 17.85, cp: 2.13, me: 155.65 };
  const r = computeFormula([
    { ...GREEN_MAIZE, amountKg: 27.05 },
    { ...CRUSHED_MAIZE, amountKg: 13.52 },
  ]);
  // The real API said 92 for this exact recipe.
  assert.equal(balanceScore(r.totals, need), 92);
});

test('classifyDelta: inside the band ok, up to twice warn, beyond bad; classified on the rounded delta', () => {
  assert.deepEqual(classifyDelta(110, 100, 10, 10), { deltaPct: 10, severity: 'ok' }); // float noise 0.1000...09
  assert.equal(classifyDelta(115, 100, 10, 10).severity, 'warn');
  assert.equal(classifyDelta(125, 100, 10, 10).severity, 'bad');
  assert.equal(classifyDelta(85, 100, 10, 10).severity, 'warn');
  assert.equal(classifyDelta(70, 100, 10, 10).severity, 'bad');
  assert.deepEqual(classifyDelta(5, 0, 10, 10), { deltaPct: null, severity: 'ok' });
});

test('protein tolerates more surplus than energy (default bands)', () => {
  assert.equal(classifyDelta(118, 100, DEFAULT_BANDS.cpBelowPct, DEFAULT_BANDS.cpAbovePct).severity, 'ok');
  assert.equal(classifyDelta(118, 100, DEFAULT_BANDS.meBelowPct, DEFAULT_BANDS.meAbovePct).severity, 'warn');
});

test('fitRows: unmeasured nutrient is unknown, no requirement is none, NDF above its ceiling warns', () => {
  const r = computeFormula([GREEN_MAIZE, CRUSHED_MAIZE]);
  const rows = fitRows(
    r.totals,
    r.unmeasured,
    { dm: { need: 6.6, max: null }, cp: { need: 1.65, max: null }, me: { need: 80, max: null }, ndf: { need: 4, max: 5 } },
  );
  const byId = Object.fromEntries(rows.map((x) => [x.id, x]));
  assert.equal(byId.dm!.state, 'ok');
  assert.equal(byId.cp!.state, 'bad'); // 0.59 vs 1.65
  assert.equal(byId.ndf!.state, 'unknown');
  assert.equal(byId.starch!.state, 'none');
  assert.equal(overallFit(rows), 'bad');

  const withNdf = fitRows({ ...r.totals, ndf: 5.5 }, [], { ndf: { need: 5.4, max: 5 } });
  assert.equal(withNdf.find((x) => x.id === 'ndf')!.state, 'warn');
});

test('overallFit looks only at DM, CP and ME', () => {
  const t = computeFormula([GREEN_MAIZE]).totals;
  const rows = fitRows(t, [], { dm: { need: t.dm, max: null }, cp: { need: t.cp, max: null }, me: { need: t.me, max: null }, fat: { need: 99, max: null } });
  assert.equal(overallFit(rows), 'ok');
  assert.equal(overallFit([]), 'none');
});
