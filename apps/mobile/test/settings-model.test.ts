import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changedRules, defaultEdits, isAtDefault, parseRoleList, parseRules } from '../src/settings/settings-model.ts';

const rules = parseRules([
  { ruleKey: 'A', title: 'a', enabled: false, defaultOn: true, offsetDays: 40, defaultOffsetDays: 35 },
  { ruleKey: 'B', title: 'b', enabled: true, defaultOn: true, offsetDays: null, defaultOffsetDays: null },
]);

test('only changed rules are sent, and an offset equal to the default goes as null', () => {
  assert.deepEqual(changedRules(rules, {}), []);
  assert.deepEqual(changedRules(rules, { A: { offsetDays: 35 } }), [{ ruleKey: 'A', enabled: false, offsetDays: null }]);
  assert.deepEqual(changedRules(rules, { A: { offsetDays: 50 } }), [{ ruleKey: 'A', enabled: false, offsetDays: 50 }]);
});

test('reset puts every rule back to its default', () => {
  assert.equal(isAtDefault(rules, {}), false);
  assert.equal(isAtDefault(rules, defaultEdits(rules)), true);
  assert.deepEqual(changedRules(rules, defaultEdits(rules)), [{ ruleKey: 'A', enabled: true, offsetDays: null }]);
});

test('role grants come from the expanded matrix, dotted actions included', () => {
  const list = parseRoleList({
    roles: [{ id: 'r', name: 'Night', is_system: false, editable: true, matrix: { milk: { read: true, log: false, 'quality.read': true } } }],
    catalogue: [{ resource: 'milk', actions: ['read', 'log', 'quality.read'] }],
    templates: [{ base: 'worker', permission_keys: ['milk.log'] }, { base: 'nope', permission_keys: [] }],
  });
  assert.deepEqual(list?.roles[0]?.keys, ['milk.read', 'milk.quality.read']);
  assert.deepEqual(list?.templates, [{ base: 'worker', keys: ['milk.log'] }]);
  assert.equal(parseRoleList(null), null);
});
