import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildConfirmEntries,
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
