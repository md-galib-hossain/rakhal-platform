/** Help & feedback, pure part: parsing, timeline, draft rules and the notification link. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draftErrors, EMPTY_DRAFT, parseTicketDetail, parseTicketPage, timeline } from '../src/support/support-model.ts';
import { allowedTarget, resolvePushTarget, supportTicketId, targetHref } from '../src/notifications/push-model.ts';

const row = {
  id: 'f1',
  ticket_code: 'T-7K4M2X',
  category: 'BUG',
  message: 'Milk will not save',
  status: 'OPEN',
  resolved_at: null,
  created_at: '2026-12-30T04:00:00.000Z',
  updated_at: '2026-12-30T04:00:00.000Z',
};

test('parseTicketPage reads rows and the cursor, and drops rows without an id or code', () => {
  const page = parseTicketPage([row, { id: 'x' }], { hasNextPage: true, endCursor: 'c2' });
  assert.deepEqual(page.items.map((i) => i.code), ['T-7K4M2X']);
  assert.equal(page.hasMore, true);
  assert.equal(page.nextCursor, 'c2');
});

test('parseTicketDetail: full screenshot url first, thumb as fallback, none as null', () => {
  const shot = { asset_id: 'a', thumb_url: 'https://t', full_url: null, width: 400, height: 800, expires_at: 'x' };
  assert.deepEqual(parseTicketDetail({ ...row, screenshot: shot, updates: [] })?.screenshot, { url: 'https://t', width: 400, height: 800 });
  assert.equal(parseTicketDetail({ ...row, screenshot: null, updates: [] })?.screenshot, null);
});

test('timeline: received from created_at, then what happened, then the steps still ahead', () => {
  const at = '2026-12-31T04:00:00.000Z';
  const open = parseTicketDetail({ ...row, updates: [] })!;
  assert.deepEqual(timeline(open).map((s) => [s.labelKey, s.at !== null]), [
    ['support.step.received', true],
    ['support.status.inReview', false],
    ['support.status.resolved', false],
  ]);
  const closed = parseTicketDetail({
    ...row,
    status: 'CLOSED',
    updates: [
      { status: 'OPEN', message: 'Which phone?', created_at: at },
      { status: 'IN_REVIEW', message: null, created_at: at },
      { status: 'CLOSED', message: 'Fixed', created_at: at },
    ],
  })!;
  assert.deepEqual(timeline(closed).map((s) => [s.labelKey, s.reply]), [
    ['support.step.received', null],
    ['support.step.reply', 'Which phone?'],
    ['support.status.inReview', null],
    ['support.status.closed', 'Fixed'],
  ]);
});

test('draftErrors: a category and 3..2000 characters, spaces not counted at the ends', () => {
  assert.deepEqual(Object.keys(draftErrors(EMPTY_DRAFT)), ['category', 'message']);
  assert.deepEqual(Object.keys(draftErrors({ category: 'BUG', message: '  ab  ', screenshot: null })), ['message']);
  assert.deepEqual(draftErrors({ category: 'BUG', message: 'abc', screenshot: null }), {});
  assert.deepEqual(Object.keys(draftErrors({ category: 'BUG', message: 'a'.repeat(2001), screenshot: null })), ['message']);
});

test('a /support?ticket= link opens that ticket for any member', () => {
  assert.equal(supportTicketId('/support?ticket=f%201'), 'f 1');
  assert.equal(supportTicketId('/support'), null);
  assert.equal(supportTicketId('/support?ticket='), null);
  assert.equal(supportTicketId('/support?ticket=%E0%A4%A'), null);
  assert.equal(supportTicketId(null), null);
  const target = resolvePushTarget({ link: '/support?ticket=f1', eventKey: 'support_ticket_updated' });
  assert.deepEqual(target, { kind: 'support', id: 'f1' });
  assert.deepEqual(allowedTarget(target, []), target);
  assert.equal(targetHref(target), '/support?ticket=f1');
});
