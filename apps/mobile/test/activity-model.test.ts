import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  activityQuery,
  detailParts,
  groupByDay,
  parseActivityPage,
  parseChain,
  searchEntries,
  toActivityEntry,
} from '../src/activity/activity-model.ts';

const row = (over: Record<string, unknown> = {}) => ({
  id: 'a1',
  timestamp: '2026-12-20T19:30:00.000Z',
  module: 'FINANCE',
  eventTitle: 'Expense recorded',
  actionDetails: 'Paid [Rahim] for [Feed].',
  aqrImpact: null,
  financialImpact: '-1200.50',
  actor: { id: 'u1', name: 'Karim' },
  actorType: 'user',
  relatedCattleId: null,
  ...over,
});

test('parses a row: string money, system actor, unknown module, bad rows dropped', () => {
  const page = parseActivityPage(
    [row(), row({ id: 'a2', actorType: 'system', actor: { id: null, name: 'System' }, module: 'NEW' }), row({ id: '' })],
    { endCursor: 'c2', hasNextPage: true },
  );
  assert.equal(page.items.length, 2);
  assert.equal(page.items[0]?.financialImpact, -1200.5);
  assert.equal(page.items[0]?.actorName, 'Karim');
  assert.equal(page.items[1]?.actorName, null);
  assert.equal(page.items[1]?.module, 'GENERAL');
  assert.deepEqual([page.nextCursor, page.hasMore], ['c2', true]);
  assert.equal(toActivityEntry(row({ timestamp: 'nope' })), null);
});

test('the day filter covers the Dhaka day; ALL sends no module', () => {
  const q = activityQuery('ALL', '2026-12-21', null);
  assert.equal(q.module, null);
  assert.equal(Date.parse(q.from as string), Date.parse('2026-12-20T18:00:00.000Z'));
  assert.equal(Date.parse(q.to as string), Date.parse('2026-12-21T17:59:59.999Z'));
  assert.equal(activityQuery('BREEDING', null, 'c').from, null);
  assert.equal(activityQuery('BREEDING', null, 'c').module, 'BREEDING');
});

test('groups by farm day, not UTC day', () => {
  const items = parseActivityPage(
    [
      row({ id: 'a', timestamp: '2026-12-20T19:30:00.000Z' }), // 01:30 on the 21st in Dhaka
      row({ id: 'b', timestamp: '2026-12-20T17:00:00.000Z' }), // 23:00 on the 20th
    ],
    null,
  ).items;
  assert.deepEqual(
    groupByDay(items).map((g) => [g.day, g.entries.length]),
    [
      ['2026-12-21', 1],
      ['2026-12-20', 1],
    ],
  );
});

test('bracket tokens, search and the chain result', () => {
  assert.deepEqual(detailParts('Paid [Rahim] now'), [
    { text: 'Paid ', token: false },
    { text: 'Rahim', token: true },
    { text: ' now', token: false },
  ]);
  const items = parseActivityPage([row()], null).items;
  assert.equal(searchEntries(items, ' RAHIM ').length, 1);
  assert.equal(searchEntries(items, 'milk').length, 0);
  assert.deepEqual(parseChain({ valid: false, entries: 3, brokenAt: 'x' }), { valid: false, entries: 3 });
  assert.equal(parseChain({}), null);
});
