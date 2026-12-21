import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { ToastProvider } from '../components/feedback/Toast.tsx';
import { EventsScreen } from './EventsScreen.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(restoreMount);

const sheds = [
  { id: 's1', name: 'North Shed' },
  { id: 's2', name: 'South Shed' },
];

const animalGroups = [{ id: 'g1', name: 'Milking Herd' }];

const cows = [
  {
    id: 'c1',
    tagNumber: 'BD-001',
    name: 'Rupa',
    gender: 'FEMALE',
    herdStatus: 'ACTIVE',
    shedId: 's1',
    shedName: 'North Shed',
    productionStatus: 'MILKING',
    healthStatus: 'HEALTHY',
    animalCategory: 'COW',
    groupIds: ['g1'],
  },
  {
    id: 'c2',
    tagNumber: 'BD-002',
    name: 'Shona',
    gender: 'FEMALE',
    herdStatus: 'ACTIVE',
    shedId: 's2',
    shedName: 'South Shed',
    productionStatus: 'DRY',
    healthStatus: 'HEALTHY',
    animalCategory: 'COW',
    reproductiveStatus: 'PREGNANT',
    groupIds: [],
  },
];

const farmEvents = [
  {
    id: 'ev-1',
    cattleId: 'c1',
    cattle: { id: 'c1', tagNumber: 'BD-001', name: 'Rupa', shedName: 'North Shed' },
    type: 'VACCINATION',
    group: 'HEALTH',
    eventAt: '2026-12-01T10:00:00.000Z',
    status: 'ACTIVE',
    notes: 'FMD booster',
    batchId: null,
    createdBy: { id: 'u1', name: 'Rahim' },
  },
];

function makeHandler(opts: { permissions?: string[]; events?: unknown[] } = {}): {
  handler: Handler;
  calls: { method: string; url: string; body?: unknown }[];
} {
  const perms = opts.permissions ?? ['*'];
  const eventsList = opts.events ?? farmEvents;
  const calls: { method: string; url: string; body?: unknown }[] = [];

  const handler: Handler = (url, body, method) => {
    calls.push({ method: method ?? 'GET', url, body });
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions: perms });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Green Valley', slug: 'gv', role: 'OWNER' }]);
    if (method === 'GET' && /\/sheds(\?|$)/.test(url)) return ok(sheds);
    if (method === 'GET' && /\/animal-groups(\?|$)/.test(url)) return ok(animalGroups);
    if (method === 'GET' && /\/cattle(\?|$)/.test(url)) return ok(cows);
    if (method === 'GET' && url.includes('/animal-events/custom-types')) {
      return ok([{ id: 'ct-1', name: 'Deworming Drive' }]);
    }
    if (method === 'GET' && /\/animal-events(\?|$)/.test(url)) {
      // REAL API shape: the envelope's `data` is a FLAT array and `meta` is a
      // sibling with endCursor / hasNextPage (ResponseEnvelopeInterceptor).
      // The old mock double-wrapped `data` as { data, meta } which masked the
      // empty-History bug: parseFarmEventsPage rejected the real flat array.
      return {
        status: 200,
        json: {
          success: true,
          data: eventsList,
          meta: {
            count: eventsList.length,
            limit: 30,
            hasNextPage: false,
            hasPreviousPage: false,
            startCursor: null,
            endCursor: null,
          },
        },
      };
    }
    if (method === 'POST' && url.includes('/animal-events/bulk?dryRun=true')) {
      return ok({
        dryRun: true,
        requested: 2,
        saved: 0,
        skipped: 0,
        results: [
          { cattleId: 'c1', tagNumber: 'BD-001', status: 'ELIGIBLE', findings: [] },
          { cattleId: 'c2', tagNumber: 'BD-002', status: 'ELIGIBLE', findings: [] },
        ],
      });
    }
    if (method === 'POST' && url.includes('/animal-events/bulk')) {
      return ok({ dryRun: false, saved: 2, skipped: 0, results: [] });
    }
    if (method === 'GET') return ok([]);
    return ok({ ok: true });
  };

  return { handler, calls };
}

describe('EventsScreen', () => {
  it('renders Record and History segmented toggle and all 5 grouped catalogue sections for owner', async () => {
    const { handler } = makeHandler({ permissions: ['*'] });
    const h = syncHarness({ handler });
    await mount(
      <h.Tree>
        <ToastProvider>
          <EventsScreen />
        </ToastProvider>
      </h.Tree>,
    );

    await waitFor(() => expect(screen.getByTestId('screen-events')).toBeTruthy());
    expect(screen.queryByText('Events Hub')).toBeNull();
    expect(screen.getByTestId('events-tab-record')).toBeTruthy();
    expect(screen.getByTestId('events-tab-history')).toBeTruthy();
    expect(screen.getByTestId('events-pick-animal-first')).toBeTruthy();

    expect(screen.getByTestId('events-single-badge-CALVING')).toBeTruthy();
    expect(screen.queryByTestId('events-single-badge-VACCINATION')).toBeNull();

    expect(screen.getByTestId('events-group-HEALTH')).toBeTruthy();
    expect(screen.getByTestId('events-group-REPRODUCTION')).toBeTruthy();
    expect(screen.getByTestId('events-group-GROWTH')).toBeTruthy();
    expect(screen.getByTestId('events-group-MOVEMENT')).toBeTruthy();
    expect(screen.getByTestId('events-group-OTHER')).toBeTruthy();
    expect(screen.getByTestId('events-catalogue-VACCINATION')).toBeTruthy();
    expect(screen.getByTestId('events-catalogue-CUSTOM')).toBeTruthy();
  });

  it('filters event catalogue by user permissions', async () => {
    const { handler } = makeHandler({ permissions: ['cattle.read', 'healthcare.report-sickness'] });
    const h = syncHarness({ handler });
    await mount(
      <h.Tree>
        <ToastProvider>
          <EventsScreen />
        </ToastProvider>
      </h.Tree>,
    );

    await waitFor(() => expect(screen.getByTestId('events-catalogue-ILLNESS')).toBeTruthy());
    expect(screen.queryByTestId('events-catalogue-VACCINATION')).toBeNull();
    expect(screen.queryByTestId('events-group-REPRODUCTION')).toBeNull();
  });

  it('opens RecordEventModal with pre-selected event when 1 animal is picked', async () => {
    const { handler } = makeHandler();
    const h = syncHarness({ handler });
    await mount(
      <h.Tree>
        <ToastProvider>
          <EventsScreen />
        </ToastProvider>
      </h.Tree>,
    );

    await waitFor(() => expect(screen.getByTestId('events-catalogue-VACCINATION')).toBeTruthy());
    fireEvent.press(screen.getByTestId('events-catalogue-VACCINATION'));

    await waitFor(() => expect(screen.getByTestId('animal-picker-modal')).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId('animal-picker-row-c1')).toBeTruthy());
    fireEvent.press(screen.getByTestId('animal-picker-row-c1'));
    await waitFor(() => expect(screen.getByTestId('animal-picker-selected-count')).toBeTruthy());

    fireEvent.press(screen.getByTestId('animal-picker-continue'));
    await waitFor(() => expect(screen.getByTestId('record-event-modal')).toBeTruthy());
    expect(screen.getByText('BD-001 · Rupa'.split(' · ')[1])).toBeTruthy();
  });

  it('opens BulkEventModal with dryRun preview and Idempotency-Key when 2+ animals are picked', async () => {
    const { handler } = makeHandler();
    const h = syncHarness({ handler });
    await mount(
      <h.Tree>
        <ToastProvider>
          <EventsScreen />
        </ToastProvider>
      </h.Tree>,
    );

    await waitFor(() => expect(screen.getByTestId('events-catalogue-WEIGHT')).toBeTruthy());
    fireEvent.press(screen.getByTestId('events-catalogue-WEIGHT'));

    await waitFor(() => expect(screen.getByTestId('animal-picker-select-all')).toBeTruthy());
    fireEvent.press(screen.getByTestId('animal-picker-select-all'));
    await waitFor(() => expect(screen.getByTestId('animal-picker-selected-count')).toBeTruthy());
    fireEvent.press(screen.getByTestId('animal-picker-continue'));

    await waitFor(() => expect(screen.getByTestId('bulk-event-modal')).toBeTruthy());
    expect(screen.queryByTestId('bulk-event-type-CALVING')).toBeNull();
    expect(screen.getByTestId('bulk-date-picker-trigger')).toBeTruthy();
    expect(screen.getByTestId('bulk-per-animal-input-c1')).toBeTruthy();
    expect(screen.getByTestId('bulk-per-animal-input-c2')).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('bulk-weight-input'), '320');
    await waitFor(() => expect(screen.getByTestId('bulk-weight-input').props.value).toBe('320'));

    // Dry run preview
    fireEvent.press(screen.getByTestId('bulk-preview-btn'));
    await waitFor(() => expect(screen.getByTestId('bulk-preview-result')).toBeTruthy());
    expect(screen.getByText('2 eligible, 0 skipped')).toBeTruthy();

    // Submit bulk event
    fireEvent.press(screen.getByTestId('bulk-event-submit-btn'));
    await waitFor(() => {
      const bulkCall = h.writes().find((c) => c.method === 'POST' && c.url.endsWith('/animal-events/bulk'));
      expect(bulkCall).toBeTruthy();
      expect(bulkCall?.headers['Idempotency-Key']).toBeTruthy();
    });
  });

  it('supports Pick Animal First single-select flow', async () => {
    const { handler } = makeHandler();
    const h = syncHarness({ handler });
    await mount(
      <h.Tree>
        <ToastProvider>
          <EventsScreen />
        </ToastProvider>
      </h.Tree>,
    );

    await waitFor(() => expect(screen.getByTestId('events-pick-animal-first')).toBeTruthy());
    fireEvent.press(screen.getByTestId('events-pick-animal-first'));

    await waitFor(() => expect(screen.getByTestId('animal-picker-row-c1')).toBeTruthy());
    fireEvent.press(screen.getByTestId('animal-picker-row-c1'));

    await waitFor(() => expect(screen.getByTestId('record-event-modal')).toBeTruthy());
    expect(screen.getByTestId('picker-close-btn')).toBeTruthy();
  });

  it('shows a success toast after recording an event instead of the removed inline banner', async () => {
    const { handler } = makeHandler();
    const h = syncHarness({ handler });
    await mount(
      <h.Tree>
        <ToastProvider>
          <EventsScreen />
        </ToastProvider>
      </h.Tree>,
    );

    // NOTE event: single animal, then a note text is the only required input.
    await waitFor(() => expect(screen.getByTestId('events-catalogue-NOTE')).toBeTruthy());
    fireEvent.press(screen.getByTestId('events-catalogue-NOTE'));

    await waitFor(() => expect(screen.getByTestId('animal-picker-row-c1')).toBeTruthy());
    fireEvent.press(screen.getByTestId('animal-picker-row-c1'));
    await waitFor(() => expect(screen.getByTestId('animal-picker-continue')).toBeTruthy());
    fireEvent.press(screen.getByTestId('animal-picker-continue'));

    await waitFor(() => expect(screen.getByTestId('record-event-modal')).toBeTruthy());
    fireEvent.changeText(screen.getByTestId('input-note-content'), 'Cow looks fine');
    await waitFor(() => expect(screen.getByTestId('input-note-content').props.value).toBe('Cow looks fine'));
    fireEvent.press(screen.getByTestId('event-form-save'));

    // The write reached the API (Idempotency-Key flow, like the bulk test above).
    await waitFor(() => {
      expect(h.writes().some((c) => c.method === 'POST' && c.url.endsWith('/cattle/c1/events'))).toBe(true);
    });
    // The old inline banner is gone; feedback arrives via the standard toast.
    await waitFor(() => expect(screen.getByTestId('toast')).toBeTruthy());
    expect(screen.queryByTestId('events-feedback-banner')).toBeNull();
  });

  it('switches to History tab, loads GET /animal-events, filters, and opens the detail sheet whose View animal pushes /cattle/[id]', async () => {
    const pushSpy = jest.spyOn(router, 'push').mockImplementation(() => {});
    const { handler, calls } = makeHandler();
    const h = syncHarness({ handler });
    await mount(
      <h.Tree>
        <ToastProvider>
          <EventsScreen />
        </ToastProvider>
      </h.Tree>,
    );

    await waitFor(() => expect(screen.getByTestId('events-tab-history')).toBeTruthy());
    fireEvent.press(screen.getByTestId('events-tab-history'));

    await waitFor(() => expect(screen.getByTestId('events-history-row-ev-1')).toBeTruthy());
    expect(screen.getByText('BD-001 · Rupa · North Shed')).toBeTruthy();

    fireEvent.press(screen.getByTestId('events-history-filter-HEALTH'));
    await waitFor(() => {
      expect(calls.some((c) => c.url.includes('/animal-events') && c.url.includes('group=HEALTH'))).toBe(true);
    });

    // Row press opens the per-event detail sheet (does NOT navigate away)
    fireEvent.press(screen.getByTestId('events-history-row-ev-1'));
    await waitFor(() => expect(screen.getByTestId('timeline-event-detail-sheet')).toBeTruthy());
    const sheet = screen.getByTestId('timeline-event-detail-sheet');
    expect(within(sheet).getByText('Animal')).toBeTruthy();
    expect(within(sheet).getByText('BD-001 · Rupa · North Shed')).toBeTruthy();
    expect(pushSpy).not.toHaveBeenCalled();

    // View animal inside the sheet navigates to /cattle/:id
    fireEvent.press(within(sheet).getByTestId('btn-open-animal-from-event'));
    expect(pushSpy).toHaveBeenCalledWith('/cattle/c1');
    pushSpy.mockRestore();
  });

  it('resolves a CUSTOM event title from GET /animal-events/custom-types (fetched once) in the detail sheet', async () => {
    const customRow = {
      id: 'ev-custom-1',
      cattleId: 'c2',
      cattle: { id: 'c2', tagNumber: 'BD-002', name: 'Shona', shedName: 'South Shed' },
      type: 'CUSTOM',
      group: 'OTHER',
      eventAt: '2026-12-02T08:00:00.000Z',
      status: 'ACTIVE',
      notes: null,
      batchId: null,
      customTypeId: 'ct-1',
      payload: { dose: 2 },
      detail: null,
      createdBy: { id: 'u1', name: 'Rahim' },
    };
    const { handler, calls } = makeHandler({ events: [customRow] });
    const h = syncHarness({ handler });
    await mount(
      <h.Tree>
        <ToastProvider>
          <EventsScreen />
        </ToastProvider>
      </h.Tree>,
    );

    await waitFor(() => expect(screen.getByTestId('events-tab-history')).toBeTruthy());
    fireEvent.press(screen.getByTestId('events-tab-history'));

    await waitFor(() => expect(screen.getByTestId('events-history-row-ev-custom-1')).toBeTruthy());
    await waitFor(() => {
      expect(calls.filter((c) => c.url.includes('/animal-events/custom-types')).length).toBe(1);
    });

    fireEvent.press(screen.getByTestId('events-history-row-ev-custom-1'));
    await waitFor(() => expect(screen.getByTestId('timeline-event-detail-sheet')).toBeTruthy());
    const sheet = screen.getByTestId('timeline-event-detail-sheet');
    expect(within(sheet).getByText('Deworming Drive')).toBeTruthy();
    expect(within(sheet).getByText('BD-002 · Shona · South Shed')).toBeTruthy();
  });

  it('shows a recorded TREATMENT in History when the API returns the real flat-array feed', async () => {
    const treatment = {
      id: 'ev-treatment-1',
      cattleId: 'c3',
      cattle: { id: 'c3', tagNumber: 'BD-010', name: 'Lokkhi', shedName: 'Main Shed' },
      type: 'TREATMENT',
      group: 'HEALTH',
      eventAt: '2026-12-05T09:30:00.000Z',
      status: 'ACTIVE',
      notes: 'pencilin test',
      batchId: null,
      createdBy: { id: 'u1', name: 'Rahim' },
    };
    const { handler } = makeHandler({ events: [treatment] });
    const h = syncHarness({ handler });
    await mount(
      <h.Tree>
        <ToastProvider>
          <EventsScreen />
        </ToastProvider>
      </h.Tree>,
    );

    await waitFor(() => expect(screen.getByTestId('events-tab-history')).toBeTruthy());
    fireEvent.press(screen.getByTestId('events-tab-history'));
    await waitFor(() => expect(screen.getByTestId('events-history-row-ev-treatment-1')).toBeTruthy());
    expect(screen.getByText('BD-010 · Lokkhi · Main Shed')).toBeTruthy();
    expect(screen.getByText('Treatment')).toBeTruthy();
    expect(screen.getByText('pencilin test')).toBeTruthy();
  });

  it('auto-filters AnimalPickerModal for single-only CALVING and opens RecordEventModal on 1 tap', async () => {
    const { handler } = makeHandler();
    const h = syncHarness({ handler });
    await mount(
      <h.Tree>
        <ToastProvider>
          <EventsScreen />
        </ToastProvider>
      </h.Tree>,
    );

    await waitFor(() => expect(screen.getByTestId('events-catalogue-CALVING')).toBeTruthy());
    fireEvent.press(screen.getByTestId('events-catalogue-CALVING'));

    await waitFor(() => expect(screen.getByTestId('animal-picker-modal')).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId('animal-picker-auto-filter-hint')).toBeTruthy());

    // c2 is PREGNANT, c1 is not -> only c2 is visible initially
    expect(screen.getByTestId('animal-picker-row-c2')).toBeTruthy();
    expect(screen.queryByTestId('animal-picker-row-c1')).toBeNull();

    // 1-tap All override reveals c1 too
    fireEvent.press(screen.getByTestId('animal-picker-override-all'));
    await waitFor(() => expect(screen.getByTestId('animal-picker-row-c1')).toBeTruthy());

    // Single-select mode: tapping a row immediately opens RecordEventModal with date+time trigger
    fireEvent.press(screen.getByTestId('animal-picker-row-c2'));
    await waitFor(() => expect(screen.getByTestId('record-event-modal')).toBeTruthy());
    expect(screen.getByTestId('date-picker-trigger')).toBeTruthy();
  });

  it('filters AnimalPickerModal via compact Status, Shed, and Group dropdown bar and shows row metadata', async () => {
    const { handler } = makeHandler();
    const h = syncHarness({ handler });
    await mount(
      <h.Tree>
        <ToastProvider>
          <EventsScreen />
        </ToastProvider>
      </h.Tree>,
    );

    await waitFor(() => expect(screen.getByTestId('events-catalogue-VACCINATION')).toBeTruthy());
    fireEvent.press(screen.getByTestId('events-catalogue-VACCINATION'));

    await waitFor(() => expect(screen.getByTestId('animal-picker-filter-bar')).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId('animal-picker-row-c1')).toBeTruthy());
    expect(screen.getByText('Cow · North Shed · Milking')).toBeTruthy();
    expect(screen.getByText('Cow · South Shed · Dry')).toBeTruthy();

    // Open Status dropdown -> select Pregnant -> only c2 remains
    fireEvent.press(screen.getByTestId('animal-picker-filter-status'));
    await waitFor(() => expect(screen.getByTestId('animal-picker-dropdown-status')).toBeTruthy());
    fireEvent.press(screen.getByTestId('animal-picker-status-PREGNANT'));
    await waitFor(() => expect(screen.getByTestId('animal-picker-row-c2')).toBeTruthy());
    expect(screen.queryByTestId('animal-picker-row-c1')).toBeNull();
    expect(screen.getByText('Status: Pregnant')).toBeTruthy();

    // Reset Status to All -> both return
    fireEvent.press(screen.getByTestId('animal-picker-filter-status'));
    await waitFor(() => expect(screen.getByTestId('animal-picker-status-ALL')).toBeTruthy());
    fireEvent.press(screen.getByTestId('animal-picker-status-ALL'));
    await waitFor(() => expect(screen.getByTestId('animal-picker-row-c1')).toBeTruthy());

    // Open Shed dropdown -> select North Shed -> only c1 remains
    fireEvent.press(screen.getByTestId('animal-picker-filter-shed'));
    await waitFor(() => expect(screen.getByTestId('animal-picker-dropdown-shed')).toBeTruthy());
    fireEvent.press(screen.getByTestId('animal-picker-shed-s1'));
    await waitFor(() => expect(screen.getByTestId('animal-picker-row-c1')).toBeTruthy());
    expect(screen.queryByTestId('animal-picker-row-c2')).toBeNull();
    expect(screen.getByText('North Shed')).toBeTruthy();

    // Reset Shed -> Open Group dropdown -> select Milking Herd -> only c1 remains
    fireEvent.press(screen.getByTestId('animal-picker-filter-shed'));
    await waitFor(() => expect(screen.getByTestId('animal-picker-shed-ALL')).toBeTruthy());
    fireEvent.press(screen.getByTestId('animal-picker-shed-ALL'));
    await waitFor(() => expect(screen.getByTestId('animal-picker-row-c1')).toBeTruthy());

    fireEvent.press(screen.getByTestId('animal-picker-filter-group'));
    await waitFor(() => expect(screen.getByTestId('animal-picker-dropdown-group')).toBeTruthy());
    fireEvent.press(screen.getByTestId('animal-picker-group-g1'));
    await waitFor(() => expect(screen.queryByTestId('animal-picker-dropdown-group')).toBeNull());
    await waitFor(() => expect(screen.getByTestId('animal-picker-row-c1')).toBeTruthy());
    expect(screen.queryByTestId('animal-picker-row-c2')).toBeNull();
  });
});
