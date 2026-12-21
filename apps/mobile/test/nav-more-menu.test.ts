import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BAR_TAB_KEYS, MORE_ITEMS, isMorePath, visibleMoreItems } from '../src/navigation/nav-config.ts';
import { messages } from '../src/i18n/messages.ts';

const keys = (granted: string[] | null) => visibleMoreItems(granted).map((i) => i.key);

test('bar shows exactly Home, Animal, Milk, Feeding', () => {
  assert.deepEqual([...BAR_TAB_KEYS], ['home', 'cattle', 'milk', 'feed']);
});

test('owner sees every More item in order', () => {
  assert.deepEqual(keys(['*']), ['inventory', 'purchasing', 'tasks', 'events', 'formulator', 'settings']);
});

test('More items follow permissions; Settings is always there', () => {
  assert.deepEqual(keys(['task.read']), ['tasks', 'settings']);
  assert.deepEqual(keys(['purchasing.read']), ['purchasing', 'settings']);
  assert.deepEqual(keys(['inventory.*', 'cattle.read']), ['inventory', 'events', 'settings']);
  assert.deepEqual(keys(['feed.read']), ['formulator', 'settings']); // Feeding is a bar tab; the Formulator is a More item
  assert.deepEqual(keys(null), ['settings']);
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
  assert.equal(isMorePath('/feed'), false);
  assert.equal(isMorePath('/more'), true);
  assert.equal(isMorePath('/milk'), false);
  assert.equal(isMorePath('/'), false);
});
