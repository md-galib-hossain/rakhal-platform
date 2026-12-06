import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ANIMAL_EVENT_TYPES,
  EVENT_CATALOGUE_ITEMS,
  EVENT_GROUPS_ORDER,
  PICKER_STATUS_FILTERS,
  PICKER_STATUS_LABEL_KEYS,
  defaultStatusFilterForEvent,
  farmEventToTimelineItem,
  filterPickerAnimals,
  parseFarmEventItem,
  parseFarmEventsPage,
  parsePickerGroups,
  parsePickerSheds,
  permittedEventsByGroup,
  toCattleDetailForEvent,
} from '../src/events/events-model.ts';
import type { CattleListItem } from '../src/cattle/cattle-model.ts';
import { messages } from '../src/i18n/messages.ts';

function makeCow(overrides: Partial<CattleListItem> = {}): CattleListItem {
  return {
    id: 'c1',
    tagNumber: 'BD-001',
    name: 'Lali',
    gender: 'FEMALE',
    herdStatus: 'ACTIVE',
    shedId: 's1',
    shedName: 'Shed A',
    productionStatus: 'MILKING',
    healthStatus: 'HEALTHY',
    animalCategory: 'COW',
    reproductiveStatus: 'OPEN',
    dateOfBirth: '2021-05-10',
    breedName: 'Holstein',
    aqrScore: 84,
    lastWeightKg: 410,
    lactationStage: 'EARLY',
    groupIds: ['g1'],
    nextEvent: null,
    updatedAt: null,
    ...overrides,
  };
}

test('EVENT_CATALOGUE_ITEMS covers all 24 AnimalEventTypes with valid i18n keys in en and bn', () => {
  assert.equal(ANIMAL_EVENT_TYPES.length, 24);
  assert.equal(EVENT_CATALOGUE_ITEMS.length, 24);
  const catalogueTypes = new Set(EVENT_CATALOGUE_ITEMS.map((item) => item.type));
  for (const type of ANIMAL_EVENT_TYPES) {
    assert.ok(catalogueTypes.has(type), `missing type ${type}`);
  }
  for (const item of EVENT_CATALOGUE_ITEMS) {
    assert.ok(messages.en[item.labelKey], `missing en key ${item.labelKey}`);
    assert.ok(messages.bn[item.labelKey], `missing bn key ${item.labelKey}`);
  }
});

test('permittedEventsByGroup groups all 24 types for owner (*) and filters by role permissions', () => {
  const allSections = permittedEventsByGroup(['*']);
  assert.deepEqual(
    allSections.map((s) => s.group),
    [...EVENT_GROUPS_ORDER],
  );
  const totalCount = allSections.reduce((sum, s) => sum + s.items.length, 0);
  assert.equal(totalCount, 24);

  const partial = permittedEventsByGroup(['healthcare.report-sickness', 'cattle.bcs']);
  assert.deepEqual(
    partial.map((s) => s.group),
    ['HEALTH', 'GROWTH'],
  );
  assert.deepEqual(
    partial[0]?.items.map((i) => i.type),
    ['ILLNESS'],
  );
  assert.deepEqual(
    partial[1]?.items.map((i) => i.type),
    ['BCS'],
  );

  assert.deepEqual(permittedEventsByGroup([]), []);
  assert.deepEqual(permittedEventsByGroup(null), []);
});

test('filterPickerAnimals filters by search, shedId, and groupId', () => {
  const cows = [
    makeCow({ id: 'c1', tagNumber: 'BD-001', name: 'Lali', shedId: 's1', groupIds: ['g1'] }),
    makeCow({ id: 'c2', tagNumber: 'BD-002', name: 'Kalo', shedId: 's2', groupIds: ['g2'] }),
    makeCow({ id: 'c3', tagNumber: 'BD-103', name: 'Shada', shedId: 's1', groupIds: ['g1', 'g2'] }),
  ];

  assert.equal(filterPickerAnimals(cows, {}).length, 3);
  assert.deepEqual(
    filterPickerAnimals(cows, { search: 'lali' }).map((c) => c.id),
    ['c1'],
  );
  assert.deepEqual(
    filterPickerAnimals(cows, { search: '103' }).map((c) => c.id),
    ['c3'],
  );
  assert.deepEqual(
    filterPickerAnimals(cows, { shedId: 's1' }).map((c) => c.id),
    ['c1', 'c3'],
  );
  assert.deepEqual(
    filterPickerAnimals(cows, { groupId: 'g2' }).map((c) => c.id),
    ['c2', 'c3'],
  );
  assert.deepEqual(
    filterPickerAnimals(cows, { shedId: 's1', groupId: 'g2' }).map((c) => c.id),
    ['c3'],
  );
});

test('parsePickerSheds and parsePickerGroups extract valid id/name rows', () => {
  assert.deepEqual(
    parsePickerSheds([
      { id: 's1', name: 'North Shed' },
      { id: '', name: 'Bad' },
      { id: 's2', name: '  ' },
    ]),
    [{ id: 's1', name: 'North Shed' }],
  );
  assert.deepEqual(
    parsePickerGroups([{ id: 'g1', name: 'Milking Herd' }]),
    [{ id: 'g1', name: 'Milking Herd' }],
  );
});

test('parseFarmEventsPage parses API paginated response and handles empty/malformed payloads', () => {
  const page = parseFarmEventsPage({
    data: [
      {
        id: 'ev-1',
        cattleId: 'c1',
        cattle: { id: 'c1', tagNumber: 'BD-001', name: 'Lali', shedName: 'Shed A' },
        type: 'VACCINATION',
        group: 'HEALTH',
        eventAt: '2026-12-01T10:00:00.000Z',
        status: 'ACTIVE',
        notes: 'FMD booster',
        batchId: null,
        createdBy: { id: 'u1', name: 'Rahim' },
      },
      { id: '', cattleId: 'c2' }, // invalid row ignored
    ],
    meta: { nextCursor: 'cur-2', hasMore: true },
  });

  assert.equal(page.items.length, 1);
  assert.equal(page.items[0]?.cattleTag, 'BD-001');
  assert.equal(page.items[0]?.cattleName, 'Lali');
  assert.equal(page.items[0]?.shedName, 'Shed A');
  assert.equal(page.items[0]?.type, 'VACCINATION');
  assert.equal(page.nextCursor, 'cur-2');
  assert.equal(page.hasMore, true);

  const empty = parseFarmEventsPage(null);
  assert.deepEqual(empty, { items: [], nextCursor: null, hasMore: false });
});

test('parseFarmEventsPage parses the REAL flat-array res.data + sibling res.meta (empty-History regression)', () => {
  // The API client unwraps { success, data, meta } into res.data (an ARRAY) and
  // res.meta (a sibling). Previously an array was rejected -> empty History.
  const row = {
    id: 'ev-t-1',
    cattleId: 'c1',
    cattle: { id: 'c1', tagNumber: 'BD-001', name: 'Lokkhi', shedName: 'Main Shed' },
    type: 'TREATMENT',
    group: 'HEALTH',
    eventAt: '2026-12-05T10:00:00.000Z',
    status: 'ACTIVE',
    notes: 'pencilin test',
    batchId: null,
    createdBy: { id: 'u1', name: 'Rahim' },
  };
  const page = parseFarmEventsPage([row], {
    count: 1,
    limit: 30,
    hasNextPage: true,
    hasPreviousPage: false,
    startCursor: 'start-1',
    endCursor: 'cur-next',
  });
  assert.equal(page.items.length, 1);
  assert.equal(page.items[0]?.type, 'TREATMENT');
  assert.equal(page.items[0]?.cattleName, 'Lokkhi');
  assert.equal(page.items[0]?.notes, 'pencilin test');
  assert.equal(page.nextCursor, 'cur-next');
  assert.equal(page.hasMore, true);
});

test('parseFarmEventsPage parses a flat array even with NO meta (the originally empty History)', () => {
  const row = { id: 'ev-1', cattleId: 'c1', type: 'VACCINATION', eventAt: '2026-12-01T10:00:00.000Z' };
  const page = parseFarmEventsPage([row]);
  assert.equal(page.items.length, 1, 'a flat array must NOT be rejected');
  assert.equal(page.nextCursor, null);
  assert.equal(page.hasMore, false);
});

test('parseFarmEventsPage honours hasNextPage=false and prefers real endCursor/hasNextPage over legacy keys', () => {
  const lastPage = parseFarmEventsPage([], { endCursor: null, hasNextPage: false });
  assert.deepEqual(lastPage, { items: [], nextCursor: null, hasMore: false });

  const mixed = parseFarmEventsPage([], {
    endCursor: 'real',
    nextCursor: 'legacy',
    hasNextPage: true,
    hasMore: false,
  });
  assert.equal(mixed.nextCursor, 'real', 'real endCursor wins over legacy nextCursor');
  assert.equal(mixed.hasMore, true, 'real hasNextPage wins over legacy hasMore');
});

test('toCattleDetailForEvent converts CattleListItem to CattleDetail', () => {
  const detail = toCattleDetailForEvent(makeCow({ id: 'c9', tagNumber: 'BD-009', name: 'Rani' }), 1_700_000_000_000);
  assert.equal(detail.id, 'c9');
  assert.equal(detail.tagNumber, 'BD-009');
  assert.equal(detail.name, 'Rani');
});

test('bulkFeasible splits single-animal-only events from bulk-feasible events', () => {
  const singleOnly = new Set(['CALVING', 'ABORTION', 'HEAT', 'BREEDING', 'ILLNESS', 'DIED']);
  for (const item of EVENT_CATALOGUE_ITEMS) {
    assert.equal(
      item.bulkFeasible,
      !singleOnly.has(item.type),
      `unexpected bulkFeasible for ${item.type}`,
    );
  }
  assert.equal(EVENT_CATALOGUE_ITEMS.filter((i) => !i.bulkFeasible).length, 6);
  assert.equal(EVENT_CATALOGUE_ITEMS.filter((i) => i.bulkFeasible).length, 18);
});

test('defaultStatusFilterForEvent maps event types to eligibility filters', () => {
  assert.equal(defaultStatusFilterForEvent('TREATMENT'), 'SICK');
  assert.equal(defaultStatusFilterForEvent('PREG_CHECK'), 'INSEMINATED');
  assert.equal(defaultStatusFilterForEvent('DRY_OFF'), 'MILKING');
  assert.equal(defaultStatusFilterForEvent('WEANING'), 'CALF');
  assert.equal(defaultStatusFilterForEvent('CASTRATION'), 'MALE');
  assert.equal(defaultStatusFilterForEvent('HEAT'), 'OPEN');
  assert.equal(defaultStatusFilterForEvent('BREEDING'), 'OPEN');
  assert.equal(defaultStatusFilterForEvent('CALVING'), 'PREGNANT');
  assert.equal(defaultStatusFilterForEvent('ABORTION'), 'PREGNANT');
  assert.equal(defaultStatusFilterForEvent('VACCINATION'), 'ALL');
  assert.equal(defaultStatusFilterForEvent('WEIGHT'), 'ALL');
  assert.equal(defaultStatusFilterForEvent(null), 'ALL');
});

test('filterPickerAnimals filters by statusFilter and status i18n keys exist in en and bn', () => {
  for (const key of PICKER_STATUS_FILTERS) {
    const msgKey = PICKER_STATUS_LABEL_KEYS[key];
    assert.ok(messages.en[msgKey], `missing en key ${msgKey}`);
    assert.ok(messages.bn[msgKey], `missing bn key ${msgKey}`);
  }

  const herd = [
    makeCow({ id: 'sick', healthStatus: 'SICK', reproductiveStatus: 'DRY', productionStatus: 'DRY' }),
    makeCow({ id: 'treat', healthStatus: 'IN_TREATMENT', reproductiveStatus: 'DRY', productionStatus: 'DRY' }),
    makeCow({ id: 'bred', reproductiveStatus: 'BRED_AWAITING_CONFIRMATION', productionStatus: 'DRY' }),
    makeCow({ id: 'preg', reproductiveStatus: 'PREGNANT', productionStatus: 'DRY' }),
    makeCow({ id: 'milk', productionStatus: 'MILKING', reproductiveStatus: 'DRY' }),
    makeCow({ id: 'open', reproductiveStatus: 'OPEN', productionStatus: 'DRY' }),
    makeCow({ id: 'ppw', reproductiveStatus: 'POSTPARTUM_WAITING', productionStatus: 'DRY' }),
    makeCow({ id: 'calf', animalCategory: 'CALF', reproductiveStatus: null, productionStatus: null }),
    makeCow({ id: 'bull', gender: 'MALE', animalCategory: 'BULL', reproductiveStatus: null, productionStatus: null }),
  ];

  assert.equal(filterPickerAnimals(herd, { statusFilter: 'ALL' }).length, herd.length);
  assert.deepEqual(filterPickerAnimals(herd, { statusFilter: 'SICK' }).map((c) => c.id), ['sick', 'treat']);
  assert.deepEqual(filterPickerAnimals(herd, { statusFilter: 'INSEMINATED' }).map((c) => c.id), ['bred']);
  assert.deepEqual(filterPickerAnimals(herd, { statusFilter: 'PREGNANT' }).map((c) => c.id), ['preg']);
  assert.deepEqual(filterPickerAnimals(herd, { statusFilter: 'MILKING' }).map((c) => c.id), ['milk']);
  assert.deepEqual(filterPickerAnimals(herd, { statusFilter: 'OPEN' }).map((c) => c.id), ['open', 'ppw']);
  assert.deepEqual(filterPickerAnimals(herd, { statusFilter: 'CALF' }).map((c) => c.id), ['calf']);
  assert.deepEqual(filterPickerAnimals(herd, { statusFilter: 'MALE' }).map((c) => c.id), ['bull']);
});

function makeRawEvent(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'ev-9',
    cattleId: 'c9',
    cattle: { id: 'c9', tagNumber: 'BD-009', name: 'Rani', shedName: 'Shed B' },
    type: 'BREEDING',
    group: 'REPRODUCTION',
    eventAt: '2026-12-01T09:00:00.000Z',
    status: 'ACTIVE',
    notes: 'AI service',
    batchId: null,
    createdBy: { id: 'u1', name: 'Dr. Karim' },
    ...overrides,
  };
}

test('parseFarmEventItem keeps payload/detail/customTypeId/voidedAt/provenance and rejects malformed values', () => {
  const item = parseFarmEventItem(
    makeRawEvent({
      payload: { method: 'AI', serviceCost: 500 },
      detail: { id: 'b-1', sireName: 'Bahadur' },
      customTypeId: 'ct-1',
      voidedAt: null,
      provenance: 'RECORDED',
    }),
  );
  assert.ok(item, 'valid row parses');
  assert.deepEqual(item.payload, { method: 'AI', serviceCost: 500 });
  assert.deepEqual(item.detail, { id: 'b-1', sireName: 'Bahadur' });
  assert.equal(item.customTypeId, 'ct-1');
  assert.equal(item.voidedAt, null);
  assert.equal(item.provenance, 'RECORDED');

  // Arrays are not plain objects -> null
  const arrays = parseFarmEventItem(makeRawEvent({ payload: [1, 2], detail: ['x'] }));
  assert.ok(arrays);
  assert.equal(arrays.payload, null);
  assert.equal(arrays.detail, null);

  // Scalars are not plain objects -> null; unknown provenance defaults to RECORDED
  const scalars = parseFarmEventItem(
    makeRawEvent({ payload: 'nope', detail: 42, provenance: 'WEIRD' }),
  );
  assert.ok(scalars);
  assert.equal(scalars.payload, null);
  assert.equal(scalars.detail, null);
  assert.equal(scalars.provenance, 'RECORDED');

  // Missing fields -> defaults
  const bare = parseFarmEventItem(makeRawEvent());
  assert.ok(bare);
  assert.equal(bare.payload, null);
  assert.equal(bare.detail, null);
  assert.equal(bare.customTypeId, null);
  assert.equal(bare.voidedAt, null);
  assert.equal(bare.provenance, 'RECORDED');

  // HISTORICAL is preserved
  const hist = parseFarmEventItem(
    makeRawEvent({ provenance: 'HISTORICAL', voidedAt: '2026-12-02T00:00:00.000Z' }),
  );
  assert.ok(hist);
  assert.equal(hist.provenance, 'HISTORICAL');
  assert.equal(hist.voidedAt, '2026-12-02T00:00:00.000Z');
});

test('farmEventToTimelineItem maps all TimelineEventItem fields', () => {
  const item = parseFarmEventItem(
    makeRawEvent({
      payload: { method: 'AI' },
      detail: { sireName: 'Bahadur' },
      provenance: 'HISTORICAL',
    }),
  );
  assert.ok(item);
  const tl = farmEventToTimelineItem(item);
  assert.deepEqual(tl, {
    id: 'ev-9',
    type: 'BREEDING',
    eventAt: '2026-12-01T09:00:00.000Z',
    title: null,
    notes: 'AI service',
    group: 'REPRODUCTION',
    recordedById: null,
    recordedByName: 'Dr. Karim',
    status: 'ACTIVE',
    payload: { method: 'AI' },
    detail: { sireName: 'Bahadur' },
    data: null,
    provenance: 'HISTORICAL',
    sourceEventId: null,
    findings: null,
    createdAt: null,
  });
});

test('farmEventToTimelineItem uses the resolved CUSTOM name as title and ignores blank names', () => {
  const custom = parseFarmEventItem(
    makeRawEvent({ type: 'CUSTOM', customTypeId: 'ct-1', notes: null, createdBy: null }),
  );
  assert.ok(custom);
  const named = farmEventToTimelineItem(custom, '  Deworming Drive ');
  assert.equal(named.title, 'Deworming Drive');
  assert.equal(named.recordedByName, null);

  const blank = farmEventToTimelineItem(custom, '   ');
  assert.equal(blank.title, null, 'blank custom name falls back to null (UI humanizes type)');

  const noName = farmEventToTimelineItem(custom);
  assert.equal(noName.title, null);
});
