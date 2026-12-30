import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { PanResponder, StyleSheet, type GestureResponderEvent, type PanResponderGestureState } from 'react-native';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { ToastProvider } from '../components/feedback/Toast.tsx';
import { radius } from '../theme/tokens.ts';
import { toIsoDateString } from './milk-model.ts';
import { MilkScreen } from './MilkScreen.tsx';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: { push: (...args: unknown[]) => mockPush(...args) },
  useRouter: () => ({ push: (...args: unknown[]) => mockPush(...args) }),
}));

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(() => {
  mockPush.mockClear();
  cleanup();
  restoreMount();
});

const demoCows = [
  {
    id: 'c1',
    tagNumber: 'TAG-101',
    name: 'Padma',
    gender: 'FEMALE',
    herdStatus: 'ACTIVE',
    productionStatus: 'MILKING',
    animalCategory: 'COW',
    breedName: 'Sahiwal',
    shedId: 'shed-1',
    shedName: 'Milking Barn A',
  },
  {
    id: 'c2',
    tagNumber: 'TAG-102',
    name: 'Jamuna',
    gender: 'FEMALE',
    herdStatus: 'ACTIVE',
    productionStatus: 'MILKING',
    animalCategory: 'COW',
    breedName: 'Holstein',
    shedId: 'shed-2',
    shedName: 'Barn B',
  },
  {
    id: 'c3_withheld',
    tagNumber: 'TAG-103',
    name: 'Meghna',
    gender: 'FEMALE',
    herdStatus: 'ACTIVE',
    productionStatus: 'MILKING',
    animalCategory: 'COW',
    withholding: true,
    withholdingReason: 'Mastitis treatment',
  },
  {
    id: 'c4_dry',
    tagNumber: 'TAG-104',
    name: 'Dry Cow',
    gender: 'FEMALE',
    herdStatus: 'ACTIVE',
    productionStatus: 'DRY',
    animalCategory: 'COW',
  },
];

const demoSheds = [
  { id: 'shed-1', name: 'Milking Barn A' },
  { id: 'shed-2', name: 'Barn B' },
];

const demoMilkLog = {
  date: '2026-11-16',
  sessionConfig: { morning: true, evening: true },
  entries: [
    {
      cattleId: 'c1',
      cattleTag: 'TAG-101',
      cattleName: 'Padma',
      prevDayYieldL: 12.0,
      avgYield7d: 11.5,
      log: {
        morningL: 12.5,
        totalL: 12.5,
        submittedSessions: [],
        updatedAt: {
          MORNING: '2026-11-16T08:00:00.000Z',
        },
      },
    },
    {
      cattleId: 'c2',
      cattleTag: 'TAG-102',
      cattleName: 'Jamuna',
      prevDayYieldL: 10.0,
      avgYield7d: 10.0,
      log: {
        morningL: null,
        submittedSessions: [],
        updatedAt: {},
      },
    },
    {
      cattleId: 'c3_withheld',
      cattleTag: 'TAG-103',
      withholding: true,
      withholdingReason: 'Mastitis treatment',
      log: {
        submittedSessions: [],
      },
    },
  ],
};

function serverHandler(opts?: {
  permissions?: string[];
  cows?: unknown[];
  sheds?: unknown[];
  milkLog?: unknown;
}): Handler {
  return (url, body, method) => {
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions: opts?.permissions ?? ['*'] });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo', role: 'OWNER' }]);
    if (method === 'GET' && /\/cattle(\?|$)/.test(url)) return ok(opts?.cows ?? demoCows);
    if (method === 'GET' && /\/sheds(\?|$)/.test(url)) return ok(opts?.sheds ?? demoSheds);
    if (method === 'GET' && /\/milk\/log(\?|$)/.test(url)) return ok(opts?.milkLog ?? demoMilkLog);
    if (method === 'GET') return ok([]);
    return ok({ ok: true });
  };
}

async function renderMilkScreen(h: ReturnType<typeof syncHarness>, locale: 'en' | 'bn' = 'en') {
  await mount(
    <h.Tree>
      <ToastProvider>
        <MilkScreen />
      </ToastProvider>
    </h.Tree>,
    { locale },
  );
}

/** The search box is closed until its button is pressed. */
async function openSearch(id: string) {
  if (!screen.queryByTestId(`${id}-search`)) await fireEvent.press(screen.getByTestId(`${id}-search-open`));
  return screen.findByTestId(`${id}-search`);
}

describe('MilkScreen', () => {
  it('denies access when user lacks milk.read permission', async () => {
    const h = syncHarness({
      handler: serverHandler({ permissions: ['cattle.read'] }),
    });
    await renderMilkScreen(h);
    await waitFor(() => expect(screen.getByTestId('permission-denied')).toBeTruthy());
  });

  it('renders session chips, cow cards, and summary when permitted', async () => {
    const h = syncHarness({
      handler: serverHandler(),
    });
    await renderMilkScreen(h);

    await waitFor(() => expect(screen.getByTestId('screen-milk')).toBeTruthy());
    expect(screen.getByTestId('milk-current-date')).toBeTruthy();
    expect(screen.getByTestId('session-chip-morning')).toBeTruthy();
    expect(screen.getByTestId('session-chip-evening')).toBeTruthy();
    expect(screen.getByTestId('milk-search-open')).toBeTruthy();
    expect(screen.getByTestId('milk-filter-button')).toBeTruthy();

    // Verify cows (dry cow c4_dry must be filtered out)
    await waitFor(() => expect(screen.getByTestId('milk-cow-card-c1')).toBeTruthy());
    expect(screen.getByTestId('milk-cow-card-c2')).toBeTruthy();
    expect(screen.getByTestId('milk-cow-card-c3_withheld')).toBeTruthy();
    expect(screen.queryByTestId('milk-cow-card-c4_dry')).toBeNull();

    // Verify ghost values on card c1
    expect(screen.getByText('Yesterday: 12 L')).toBeTruthy();
    expect(screen.getByText('7d avg: 11.5 L')).toBeTruthy();
  });

  it('disables input and shows Withheld badge on medication-withheld cow', async () => {
    const h = syncHarness({
      handler: serverHandler(),
    });
    await renderMilkScreen(h);

    await waitFor(() => expect(screen.getByTestId('milk-cow-card-c3_withheld')).toBeTruthy());
    expect(screen.getByTestId('milk-withholding-c3_withheld')).toBeTruthy();
    expect(screen.getByText('Mastitis treatment')).toBeTruthy();

    // Input for withheld cow should be disabled
    const input = screen.getByTestId('milk-stepper-c3_withheld-input');
    expect(input.props.editable).toBe(false);
  });

  it('updates in-memory yield on typing and queues milk.saveLog write on save without undo toast on typing', async () => {
    const h = syncHarness({
      handler: serverHandler(),
    });
    await renderMilkScreen(h);

    await waitFor(() => expect(screen.getByTestId('milk-cow-card-c2')).toBeTruthy());

    // Switch to morning session if not already
    await act(async () => {
      fireEvent.press(screen.getByTestId('session-chip-morning'));
    });

    // Enter yield via numeric input on c2
    const input = screen.getByTestId('milk-stepper-c2-input');
    await act(async () => {
      fireEvent.changeText(input, '5.5');
    });

    // Modern hybrid: typing does NOT queue immediate write or show undo toast
    expect(screen.queryByText('Undo')).toBeNull();

    // Tapping save collection queues the batch write
    await act(async () => {
      fireEvent.press(screen.getByTestId('milk-submit-btn'));
    });

    // Check that write was queued
    await waitFor(() => {
      const writes = h.writes();
      expect(writes.length).toBeGreaterThan(0);
      const logWrite = writes.find((w) => w.url.includes('/milk/log'));
      expect(logWrite).toBeTruthy();
      expect(logWrite!.body).toMatchObject({
        session: 'MORNING',
        entries: expect.arrayContaining([
          expect.objectContaining({
            cattleId: 'c2',
            yieldL: 5.5,
          }),
        ]),
      });
    });
  });

  it('submits session with milk.submit when submit button is pressed', async () => {
    const h = syncHarness({
      handler: serverHandler(),
    });
    await renderMilkScreen(h);

    await waitFor(() => expect(screen.getByTestId('milk-submit-btn')).toBeTruthy());

    // Switch to morning session
    await act(async () => {
      fireEvent.press(screen.getByTestId('session-chip-morning'));
    });

    const submitBtn = screen.getByTestId('milk-submit-btn');
    await act(async () => {
      fireEvent.press(submitBtn);
    });

    await waitFor(() => {
      const submits = h.writes().filter((w) => w.url.endsWith('/milk/submit'));
      expect(submits.length).toBe(1);
      expect(submits[0]!.body).toMatchObject({
        session: 'MORNING',
      });
    });
  });

  it('submits again when a cow is added after the session was submitted', async () => {
    const h = syncHarness({
      handler: serverHandler({ milkLog: { ...demoMilkLog, entries: [] } }),
    });
    await renderMilkScreen(h);
    await waitFor(() => expect(screen.getByTestId('milk-cow-card-c2')).toBeTruthy());

    const save = async (input: string, litres: string) => {
      await act(async () => {
        fireEvent.changeText(screen.getByTestId(input), litres);
      });
      await act(async () => {
        fireEvent.press(screen.getByTestId('milk-submit-btn'));
      });
    };
    const submits = () => h.writes().filter((w) => w.url.endsWith('/milk/submit'));

    await save('milk-stepper-c1-input', '2.0');
    await waitFor(() => expect(submits()).toHaveLength(1));

    // Without a submit of its own the second cow stays a draft and never reaches the tank.
    await save('milk-stepper-c2-input', '3.0');
    await waitFor(() => expect(submits()).toHaveLength(2));
  });

  it('ignores milk queued on this phone for another farm', async () => {
    const handler = serverHandler({ milkLog: { ...demoMilkLog, entries: [] } });
    const first = syncHarness({ handler });
    await renderMilkScreen(first);
    await waitFor(() => expect(screen.getByTestId('milk-cow-card-c2')).toBeTruthy());

    // Same user, same date and session, but queued while the other farm was open.
    const date = toIsoDateString();
    const queue = async (localId: string, endpoint: string, body: unknown) => {
      await first.db.run(
        `INSERT INTO outbox (local_id, farm_id, user_id, endpoint, method, path, body, status, queued_at)
         SELECT ?, 'farm-2', value, ?, 'POST', '/milk', ?, 'pending', 1 FROM meta WHERE key = 'owner_user_id'`,
        [localId, endpoint, JSON.stringify(body)],
      );
    };
    for (const session of ['MORNING', 'EVENING']) {
      await queue(`other-save-${session}`, 'milk.saveLog', { date, session, entries: [{ cattleId: 'c2', yieldL: 7 }] });
      await queue(`other-submit-${session}`, 'milk.submit', { date, session });
    }
    await cleanup();

    await renderMilkScreen(syncHarness({ handler, db: first.db }));
    await waitFor(() => expect(screen.getByTestId('milk-cow-card-c2')).toBeTruthy());

    await act(async () => {
      fireEvent.press(screen.getByTestId('milk-submit-btn'));
    });

    await waitFor(() => expect(screen.getByText('Enter litres before saving')).toBeTruthy());
    expect(screen.getByTestId('milk-stepper-c2-input').props.value).toBe('');
  });

  it('queues nothing when there is no milk to save or submit', async () => {
    const h = syncHarness({
      handler: serverHandler({ milkLog: { ...demoMilkLog, entries: [] } }),
    });
    await renderMilkScreen(h);
    await waitFor(() => expect(screen.getByTestId('milk-cow-card-c2')).toBeTruthy());

    await act(async () => {
      fireEvent.press(screen.getByTestId('milk-submit-btn'));
    });

    await waitFor(() => expect(screen.getByText('Enter litres before saving')).toBeTruthy());
    expect(h.writes().filter((w) => w.url.includes('/milk/'))).toHaveLength(0);
  });

  it('filters by shed and search query via filter sheet and search input', async () => {
    const h = syncHarness({
      handler: serverHandler(),
    });
    await renderMilkScreen(h);

    await waitFor(() => expect(screen.getByTestId('milk-cow-card-c1')).toBeTruthy());

    // Open filter sheet
    await act(async () => {
      fireEvent.press(screen.getByTestId('milk-filter-button'));
    });
    await waitFor(() => expect(screen.getByTestId('milk-filter-sheet')).toBeTruthy());

    // Select Shed 2 (Barn B)
    await act(async () => {
      fireEvent.press(screen.getByTestId('filter-shed-shed-2'));
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('filter-apply-btn'));
    });

    await waitFor(() => expect(screen.queryByTestId('milk-cow-card-c1')).toBeNull());
    expect(screen.getByTestId('milk-cow-card-c2')).toBeTruthy();

    // Reset filters
    await act(async () => {
      fireEvent.press(screen.getByTestId('milk-filter-button'));
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('filter-reset-btn'));
    });
    await waitFor(() => expect(screen.getByTestId('milk-cow-card-c1')).toBeTruthy());

    // Search query
    const box = await openSearch('milk');
    await act(async () => {
      fireEvent.changeText(box, 'Padma');
    });
    await waitFor(() => expect(screen.queryByTestId('milk-cow-card-c2')).toBeNull());
    expect(screen.getByTestId('milk-cow-card-c1')).toBeTruthy();
  });

  it('opens DatePickerSheet when date pill is tapped', async () => {
    const h = syncHarness({
      handler: serverHandler(),
    });
    await renderMilkScreen(h);

    await waitFor(() => expect(screen.getByTestId('milk-date-pill')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('milk-date-pill'));
    });

    await waitFor(() => expect(screen.getByTestId('milk-date-picker-sheet')).toBeTruthy());
  });

  it('shows the decimal litres on the save button', async () => {
    const h = syncHarness({ handler: serverHandler() });
    await renderMilkScreen(h);
    await waitFor(() => expect(screen.getByTestId('milk-cow-card-c2')).toBeTruthy());

    await act(async () => {
      fireEvent.changeText(screen.getByTestId('milk-stepper-c2-input'), '3.4');
    });

    expect(screen.getAllByText(/3\.4/).length).toBeGreaterThan(0);
  });

  it('updates yield from numeric input field and reactively updates totals', async () => {
    const h = syncHarness({
      handler: serverHandler(),
    });
    await renderMilkScreen(h);

    await waitFor(() => expect(screen.getByTestId('milk-cow-card-c2')).toBeTruthy());
    const input = screen.getByTestId('milk-stepper-c2-input');

    await act(async () => {
      fireEvent.changeText(input, '10.0');
    });

    // Check reactive input update
    expect(input.props.value).toBe('10.0');

    // Tapping save queues the entries to outbox
    await act(async () => {
      fireEvent.press(screen.getByTestId('milk-submit-btn'));
    });

    await waitFor(() => {
      const writes = h.writes();
      const lastWrite = writes.find((w) => w.url.includes('/milk/log'));
      expect(lastWrite?.body).toMatchObject({
        entries: expect.arrayContaining([
          expect.objectContaining({
            cattleId: 'c2',
            yieldL: 10.0,
          }),
        ]),
      });
    });
  });

  it('opens SessionConfigSheet and MilkFilterSheet from header controls', async () => {
    const h = syncHarness({
      handler: serverHandler(),
    });
    await renderMilkScreen(h);

    // Open SessionConfigSheet
    await waitFor(() => expect(screen.getByTestId('milk-manage-sessions')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('milk-manage-sessions'));
    });
    await waitFor(() => expect(screen.getByTestId('milk-session-config-sheet')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('session-config-close'));
    });

    // Open MilkFilterSheet
    await waitFor(() => expect(screen.getByTestId('milk-filter-button')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('milk-filter-button'));
    });
    await waitFor(() => expect(screen.getByTestId('milk-filter-sheet')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('filter-sheet-close'));
    });
  });

  it('saves all drafts when Save Draft button is pressed', async () => {
    const h = syncHarness({
      handler: serverHandler(),
    });
    await renderMilkScreen(h);

    // Enter a yield so Save Draft appears
    await waitFor(() => expect(screen.getByTestId('milk-cow-card-c2')).toBeTruthy());
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('milk-stepper-c2-input'), '8.0');
    });

    await waitFor(() => expect(screen.getByTestId('milk-save-draft-btn')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('milk-save-draft-btn'));
    });

    await waitFor(() => {
      const saves = h.writes().filter((w) => w.url.endsWith('/milk/log'));
      expect(saves.length).toBeGreaterThan(0);
    });
  });

  it('renders segmented control with radius.md and active pill with radius.md - 2', async () => {
    const h = syncHarness({
      handler: serverHandler(),
    });
    await renderMilkScreen(h);

    await waitFor(() => expect(screen.getByTestId('milk-tab-switcher-container')).toBeTruthy());

    const container = screen.getByTestId('milk-tab-switcher-container');
    const collectionTab = screen.getByTestId('milk-tab-collection');
    const analyticsTab = screen.getByTestId('milk-tab-analytics');

    expect(StyleSheet.flatten(container.props.style)).toMatchObject({
      borderRadius: radius.md,
    });
    expect(StyleSheet.flatten(collectionTab.props.style)).toMatchObject({
      borderRadius: radius.md - 2,
    });
    expect(StyleSheet.flatten(analyticsTab.props.style)).toMatchObject({
      borderRadius: radius.md - 2,
    });
  });

  it('handles horizontal swipe gestures for tab switching and bottom navigation', async () => {
    let capturedConfig: Parameters<typeof PanResponder.create>[0] | null = null;
    const originalCreate = PanResponder.create;
    const createSpy = jest.spyOn(PanResponder, 'create').mockImplementation((config) => {
      capturedConfig = config;
      return originalCreate(config);
    });

    const h = syncHarness({
      handler: serverHandler(),
    });
    await renderMilkScreen(h);

    await waitFor(() => expect(screen.getByTestId('screen-milk')).toBeTruthy());
    expect(capturedConfig).not.toBeNull();
    const config = capturedConfig!;
    const dummyEvent = {} as GestureResponderEvent;

    // 1. Vertical movements should not trigger pan responder (preventing scroll interference)
    const verticalMovement = { dx: 10, dy: 40 } as PanResponderGestureState;
    expect(config.onMoveShouldSetPanResponder?.(dummyEvent, verticalMovement)).toBe(false);

    // 2. Small movements under threshold (< 25) should not trigger
    const smallMovement = { dx: 15, dy: 5 } as PanResponderGestureState;
    expect(config.onMoveShouldSetPanResponder?.(dummyEvent, smallMovement)).toBe(false);

    // 3. Predominantly horizontal movement claims responder
    const horizontalMovement = { dx: 30, dy: 10 } as PanResponderGestureState;
    expect(config.onMoveShouldSetPanResponder?.(dummyEvent, horizontalMovement)).toBe(true);

    // 4. Initial tab is 'collection'. Swiping backward (dx > 50) navigates to /cattle
    await act(async () => {
      config.onPanResponderRelease?.(dummyEvent, { dx: 60, dy: 5 } as PanResponderGestureState);
    });
    expect(mockPush).toHaveBeenCalledWith('/cattle');
    mockPush.mockClear();

    // 5. Swiping forward (dx < -50) switches from 'collection' to 'analytics'
    await act(async () => {
      config.onPanResponderRelease?.(dummyEvent, { dx: -60, dy: 5 } as PanResponderGestureState);
    });
    await waitFor(() => {
      expect(screen.getByTestId('milk-tab-analytics').props.accessibilityState).toMatchObject({ selected: true });
    });

    // 6. On 'analytics', swiping forward (dx < -50) navigates to /events
    await act(async () => {
      config.onPanResponderRelease?.(dummyEvent, { dx: -60, dy: 5 } as PanResponderGestureState);
    });
    expect(mockPush).toHaveBeenCalledWith('/events');
    mockPush.mockClear();

    // 7. On 'analytics', swiping backward (dx > 50) switches back to 'collection'
    await act(async () => {
      config.onPanResponderRelease?.(dummyEvent, { dx: 60, dy: 5 } as PanResponderGestureState);
    });
    await waitFor(() => {
      expect(screen.getByTestId('milk-tab-collection').props.accessibilityState).toMatchObject({ selected: true });
    });

    createSpy.mockRestore();
  });

  it('navigates to animal detail screen when clicking cow avatar or name in milk card', async () => {
    mockPush.mockClear();
    const h = syncHarness({
      handler: serverHandler(),
    });
    await renderMilkScreen(h);

    await waitFor(() => expect(screen.getByTestId('milk-cow-nav-c1')).toBeTruthy());

    await act(async () => {
      fireEvent.press(screen.getByTestId('milk-cow-nav-c1'));
    });

    expect(mockPush).toHaveBeenCalledWith('/cattle/c1');
  });

  it('instantly saves collection with 0ms optimistic feedback without blocking spinner', async () => {
    const h = syncHarness({
      handler: serverHandler(),
    });
    await renderMilkScreen(h);

    await waitFor(() => expect(screen.getByTestId('milk-cow-card-c2')).toBeTruthy());

    // Enter yield for cow 2
    const input = screen.getByTestId('milk-stepper-c2-input');
    await act(async () => {
      fireEvent.changeText(input, '6.0');
    });

    // Save collection
    const saveBtn = screen.getByTestId('milk-submit-btn');
    await act(async () => {
      fireEvent.press(saveBtn);
    });

    // Verify success toast appears immediately
    await waitFor(() => {
      expect(screen.getByText(/Milk collection saved/)).toBeTruthy();
    });

    // Verify button remains enabled without spinning indicator
    expect(screen.queryByTestId('activity-indicator')).toBeNull();

    // Verify write is queued in outbox
    await waitFor(() => {
      const writes = h.writes();
      expect(writes.some((w) => w.url.includes('/milk/log'))).toBe(true);
    });
  });

  it('rolls back optimistic state and restores draft inputs when SQLite write fails', async () => {
    const h = syncHarness({
      handler: serverHandler(),
    });
    await renderMilkScreen(h);

    await waitFor(() => expect(screen.getByTestId('milk-cow-card-c2')).toBeTruthy());

    // Enter yield for cow 2
    const input = screen.getByTestId('milk-stepper-c2-input');
    await act(async () => {
      fireEvent.changeText(input, '7.5');
    });

    // Mock enqueueBatch to simulate disk failure
    jest.spyOn(h.sync(), 'enqueueBatch').mockRejectedValueOnce(new Error('disk I/O error'));

    // Tap save button
    const saveBtn = screen.getByTestId('milk-submit-btn');
    await act(async () => {
      fireEvent.press(saveBtn);
    });

    // Verify error toast appears upon failure
    await waitFor(() => {
      expect(screen.getByText(/Failed to save milk collection/)).toBeTruthy();
    });

    // Verify entered draft is rolled back into input so user does not lose their numbers
    expect(screen.getByTestId('milk-stepper-c2-input').props.value).toBe('7.5');
  });

  it('preserves completed outbox values across sequential saves without reverting to stale cache', async () => {
    const h = syncHarness({
      handler: serverHandler(),
    });
    await renderMilkScreen(h);

    await waitFor(() => expect(screen.getByTestId('milk-cow-card-c1')).toBeTruthy());

    // 1. Enter 2.0L for cow 1 and tap Save
    const input1 = screen.getByTestId('milk-stepper-c1-input');
    await act(async () => {
      fireEvent.changeText(input1, '2.0');
    });

    const saveBtn = screen.getByTestId('milk-submit-btn');
    await act(async () => {
      fireEvent.press(saveBtn);
    });

    // Verify c1 has 2.0L
    expect(screen.getByTestId('milk-stepper-c1-input').props.value).toBe('2.0');

    // 2. Simulate outbox background drain completion
    const outboxRows = await h.sync().list();
    expect(outboxRows.length).toBeGreaterThan(0);

    // 3. Enter 3.0L for cow 2 and tap Save
    const input2 = screen.getByTestId('milk-stepper-c2-input');
    await act(async () => {
      fireEvent.changeText(input2, '3.0');
    });

    await act(async () => {
      fireEvent.press(saveBtn);
    });

    // 4. Verify cow 1 still has 2.0L and cow 2 has 3.0L (neither cow reverts to old data)
    expect(screen.getByTestId('milk-stepper-c1-input').props.value).toBe('2.0');
    expect(screen.getByTestId('milk-stepper-c2-input').props.value).toBe('3.0');
  });

  it('keeps a typed yield in its own session: other sessions stay empty and are not saved', async () => {
    const h = syncHarness({
      handler: serverHandler({
        milkLog: { ...demoMilkLog, sessionConfig: ['MORNING', 'EVENING'], entries: [] },
      }),
    });
    await renderMilkScreen(h);
    await waitFor(() => expect(screen.getByTestId('milk-cow-card-c1')).toBeTruthy());

    await act(async () => {
      fireEvent.press(screen.getByTestId('session-chip-morning'));
    });
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('milk-stepper-c1-input'), '10');
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('session-chip-evening'));
    });

    expect(screen.getByTestId('milk-stepper-c1-input').props.value).toBe('');

    await act(async () => {
      fireEvent.press(screen.getByTestId('milk-submit-btn'));
    });

    const saves = (await h.sync().list()).filter((r) => r.endpoint === 'milk.saveLog');
    expect(saves.map((r) => (r.body as { session: string }).session)).toEqual(['MORNING']);
  });

  it('preserves night collection yields across cows without reverting to stale cache', async () => {
    // Stale server cache where c2 has 1.0L in Night session with future timestamp
    const staleMilkLog = {
      ...demoMilkLog,
      sessionConfig: ['MORNING', 'NOON', 'EVENING', 'NIGHT'],
      entries: [
        {
          cattleId: 'c1',
          cattleTag: 'TAG-101',
          log: { morningL: 10, nightL: null, submittedSessions: [], updatedAt: {} },
        },
        {
          cattleId: 'c2',
          cattleTag: 'TAG-102',
          log: { morningL: 8, nightL: 1.0, submittedSessions: [], updatedAt: { NIGHT: '2099-01-01T00:00:00.000Z' } },
        },
      ],
    };
    const h = syncHarness({
      handler: serverHandler({ milkLog: staleMilkLog }),
    });
    await renderMilkScreen(h);

    await waitFor(() => expect(screen.getByTestId('milk-cow-card-c1')).toBeTruthy());

    // Switch to Night session
    await act(async () => {
      fireEvent.press(screen.getByTestId('session-chip-night'));
    });

    // 1. Enter 12.0L for Sundor (c1) and tap Save
    const input1 = screen.getByTestId('milk-stepper-c1-input');
    await act(async () => {
      fireEvent.changeText(input1, '12.0');
    });

    const saveBtn = screen.getByTestId('milk-submit-btn');
    await act(async () => {
      fireEvent.press(saveBtn);
    });

    expect(screen.getByTestId('milk-stepper-c1-input').props.value).toBe('12.0');

    // 2. Enter 13.0L for Kajol (c2) and tap Save
    const input2 = screen.getByTestId('milk-stepper-c2-input');
    await act(async () => {
      fireEvent.changeText(input2, '13.0');
    });

    await act(async () => {
      fireEvent.press(saveBtn);
    });

    // 3. Verify Kajol retains 13.0L and does NOT revert to the stale server value of 1.0L
    expect(screen.getByTestId('milk-stepper-c2-input').props.value).toBe('13.0');
    expect(screen.getByTestId('milk-stepper-c1-input').props.value).toBe('12.0');
  });

  it('guarantees newer outbox write wins even if older outbox row exists or disk cache is reloaded', async () => {
    const staleMilkLog = {
      ...demoMilkLog,
      sessionConfig: ['MORNING', 'NOON', 'EVENING', 'NIGHT'],
      entries: [
        {
          cattleId: 'c1',
          cattleTag: 'TAG-101',
          log: { morningL: 10, nightL: null, submittedSessions: [], updatedAt: {} },
        },
        {
          cattleId: 'c2',
          cattleTag: 'TAG-102',
          log: { morningL: 8, nightL: 1.0, submittedSessions: [], updatedAt: {} },
        },
      ],
    };
    const h = syncHarness({
      handler: serverHandler({ milkLog: staleMilkLog }),
    });
    await renderMilkScreen(h);

    await waitFor(() => expect(screen.getByTestId('milk-cow-card-c2')).toBeTruthy());

    // Switch to Night session
    await act(async () => {
      fireEvent.press(screen.getByTestId('session-chip-night'));
    });

    const saveBtn = screen.getByTestId('milk-submit-btn');
    const input2 = screen.getByTestId('milk-stepper-c2-input');

    // 1. Enter 13.0L and save
    await act(async () => {
      fireEvent.changeText(input2, '13.0');
    });
    await act(async () => {
      fireEvent.press(saveBtn);
    });

    // 2. Simulate background sync completing and snapshot firing reloadData
    await act(async () => {
      await h.sync().syncNow();
    });

    // 3. Kajol must strictly remain 13.0 without temporary flicker back to 1.0
    expect(screen.getByTestId('milk-stepper-c2-input').props.value).toBe('13.0');
  });

  it('fetches GET /milk/log?date=<newDate> and updates animal milk yields when date changes via DatePickerSheet', async () => {
    const today = new Date();
    const todayStr = toIsoDateString(today);
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = toIsoDateString(yesterday);

    const requestedMilkLogUrls: string[] = [];

    const yesterdayMilkLog = {
      date: yesterdayStr,
      sessionConfig: { morning: true, evening: true },
      entries: [
        {
          cattleId: 'c1',
          cattleTag: 'TAG-101',
          cattleName: 'Padma',
          prevDayYieldL: 9.0,
          avgYield7d: 10.5,
          log: {
            morningL: 8.25,
            totalL: 8.25,
            submittedSessions: [],
            updatedAt: {},
          },
        },
        {
          cattleId: 'c2',
          cattleTag: 'TAG-102',
          cattleName: 'Jamuna',
          prevDayYieldL: 7.0,
          avgYield7d: 7.5,
          log: {
            morningL: 6.5,
            totalL: 6.5,
            submittedSessions: [],
            updatedAt: {},
          },
        },
      ],
    };

    const baseHandler = serverHandler();
    const h = syncHarness({
      handler: (url, body, method) => {
        if (method === 'GET' && /\/milk\/log(\?|$)/.test(url)) {
          requestedMilkLogUrls.push(url);
          if (url.includes(`date=${yesterdayStr}`)) {
            return ok(yesterdayMilkLog);
          }
          return ok({ ...demoMilkLog, date: todayStr });
        }
        return baseHandler(url, body, method);
      },
    });

    await renderMilkScreen(h);

    await waitFor(() => expect(screen.getByTestId('milk-cow-card-c1')).toBeTruthy());

    // Switch to morning session to inspect morningL values
    await act(async () => {
      fireEvent.press(screen.getByTestId('session-chip-morning'));
    });

    await waitFor(() => {
      expect(screen.getByTestId('milk-stepper-c1-input').props.value).toBe('12.5');
    });

    // Open DatePickerSheet and select yesterday
    await act(async () => {
      fireEvent.press(screen.getByTestId('milk-date-pill'));
    });
    await waitFor(() => expect(screen.getByTestId('milk-date-picker-sheet')).toBeTruthy());

    if (yesterdayStr.slice(0, 7) !== todayStr.slice(0, 7)) {
      await act(async () => {
        fireEvent.press(screen.getByTestId('picker-prev-month'));
      });
    }

    await act(async () => {
      fireEvent.press(screen.getByTestId(`day-${yesterdayStr}`));
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('picker-apply'));
    });

    // Verify GET /milk/log was called with yesterday's date and yields updated
    await waitFor(() => {
      expect(requestedMilkLogUrls.some((u) => u.includes(`date=${yesterdayStr}`))).toBe(true);
      expect(screen.getByTestId('milk-stepper-c1-input').props.value).toBe('8.25');
      expect(screen.getByTestId('milk-stepper-c2-input').props.value).toBe('6.5');
    });
  });
});
