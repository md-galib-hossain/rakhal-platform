import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_TASK_FILTERS,
  activeTaskFilterCount,
  buildCreateTaskPayload,
  buildTaskQuery,
  dueAtFromDate,
  emptyCreateValues,
  parseTasksPage,
  parseTaskHighlights,
  parseTeamMembers,
  taskCowSummary,
  taskDateRange,
  validateCreateTask,
  type CreateTaskValues,
} from '../src/tasks/tasks-model.ts';
import { messages } from '../src/i18n/messages.ts';

// A fixed local moment: Friday 18 Dec 2026, 15:30 local time.
const NOW = new Date(2026, 11, 18, 15, 30, 0);

test('buildTaskQuery: All tab = open statuses, oldest due first, page size 20', () => {
  const q = buildTaskQuery('all', '', EMPTY_TASK_FILTERS, null, NOW);
  assert.deepEqual(q, { limit: '20', sortOrder: 'asc', status: 'PENDING,IN_PROGRESS,BLOCKED' });
});

test('buildTaskQuery: Mine / Overdue / Blocked tabs use the server `filter` view', () => {
  for (const [tab, filter] of [['mine', 'my_tasks'], ['overdue', 'overdue'], ['blocked', 'blocked']] as const) {
    const q = buildTaskQuery(tab, '', EMPTY_TASK_FILTERS, null, NOW);
    assert.equal(q.filter, filter);
    assert.equal(q.status, undefined);
    assert.equal(q.sortOrder, 'asc');
  }
});

test('buildTaskQuery: Done tab = completed + cancelled, newest first, no `filter`', () => {
  const q = buildTaskQuery('done', '', EMPTY_TASK_FILTERS, null, NOW);
  assert.equal(q.status, 'COMPLETED,CANCELLED');
  assert.equal(q.sortOrder, 'desc');
  assert.equal(q.filter, undefined);
});

test('buildTaskQuery: trims search, passes category/priority/cursor, omits empty values', () => {
  const q = buildTaskQuery(
    'all',
    '  tsk-001 ',
    { datePreset: 'all', category: 'HEALTHCARE', priority: 'HIGH' },
    'cur-1',
    NOW,
  );
  assert.equal(q.search, 'tsk-001');
  assert.equal(q.category, 'HEALTHCARE');
  assert.equal(q.priority, 'HIGH');
  assert.equal(q.cursor, 'cur-1');
  assert.equal(q.dueFrom, undefined);
  const plain = buildTaskQuery('all', '   ', EMPTY_TASK_FILTERS, null, NOW);
  assert.equal(plain.search, undefined);
  assert.equal(plain.cursor, undefined);
});

test('taskDateRange: local-day boundaries, inclusive start and exclusive end', () => {
  assert.equal(taskDateRange('all', NOW), null);
  const today = taskDateRange('today', NOW)!;
  assert.equal(today.dueFrom, new Date(2026, 11, 18).toISOString());
  assert.equal(today.dueTo, new Date(2026, 11, 19).toISOString());
  const tomorrow = taskDateRange('tomorrow', NOW)!;
  assert.equal(tomorrow.dueFrom, new Date(2026, 11, 19).toISOString());
  assert.equal(tomorrow.dueTo, new Date(2026, 11, 20).toISOString());
  const next7 = taskDateRange('next7', NOW)!;
  assert.equal(next7.dueFrom, new Date(2026, 11, 18).toISOString());
  assert.equal(next7.dueTo, new Date(2026, 11, 25).toISOString());
  const month = taskDateRange('month', NOW)!;
  assert.equal(month.dueFrom, new Date(2026, 11, 1).toISOString());
  assert.equal(month.dueTo, new Date(2027, 0, 1).toISOString());
});

test('buildTaskQuery: a date preset adds dueFrom and dueTo', () => {
  const q = buildTaskQuery('all', '', { ...EMPTY_TASK_FILTERS, datePreset: 'today' }, null, NOW);
  assert.equal(q.dueFrom, new Date(2026, 11, 18).toISOString());
  assert.equal(q.dueTo, new Date(2026, 11, 19).toISOString());
});

test('activeTaskFilterCount counts each non-default filter', () => {
  assert.equal(activeTaskFilterCount(EMPTY_TASK_FILTERS), 0);
  assert.equal(activeTaskFilterCount({ datePreset: 'today', category: 'FEEDING', priority: 'LOW' }), 3);
});

test('parseTasksPage: rows, cursor, hasMore and first-page highlights', () => {
  const page = parseTasksPage(
    [
      { id: 't1', reference: 'TSK-001', name: 'Check heifer', category: 'HEALTHCARE', priority: 'HIGH', status: 'PENDING', displayStatus: 'overdue', dueAt: '2026-12-17T03:00:00.000Z' },
      { id: '', name: 'bad row' },
    ],
    {
      endCursor: 'abc',
      hasNextPage: true,
      highlights: { dueToday: 3, overdue: 2, blocked: 1, lateCompletionRatePct: 12.5 },
    },
  );
  assert.equal(page.items.length, 1);
  assert.equal(page.items[0]!.displayStatus, 'overdue');
  assert.equal(page.nextCursor, 'abc');
  assert.equal(page.hasMore, true);
  assert.deepEqual(page.highlights, { dueToday: 3, overdue: 2, blocked: 1, lateCompletionRatePct: 12.5 });
});

test('parseTasksPage: no cursor = no more pages; later pages carry no highlights', () => {
  const page = parseTasksPage([], { endCursor: null, hasNextPage: true });
  assert.equal(page.hasMore, false);
  assert.equal(page.nextCursor, null);
  assert.equal(page.highlights, null);
});

test('parseTaskHighlights rejects a partial block instead of inventing zeros', () => {
  assert.equal(parseTaskHighlights({ highlights: { dueToday: 1 } }), null);
  assert.equal(parseTaskHighlights({}), null);
  assert.equal(parseTaskHighlights(null), null);
});

test('taskCowSummary: single cow, several cows (+N), none', () => {
  const cow = (id: string, tagNumber: string, name: string | null) => ({ id, tagNumber, name });
  assert.equal(taskCowSummary({ relatedCattle: cow('1', 'A-101', 'Lakshmi'), cattleTags: [] }), 'A-101 — Lakshmi');
  assert.equal(taskCowSummary({ relatedCattle: null, cattleTags: [cow('1', 'A-101', null)] }), 'A-101');
  assert.equal(
    taskCowSummary({ relatedCattle: null, cattleTags: [cow('1', 'A-101', 'Lakshmi'), cow('2', 'A-102', null), cow('3', 'A-103', null)] }),
    'A-101 — Lakshmi +2',
  );
  assert.equal(taskCowSummary({ relatedCattle: null, cattleTags: [] }), null);
});

function values(patch: Partial<CreateTaskValues> = {}): CreateTaskValues {
  return { ...emptyCreateValues('2026-12-20'), name: 'Vaccinate calves', ...patch };
}

test('validateCreateTask: name and due date are required, name length is capped', () => {
  assert.deepEqual(validateCreateTask(values()), {});
  assert.equal(validateCreateTask(values({ name: '   ' })).name, 'tasks.create.nameRequired');
  assert.equal(validateCreateTask(values({ name: 'x'.repeat(121) })).name, 'tasks.create.nameTooLong');
  assert.equal(validateCreateTask(values({ dueDate: '' })).dueDate, 'tasks.create.dueRequired');
  assert.equal(validateCreateTask(values({ dueDate: '20/12/2026' })).dueDate, 'tasks.create.dueRequired');
});

test('dueAtFromDate: 09:00 local on the picked day', () => {
  assert.equal(dueAtFromDate('2026-12-20'), new Date(2026, 11, 20, 9, 0, 0).toISOString());
});

test('buildCreateTaskPayload: minimal body has no farmId and no empty optionals', () => {
  const body = buildCreateTaskPayload(values());
  assert.deepEqual(body, {
    name: 'Vaccinate calves',
    category: 'GENERAL',
    priority: 'MEDIUM',
    dueAt: new Date(2026, 11, 20, 9, 0, 0).toISOString(),
  });
  assert.equal('farmId' in body, false);
});

test('buildCreateTaskPayload: one cow = relatedCattleId, several = cattleIds (never both)', () => {
  const one = buildCreateTaskPayload(values({ cattleIds: ['c1'] }));
  assert.equal(one.relatedCattleId, 'c1');
  assert.equal(one.cattleIds, undefined);
  const many = buildCreateTaskPayload(values({ cattleIds: ['c1', 'c2'] }));
  assert.deepEqual(many.cattleIds, ['c1', 'c2']);
  assert.equal(many.relatedCattleId, undefined);
});

test('buildCreateTaskPayload: details, assignee and repeat are sent only when set', () => {
  const body = buildCreateTaskPayload(
    values({ details: '  at dawn ', assignedToId: 'u1', recurrence: 'WEEKLY', category: 'HEALTHCARE', priority: 'HIGH' }),
  );
  assert.equal(body.details, 'at dawn');
  assert.equal(body.assignedToId, 'u1');
  assert.equal(body.recurring, true);
  assert.equal(body.recurrenceType, 'WEEKLY');
  assert.equal(body.category, 'HEALTHCARE');
  assert.equal(body.priority, 'HIGH');
  const none = buildCreateTaskPayload(values({ recurrence: 'NONE' }));
  assert.equal(none.recurring, undefined);
  assert.equal(none.recurrenceType, undefined);
});

test('parseTeamMembers keeps active members with a name and drops the rest', () => {
  const list = parseTeamMembers({
    members: [
      { id: 'u1', name: ' Karim ', status: 'active' },
      { id: 'u2', name: 'Pending Person', status: 'pending' },
      { id: 'u3', name: '   ', status: 'active' },
      { id: 'u4', status: 'active' },
      { id: 'u5', name: 'Rina' },
    ],
  });
  assert.deepEqual(list, [
    { id: 'u1', name: 'Karim' },
    { id: 'u5', name: 'Rina' },
  ]);
  assert.deepEqual(parseTeamMembers(null), []);
});

test('every empty-state message the screen builds from a tab name exists in Bangla and English', () => {
  for (const tab of ['all', 'mine', 'overdue', 'blocked', 'done']) {
    for (const part of ['title', 'message']) {
      const key = `tasks.empty.${tab}.${part}`;
      assert.ok(key in messages.en, `en missing ${key}`);
      assert.ok(key in messages.bn, `bn missing ${key}`);
    }
  }
});
