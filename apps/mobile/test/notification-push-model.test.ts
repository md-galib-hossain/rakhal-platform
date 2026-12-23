/**
 * Push, pure part (WP12b): tap routing, registration body and key, status text, rationale rule.
 * The payload shape mirrors apps/api `FcmPushProvider` (`data: { link, eventKey, category, priority }`, all strings).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  actionFor,
  allowedTarget,
  deviceBody,
  isNetworkFailure,
  parsePushData,
  registrationKey,
  resolvePushTarget,
  responseKey,
  shouldShowRationale,
  statusKey,
  targetHref,
  type PushState,
} from '../src/notifications/push-model.ts';
import { en, bn } from '../src/i18n/messages.ts';

const data = (over: Record<string, string>) => ({ link: '', eventKey: 'k', category: 'task', priority: 'high', ...over });

test('parsePushData: strings only, missing or odd input never throws', () => {
  assert.deepEqual(parsePushData(undefined), { link: '', eventKey: '', category: '', priority: '', animalId: null });
  assert.deepEqual(parsePushData({ link: 5, eventKey: null }), { link: '', eventKey: '', category: '', priority: '', animalId: null });
  assert.equal(parsePushData({ link: '  /tasks ' }).link, '/tasks');
  assert.equal(parsePushData({ category: 'TASK' }).category, 'task');
  assert.equal(parsePushData({ animal_id: 'a1' }).animalId, 'a1');
});

test('resolvePushTarget: tasks, cattle by link or data, everything else the inbox', () => {
  assert.deepEqual(resolvePushTarget(data({ link: '/tasks' })), { kind: 'tasks' });
  assert.deepEqual(resolvePushTarget(data({ link: '/tasks?filter=overdue' })), { kind: 'tasks' });
  assert.deepEqual(resolvePushTarget(data({ link: '', category: 'task' })), { kind: 'tasks' });
  assert.deepEqual(resolvePushTarget(data({ link: '/animals/c-1' })), { kind: 'cattle', id: 'c-1' });
  assert.deepEqual(resolvePushTarget(data({ link: '/animals?view=c%2D2' })), { kind: 'cattle', id: 'c-2' });
  assert.deepEqual(resolvePushTarget(data({ link: '/cattle/c-3?tab=health' })), { kind: 'cattle', id: 'c-3' });
  assert.deepEqual(resolvePushTarget({ ...data({ link: '/tasks' }), animalId: 'c-9' }), { kind: 'cattle', id: 'c-9' });
  // links the app has no screen for, and the overdue-nag list link that names a rule, not an animal
  assert.deepEqual(resolvePushTarget(data({ link: '/finance/receivables', category: 'financial' })), { kind: 'inbox' });
  assert.deepEqual(resolvePushTarget(data({ link: '/animals?due=vaccination', category: 'health' })), { kind: 'inbox' });
  assert.deepEqual(resolvePushTarget(data({ link: '/tasksomething' })), { kind: 'inbox' });
  assert.deepEqual(resolvePushTarget(data({ link: '/animals/%E0%A4%A' })), { kind: 'inbox' });
  assert.deepEqual(resolvePushTarget(null), { kind: 'inbox' });
});

test('allowedTarget: a missing permission falls back to the inbox', () => {
  assert.deepEqual(allowedTarget({ kind: 'tasks' }, ['task.read']), { kind: 'tasks' });
  assert.deepEqual(allowedTarget({ kind: 'tasks' }, ['cattle.read']), { kind: 'inbox' });
  assert.deepEqual(allowedTarget({ kind: 'cattle', id: 'c' }, ['*']), { kind: 'cattle', id: 'c' });
  assert.deepEqual(allowedTarget({ kind: 'cattle', id: 'c' }, ['cattle.*']), { kind: 'cattle', id: 'c' });
  assert.deepEqual(allowedTarget({ kind: 'cattle', id: 'c' }, null), { kind: 'inbox' });
  assert.deepEqual(allowedTarget({ kind: 'inbox' }, []), { kind: 'inbox' });
});

test('targetHref: tab, encoded cattle path, null for the inbox sheet', () => {
  assert.equal(targetHref({ kind: 'tasks' }), '/tasks');
  assert.equal(targetHref({ kind: 'cattle', id: 'a b/c' }), '/cattle/a%20b%2Fc');
  assert.equal(targetHref({ kind: 'inbox' }), null);
});

test('deviceBody: the RegisterDeviceDto shape, token length 10..4096', () => {
  assert.deepEqual(deviceBody('  fcm-token-0123456789 '), { token: 'fcm-token-0123456789', platform: 'android', provider: 'fcm' });
  assert.equal(deviceBody('short'), null);
  assert.equal(deviceBody('x'.repeat(4097)), null);
  assert.notEqual(deviceBody('x'.repeat(4096)), null);
});

test('registrationKey changes with user, farm and token (each needs a new register call)', () => {
  const base = registrationKey('u1', 'f1', 't1');
  assert.equal(base, registrationKey('u1', 'f1', 't1'));
  assert.notEqual(base, registrationKey('u2', 'f1', 't1'));
  assert.notEqual(base, registrationKey('u1', 'f2', 't1'));
  assert.notEqual(base, registrationKey('u1', 'f1', 't2'));
});

test('isNetworkFailure: no network is retried later, a server refusal is an error', () => {
  const net = new Error('Network request failed');
  net.name = 'NetworkError';
  assert.equal(isNetworkFailure(net), true);
  assert.equal(isNetworkFailure(Object.assign(new Error('Network down'), { status: 503 })), false);
  assert.equal(isNetworkFailure(Object.assign(new Error('nope'), { status: 400 })), false);
  assert.equal(isNetworkFailure(new Error('boom')), false);
  assert.equal(isNetworkFailure(null), false);
});

test('shouldShowRationale: only once, only when supported, signed in and never asked', () => {
  const ok = { supported: true, signedIn: true, permission: 'undetermined' as const, alreadyPrompted: false };
  assert.equal(shouldShowRationale(ok), true);
  assert.equal(shouldShowRationale({ ...ok, alreadyPrompted: true }), false);
  assert.equal(shouldShowRationale({ ...ok, permission: 'granted' }), false);
  assert.equal(shouldShowRationale({ ...ok, permission: 'denied' }), false);
  assert.equal(shouldShowRationale({ ...ok, permission: null }), false);
  assert.equal(shouldShowRationale({ ...ok, supported: false }), false);
  assert.equal(shouldShowRationale({ ...ok, signedIn: false }), false);
});

test('every state has a message in both languages and the right button', () => {
  const states: [PushState, string, 'enable' | 'openSettings' | 'retry' | null][] = [
    [{ kind: 'registered' }, 'push.status.registered', null],
    [{ kind: 'registering' }, 'push.status.registering', null],
    [{ kind: 'off' }, 'push.status.off', 'enable'],
    [{ kind: 'denied', canAskAgain: true }, 'push.status.denied', 'enable'],
    [{ kind: 'denied', canAskAgain: false }, 'push.status.deniedSettings', 'openSettings'],
    [{ kind: 'offline' }, 'push.status.offline', 'retry'],
    [{ kind: 'error' }, 'push.status.error', 'retry'],
    [{ kind: 'unsupported', reason: 'expo-go' }, 'push.status.expoGo', null],
    [{ kind: 'unsupported', reason: 'ios' }, 'push.status.ios', null],
    [{ kind: 'unsupported', reason: 'web' }, 'push.status.web', null],
  ];
  for (const [state, key, action] of states) {
    assert.equal(statusKey(state), key);
    assert.equal(actionFor(state), action);
    assert.ok((en as Record<string, string>)[key]?.length, `en ${key}`);
    assert.ok((bn as Record<string, string>)[key]?.length, `bn ${key}`);
  }
});

test('responseKey separates two taps on the same notification with different actions', () => {
  assert.notEqual(responseKey('n1', 'default'), responseKey('n1', 'other'));
  assert.equal(responseKey('n1', 'default'), responseKey('n1', 'default'));
});
