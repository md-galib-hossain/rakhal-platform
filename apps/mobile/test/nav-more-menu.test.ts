import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BAR_TAB_KEYS, MORE_GROUPS, MORE_ITEMS, isMorePath, visibleMoreGroups, visibleMoreItems } from '../src/navigation/nav-config.ts';
import { messages } from '../src/i18n/messages.ts';

const keys = (granted: string[] | null) => visibleMoreItems(granted).map((i) => i.key);

test('bar shows exactly Home, Animal, Milk, Feeding', () => {
  assert.deepEqual([...BAR_TAB_KEYS], ['home', 'cattle', 'milk', 'feed']);
});

test('owner sees every More item in order', () => {
  assert.deepEqual(keys(['*']), ['farmProfile', 'events', 'reproduction', 'health', 'tasks', 'formulator', 'scoreboard', 'purchasing', 'sales', 'finance', 'reports', 'inventory', 'activity', 'subscription', 'support', 'settings']);
});

test('More items follow permissions; Help & feedback and Settings are always there', () => {
  assert.deepEqual(keys(['task.read']), ['tasks', 'support', 'settings']);
  assert.deepEqual(keys(['healthcare.read']), ['health', 'support', 'settings']);
  assert.deepEqual(keys(['purchasing.read']), ['purchasing', 'support', 'settings']);
  assert.deepEqual(keys(['sales.read']), ['sales', 'support', 'settings']);
  assert.deepEqual(keys(['finance.read']), ['finance', 'support', 'settings']);
  assert.deepEqual(keys(['inventory.*', 'cattle.read']), ['events', 'inventory', 'support', 'settings']);
  assert.deepEqual(keys(['feed.read']), ['formulator', 'support', 'settings']); // Feeding is a bar tab; the Formulator is a More item
  assert.deepEqual(keys(null), ['support', 'settings']);
});

test('every More item has a label in both languages and a unique href', () => {
  assert.equal(new Set(MORE_ITEMS.map((i) => i.href)).size, MORE_ITEMS.length);
  for (const item of MORE_ITEMS) {
    assert.ok(messages.en[item.labelKey], `en ${item.key}`);
    assert.ok(messages.bn[item.labelKey], `bn ${item.key}`);
  }
});

test('isMorePath marks the screens reached through More', () => {
  assert.equal(isMorePath('/inventory'), true);
  assert.equal(isMorePath('/tasks'), true);
  assert.equal(isMorePath('/events'), true);
  assert.equal(isMorePath('/health'), true);
  assert.equal(isMorePath('/feed'), false);
  assert.equal(isMorePath('/more'), true);
  assert.equal(isMorePath('/milk'), false);
  assert.equal(isMorePath('/'), false);
});

test('areas group items: Purchasing, Sales and Inventory share Business; empty areas are dropped', () => {
  const shape = (granted: string[] | null) => visibleMoreGroups(granted).map((g) => [g.key, g.items.map((i) => i.key)]);
  assert.deepEqual(shape(['*']), [
    ['farm', ['farmProfile', 'events', 'reproduction', 'health', 'tasks', 'formulator', 'scoreboard']],
    ['business', ['purchasing', 'sales', 'finance', 'reports', 'inventory']],
    ['app', ['activity', 'subscription', 'support', 'settings']],
  ]);
  assert.deepEqual(shape(['purchasing.read']), [
    ['business', ['purchasing']],
    ['app', ['support', 'settings']],
  ]);
  assert.deepEqual(shape(null), [['app', ['support', 'settings']]]);
});

test('every item belongs to a defined area and every area has labels in both languages', () => {
  const keys = new Set(MORE_GROUPS.map((g) => g.key));
  for (const item of MORE_ITEMS) assert.ok(keys.has(item.group), item.key);
  for (const g of MORE_GROUPS) {
    assert.ok(messages.en[g.labelKey], `en ${g.key}`);
    assert.ok(messages.bn[g.labelKey], `bn ${g.key}`);
  }
});
