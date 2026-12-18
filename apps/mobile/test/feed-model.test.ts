import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildConfirmEntries,
  buildEntries,
  defaultSelection,
  feedCalendarEntries,
  feedStatus,
  needsFeed,
  detailGroups,
  nutrientProgress,
  isValidDay,
  initialLines,
  mergePlanLines,
  planToLines,
  sectionOfCow,
  toPlanOption,
  totalKg,
  upsertLine,
  type FeedLine,
  cowsOfSection,
  feedableLines,
  filterCows,
  fitTone,
  isConfirmedToday,
  lowStockLines,
  parseKg,
  pendingCows,
  plannedKg,
  shiftDay,
  type FeedCow,
  type FeedGrid,
  type FeedSection,
} from '../src/feed/feed-model.ts';

const section: FeedSection = {
  id: 'plan1:HERD:',
  plan_id: 'plan1',
  plan_name: 'Lactating TMR',
  conflict: false,
  cattle_ids: ['c1', 'c2', 'c3'],
  lines: [
    {
      line_id: 'l1',
      name: 'Silage',
      kg_per_day: 10,
      prefill_kg: 10,
      source: { source_type: 'FEED_ITEM', feed_item_id: 'item-1', feed_stock_id: null },
      stock_ok: true,
    },
    {
      line_id: 'l2',
      name: 'Concentrate',
      kg_per_day: 4,
      prefill_kg: 4,
      source: { source_type: 'FEED_STOCK', feed_item_id: null, feed_stock_id: 'stock-9' },
      stock_ok: false,
    },
    { line_id: 'l3', name: 'No source', kg_per_day: 1, prefill_kg: 1, source: null, stock_ok: true },
  ],
};

function cow(id: string, extra: Partial<FeedCow> = {}): FeedCow {
  return {
    cattle_id: id,
    name: null,
    tag_number: `TAG-${id}`,
    confirmed_offered_kg: null,
    fit: { severity: 'ok', estimated: false },
    program_conflict: false,
    planned_kg_by_line: { l1: 10, l2: 4, l3: 1 },
    ...extra,
  };
}

describe('feed model', () => {
  it('feedableLines keeps only lines with a kg and a resolvable source', () => {
    const lines = feedableLines(section, cow('c1'));
    assert.deepEqual(lines, [
      { planLineId: 'l1', sourceType: 'FEED_ITEM', offeredKg: 10, feedItemId: 'item-1' },
      { planLineId: 'l2', sourceType: 'FEED_STOCK', offeredKg: 4, feedStockId: 'stock-9' },
    ]);
    assert.equal(plannedKg(section, cow('c1')), 14);
  });

  it('a cow with no planned kg has nothing to feed', () => {
    assert.deepEqual(feedableLines(section, cow('c1', { planned_kg_by_line: {} })), []);
  });

  it('pendingCows skips cows already fed today and cows with nothing feedable', () => {
    const cows = [cow('c1'), cow('c2', { confirmed_offered_kg: 14 }), cow('c3', { planned_kg_by_line: {} })];
    assert.equal(isConfirmedToday(cows[1]!), true);
    assert.deepEqual(
      pendingCows(section, cows).map((c) => c.cattle_id),
      ['c1'],
    );
  });

  it('buildConfirmEntries sends planned lines, a clamped refusal, and never a cost', () => {
    const entries = buildConfirmEntries(section, [cow('c1'), cow('c2')], { c1: 2.5, c2: 99 });
    assert.equal(entries.length, 2);
    assert.equal(entries[0]!.refusalKg, 2.5);
    assert.equal(entries[1]!.refusalKg, 14, 'refusal cannot exceed what was offered');
    for (const e of entries) {
      assert.equal('cost_tk' in e, false);
      assert.equal(
        e.lines.every((l) => !('cost_tk' in l)),
        true,
      );
    }
  });

  it('no refusal key when the user entered nothing or zero', () => {
    const entries = buildConfirmEntries(section, [cow('c1'), cow('c2')], { c1: null, c2: 0 });
    assert.equal('refusalKg' in entries[0]!, false);
    assert.equal('refusalKg' in entries[1]!, false);
  });

  it('cowsOfSection filters the grid cows by the section cattle_ids', () => {
    const grid: FeedGrid = { date: '2026-12-16', sections: [section], cows: [cow('c1'), cow('x9'), cow('c3')] };
    assert.deepEqual(
      cowsOfSection(grid, section.id).map((c) => c.cattle_id),
      ['c1', 'c3'],
    );
    assert.deepEqual(cowsOfSection(grid, 'nope'), []);
  });

  it('lowStockLines lists the lines the server flags', () => {
    assert.deepEqual(
      lowStockLines(section).map((l) => l.line_id),
      ['l2'],
    );
  });

  it('parseKg accepts comma and dot, rejects negatives and text', () => {
    assert.equal(parseKg('2,5'), 2.5);
    assert.equal(parseKg(' 3 '), 3);
    assert.equal(parseKg(''), null);
    assert.equal(parseKg('-1'), null);
    assert.equal(parseKg('abc'), null);
  });

  it('filterCows searches tag and name', () => {
    const cows = [cow('c1', { name: 'Padma' }), cow('c2', { name: 'Jamuna' })];
    assert.deepEqual(
      filterCows(cows, 'padma').map((c) => c.cattle_id),
      ['c1'],
    );
    assert.deepEqual(
      filterCows(cows, 'TAG-c2').map((c) => c.cattle_id),
      ['c2'],
    );
    assert.equal(filterCows(cows, '').length, 2);
  });

  it('shiftDay crosses month and year ends without timezone drift', () => {
    assert.equal(shiftDay('2026-12-31', 1), '2027-01-01');
    assert.equal(shiftDay('2026-03-01', -1), '2026-02-28');
  });

  it('fitTone pairs severity with a tone', () => {
    assert.equal(fitTone('ok'), 'success');
    assert.equal(fitTone('warn'), 'warning');
    assert.equal(fitTone('bad'), 'destructive');
  });
});

describe('per-animal feed lines: a plan is only a template', () => {
  const grid: FeedGrid = { date: '2026-12-16', sections: [section], cows: [cow('c1'), cow('c2'), cow('c3')] };

  it('a plan animal opens with her plan lines, an animal on no plan opens empty', () => {
    const planCow = grid.cows[0] as FeedCow;
    const lines = initialLines(planCow, sectionOfCow(grid, planCow.cattle_id));
    assert.equal(lines.length, section.lines.length);
    assert.ok(lines.every((l) => l.planLineId));
    assert.deepEqual(initialLines(planCow, null), []);
  });

  it('an animal already fed today keeps her plan lines at 0 kg (no silent double day)', () => {
    const fedCow = cow('c1', { confirmed_offered_kg: 12 });
    const lines = initialLines(fedCow, section);
    assert.ok(lines.every((l) => l.kg === 0));
    assert.deepEqual(defaultSelection({ ...grid, cows: [fedCow] }), []);
  });

  it('extras sit beside plan lines; the confirm payload tags only plan lines with planLineId', () => {
    const base = initialLines(cow('c1'), section);
    const withExtra = upsertLine(base, { sourceType: 'FEED_ITEM', itemId: 'soy' }, 'Soybean', null);
    const extra = upsertLine(withExtra, { sourceType: 'FEED_ITEM', itemId: 'soy' }, 'Soybean', 2); // second add = set kg
    assert.equal(extra.length, base.length + 1);
    const entries = buildEntries(['c1'], { c1: extra }, {});
    const soy = entries[0]?.lines.find((l) => l.feedItemId === 'soy');
    assert.ok(soy);
    assert.equal(soy.planLineId, undefined);
    assert.equal(soy.offeredKg, 2);
    assert.ok(entries[0]?.lines.some((l) => l.planLineId));
  });

  it('an animal on no plan can be fed from extras alone; a zero-kg or batch-less line is not sent', () => {
    const lines: FeedLine[] = [
      { key: 'a', name: 'Grass', source: { sourceType: 'FEED_ITEM', itemId: 'g' }, kg: 5 },
      { key: 'b', name: 'Zero', source: { sourceType: 'FEED_ITEM', itemId: 'z' }, kg: 0 },
      { key: 'c', name: 'No batch', source: null, kg: 3 },
    ];
    assert.equal(totalKg(lines), 5);
    const entries = buildEntries(['x'], { x: lines }, { x: 9 });
    assert.equal(entries[0]?.lines.length, 1);
    assert.equal(entries[0]?.refusalKg, 5); // clamped to what was offered
    assert.deepEqual(buildEntries(['y'], { y: [] }, {}), []);
  });

  it('applying a plan keeps extras and replaces old plan lines', () => {
    const current: FeedLine[] = [
      { key: 'p:old', planLineId: 'old', name: 'Old', source: { sourceType: 'FEED_ITEM', itemId: 'o' }, kg: 4 },
      { key: 'x:soy', name: 'Soy', source: { sourceType: 'FEED_ITEM', itemId: 'soy' }, kg: 2 },
    ];
    const plan = toPlanOption({
      id: 'pl',
      name: 'Dry cow',
      lines: [
        { id: 'pl1', line_type: 'FEED_ITEM', feed_item_id: 'hay', kg_per_day: 8, name: 'Hay' },
        { id: 'pl2', line_type: 'PREPARED', concentration_id: 'c1', kg_per_day: 3, name: 'TMR' },
      ],
    });
    assert.ok(plan);
    assert.equal(plan.skippedLines, 1);
    const merged = mergePlanLines(current, planToLines(plan));
    assert.deepEqual(merged.map((l) => l.key), ['p:pl1', 'x:soy']);
  });
});

describe('isValidDay (T-20261216-galib-07)', () => {
  it('accepts only real calendar days', () => {
    assert.equal(isValidDay('2026-12-16'), true);
    assert.equal(isValidDay('2026-02-30'), false);
    assert.equal(isValidDay('2026-1-5'), false);
    assert.equal(isValidDay('2026-12-1'), false);
  });
});

describe('feedStatus (need met, not fed once)', () => {
  const cow = (over: Partial<FeedCow>): FeedCow => ({
    cattle_id: 'c',
    name: null,
    tag_number: 'T',
    confirmed_offered_kg: null,
    fit: null,
    program_conflict: false,
    planned_kg_by_line: {},
    ...over,
  });
  const need = { dm_kg: 20, cp_kg: 2, me_mj: 200 };

  it('is unfed with nothing confirmed, whatever the figures say', () => {
    assert.equal(feedStatus(cow({ requirement: need })).status, 'unfed');
    assert.equal(needsFeed(cow({})), true);
  });

  it('is partial when she was fed but still misses protein; the biggest gap is reported', () => {
    const r = feedStatus(cow({ confirmed_offered_kg: 5, requirement: need, remaining_requirement: { dm_kg: 2, cp_kg: 1, me_mj: 10 } }));
    assert.equal(r.status, 'partial');
    assert.deepEqual(r.shortfall, { nutrient: 'cp', amount: 1, share: 0.5 });
  });

  it('is met when the missing share is within the tolerance', () => {
    const r = feedStatus(cow({ confirmed_offered_kg: 5, requirement: need, remaining_requirement: { dm_kg: 0.5, cp_kg: 0.05, me_mj: 5 } }));
    assert.equal(r.status, 'met');
    assert.equal(r.shortfall, null);
  });

  it('counts a fed animal as met when the server gave no requirement (never claim a gap we cannot see)', () => {
    assert.equal(feedStatus(cow({ confirmed_offered_kg: 5 })).status, 'met');
    assert.equal(feedStatus(cow({ confirmed_offered_kg: 5, requirement: need, remaining_requirement: null })).status, 'met');
  });
});

describe('nutrientProgress (per-nutrient meters)', () => {
  const cow = (over: Partial<FeedCow>): FeedCow => ({
    cattle_id: 'c',
    name: null,
    tag_number: 'T',
    confirmed_offered_kg: null,
    fit: null,
    program_conflict: false,
    planned_kg_by_line: {},
    ...over,
  });
  const need = { dm_kg: 20, cp_kg: 2, me_mj: 200 };
  const by = (list: ReturnType<typeof nutrientProgress>, n: string) => list!.find((p) => p.nutrient === n)!;

  it('is null without a requirement, and for a fed animal the server gave no remaining figure for', () => {
    assert.equal(nutrientProgress(cow({})), null);
    assert.equal(nutrientProgress(cow({ confirmed_offered_kg: 5, requirement: need })), null);
  });

  it('shows an unfed animal with the whole need left and nothing covered', () => {
    const list = nutrientProgress(cow({ requirement: need }));
    assert.deepEqual(list!.map((p) => p.nutrient), ['dm', 'cp', 'me']);
    assert.deepEqual(by(list, 'dm'), { nutrient: 'dm', unit: 'kg', need: 20, fed: 0, left: 20, covered: 0, state: 'none' });
    assert.equal(by(list, 'me').unit, 'MJ');
  });

  it('reports 5 kg of dry matter still missing after a soybean-meal feeding: protein met, dry matter short', () => {
    const list = nutrientProgress(
      cow({
        confirmed_offered_kg: 5,
        requirement: need,
        remaining_requirement: { dm_kg: 15, cp_kg: 0, me_mj: 120 },
        confirmed_supply: { dm_kg: 5, cp_kg: 2.2, me_mj: 80, complete: true },
      }),
    );
    assert.deepEqual(by(list, 'dm'), { nutrient: 'dm', unit: 'kg', need: 20, fed: 5, left: 15, covered: 0.25, state: 'short' });
    assert.equal(by(list, 'cp').state, 'met');
    assert.equal(by(list, 'cp').covered, 1); // over-supply fills the meter, never beyond it
    assert.equal(by(list, 'me').left, 120);
  });

  it('derives what was fed from need minus left when the server sent no supply, and treats a gap inside the tolerance as met', () => {
    const list = nutrientProgress(cow({ confirmed_offered_kg: 5, requirement: need, remaining_requirement: { dm_kg: 0.5, cp_kg: 1, me_mj: 5 } }));
    assert.equal(by(list, 'dm').state, 'met');
    assert.equal(by(list, 'dm').fed, 19.5);
    assert.equal(by(list, 'cp').state, 'short');
    assert.equal(by(list, 'cp').covered, 0.5);
  });
});

describe('nutrientProgress with fat and fibre (five vitals)', () => {
  const cow = (over: Partial<FeedCow>): FeedCow => ({
    cattle_id: 'c',
    name: null,
    tag_number: 'T',
    confirmed_offered_kg: null,
    fit: null,
    program_conflict: false,
    planned_kg_by_line: {},
    ...over,
  });
  const need = { dm_kg: 20, cp_kg: 2, me_mj: 200, fat_kg: 1, ndf_kg: 6 };

  it('lists dry matter, protein, energy, fat and fibre in that order', () => {
    const list = nutrientProgress(cow({ requirement: need }));
    assert.deepEqual(list!.map((p) => p.nutrient), ['dm', 'cp', 'me', 'fat', 'ndf']);
  });

  it('computes fat and fibre left from the server supply, and flags an unmeasured one as no data', () => {
    const list = nutrientProgress(
      cow({
        confirmed_offered_kg: 5,
        requirement: need,
        remaining_requirement: { dm_kg: 15, cp_kg: 0, me_mj: 120, fat_kg: 0.4, ndf_kg: 6 },
        confirmed_supply: { dm_kg: 5, cp_kg: 2.2, me_mj: 80, fat_kg: 0.6, ndf_kg: 0, fat_measured: true, ndf_measured: false, complete: true },
      }),
    )!;
    const fat = list.find((p) => p.nutrient === 'fat')!;
    assert.deepEqual(fat, { nutrient: 'fat', unit: 'kg', need: 1, fed: 0.6, left: 0.4, covered: 0.6, state: 'short' });
    assert.equal(list.find((p) => p.nutrient === 'ndf')!.state, 'nodata'); // never "0 kg" for a figure nobody measured
  });

  it('an unfed animal is not "no data": nothing was fed, so the whole need is left', () => {
    const ndf = nutrientProgress(cow({ requirement: need }))!.find((p) => p.nutrient === 'ndf')!;
    assert.equal(ndf.state, 'none');
    assert.equal(ndf.left, 6);
  });
});

describe('detailGroups (the nutrition sheet)', () => {
  const history = {
    requirement: { dm_kg: 20, cp_kg: 2, me_mj: 200, fat_kg: 1, ndf_kg: 6, adf_kg: 4, tdn_kg: 12, calcium_kg: 0.5, phosphorus_kg: 0.3, rdp_pct: 60, rup_pct: 40 },
    measured: { ndf_kg: false },
    totals: { dm_kg: 5, cp_kg: 2.2, me_mj: 80, fat_kg: 0.6, ndf_kg: 0, adf_kg: 1, starch_kg: 0.8, tdn_kg: 4, calcium_kg: 0.2, phosphorus_kg: 0.1, rdp_kg: 1.3, rup_kg: 0.9 },
  };

  it('groups the twelve nutrients like the web profile table', () => {
    const groups = detailGroups(history)!;
    assert.deepEqual(groups.map((g) => g.key), ['dm', 'protein', 'energy', 'fibers', 'minerals']);
    assert.deepEqual(groups.find((g) => g.key === 'protein')!.rows.map((r) => r.key), ['cp', 'rdp', 'rup']);
    assert.deepEqual(groups.find((g) => g.key === 'energy')!.rows.map((r) => r.key), ['me', 'fat', 'starch', 'tdn']);
    assert.equal(groups.flatMap((g) => g.rows).length, 12);
  });

  it('turns the RDP / RUP shares of protein into kg targets, and gives starch no target', () => {
    const rows = detailGroups(history)!.flatMap((g) => g.rows);
    const by = (k: string) => rows.find((r) => r.key === k)!;
    assert.equal(by('rdp').need, 1.2); // 60 % of 2 kg CP
    assert.equal(by('rup').need, 0.8);
    assert.equal(by('starch').need, null);
    assert.equal(by('starch').left, null);
    assert.equal(by('calcium').left, 0.3);
    assert.equal(by('cp').state, 'met');
    assert.equal(by('ndf').state, 'nodata');
    assert.equal(by('dm').state, 'short');
  });

  it('is null when the payload has no totals', () => {
    assert.equal(detailGroups([]), null);
    assert.equal(detailGroups(null), null);
  });
});

describe('feedCalendarEntries', () => {
  it('draws the filled dot when no animal, or only some animals, were fed; nothing for complete, future or before the farm', () => {
    const out = feedCalendarEntries([
      { date: '2026-12-01', status: 'missing' },
      { date: '2026-12-02', status: 'partial' },
      { date: '2026-12-03', status: 'complete' },
      { date: '2026-12-04', status: 'future' },
      { date: '2026-12-05', status: 'before_farm' },
    ]);
    assert.deepEqual(
      out.map((d) => d.status),
      ['missing', 'missing', 'none', 'none', 'none'],
    );
  });
});
