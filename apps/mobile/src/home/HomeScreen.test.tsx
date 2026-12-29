import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { HomeScreen } from './HomeScreen.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
  },
}));

afterEach(() => {
  (router.push as jest.Mock).mockClear();
  restoreMount();
});

const cattleRows = [
  {
    id: 'c1',
    tagNumber: 'BD-001',
    name: 'Rupa',
    gender: 'FEMALE',
    herdStatus: 'ACTIVE',
    animalCategory: 'COW',
    productionStatus: 'MILKING',
    lactationStage: 'FRESH',
    reproductiveStatus: 'OPEN',
    healthStatus: 'HEALTHY',
  },
  {
    id: 'c2',
    tagNumber: 'BD-002',
    name: 'Shona',
    gender: 'FEMALE',
    herdStatus: 'ACTIVE',
    animalCategory: 'HEIFER',
    reproductiveStatus: 'BRED_AWAITING_CONFIRMATION',
    healthStatus: 'SICK',
  },
  {
    id: 'c3',
    tagNumber: 'BD-003',
    name: 'Raja',
    gender: 'MALE',
    herdStatus: 'ACTIVE',
    animalCategory: 'BULL',
    healthStatus: 'HEALTHY',
  },
];

const herdStatusPayload = {
  totalActive: 3,
  categoryBreakdown: { calf: 0, heifer: 1, cow: 1, bull: 1, steer: 0 },
  productionBreakdown: { milking: 1, dry: 0, fresh: 1 },
  reproductiveBreakdown: { open: 1, inseminated: 1, pregnant: 0, dryPeriod: 0 },
  healthBreakdown: { healthy: 2, sick: 1, inTreatment: 0, withholding: 0 },
  disposedBreakdown: { total: 4, sold: 2, culled: 1, deceased: 1 },
  fatteningCount: 2,
  repeatBreederCount: 1,
};

const financialPayload = {
  period: '2026-12',
  income: { current: 120000, previous: 100000, changePct: 20 },
  expenses: { current: 45000, previous: 40000, changePct: 12.5 },
  profit: { current: 75000, previous: 60000, changePct: 25 },
};

const weatherPayload = {
  tempC: 29,
  humidityPct: 68,
};

/** A local day relative to today; `23` keeps a "today" task from being late whenever the test runs. */
const dueOn = (dayOffset: number) => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, 23, 59, 59).toISOString();
};

const task = (id: string, name: string, dayOffset: number, status = 'PENDING') => ({
  id,
  name,
  status,
  dueAt: dueOn(dayOffset),
  completedAt: null,
});

const defaultTasks = [task('t1', 'Morning Vaccination', 0)];

function makeServer(permissions: string[] = ['*'], taskRows: unknown[] = defaultTasks): Handler {
  return (url, _body, method) => {
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Green Valley Dairy', slug: 'gv', role: 'OWNER' }]);
    if (method === 'GET' && /\/cattle(\?|$)/.test(url)) return ok(cattleRows);
    if (method === 'GET' && url.includes('/dashboard/herd-status')) return ok(herdStatusPayload);
    if (method === 'GET' && url.includes('/dashboard/financial-snapshot')) return ok(financialPayload);
    if (method === 'GET' && url.includes('/dashboard/weather')) return ok(weatherPayload);
    if (method === 'GET' && url.includes('/tasks')) return ok(taskRows);
    if (method === 'GET' && url.includes('/milk/log')) {
      return ok({
        entries: [
          {
            cattleId: 'c1',
            tag: 'BD-001',
            name: 'Rupa',
            avgYield7d: 12,
            prevDayYieldL: 12,
            log: { morningL: 8.5, eveningL: 6.5 },
          },
        ],
      });
    }
    if (method === 'GET') return ok([]);
    return ok({ ok: true });
  };
}

describe('HomeScreen', () => {
  it('renders header, banner weather + total + disposed, quick overview, tasks, milk summary sparkline, farm activity, and states', async () => {
    const h = syncHarness({ handler: makeServer(['*']) });
    const view = await mount(
      <h.Tree>
        <HomeScreen />
      </h.Tree>,
    );

    await waitFor(() => expect(screen.getByTestId('home-hero-total-count')).toHaveTextContent('3'));
    expect(screen.getByTestId('home-user-greeting')).toBeTruthy();
    expect(screen.getByTestId('home-hero-banner')).toBeTruthy();
    expect(screen.queryByTestId('home-brand-logo')).toBeNull();
    expect(screen.queryByTestId('home-farm-title')).toBeNull();

    await waitFor(() => expect(screen.getByTestId('home-banner-weather')).toHaveTextContent(/29°C · 68% RH/));
    expect(screen.getByTestId('home-disposed-summary')).toHaveTextContent(/4 Disposed/);

    // Quick Overview: 5 categories + Milk Today (no Total Cattle duplicate)
    expect(screen.getByTestId('home-category-COW')).toBeTruthy();
    expect(screen.getByTestId('home-category-HEIFER')).toBeTruthy();
    expect(screen.getByTestId('home-category-BULL')).toBeTruthy();
    expect(screen.getByTestId('home-category-CALF')).toBeTruthy();
    expect(screen.getByTestId('home-category-STEER')).toBeTruthy();
    expect(screen.getByTestId('home-pulse-milk')).toHaveTextContent(/15 L/);

    // Today's Tasks
    expect(screen.getByTestId('home-todays-tasks')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('task-card-title-t1')).toHaveTextContent('Morning Vaccination'));

    // Milk Summary (7-day total + sparkline) & Farm Activity
    expect(screen.getByTestId('home-milk-7d-total')).toHaveTextContent(/87 L/);
    expect(screen.getByTestId('home-milk-sparkline')).toBeTruthy();
    expect(screen.getByTestId('home-farm-activity')).toBeTruthy();

    await waitFor(() => expect(screen.getByTestId('home-finance-net')).toHaveTextContent(/৳75,000/));
    await fireEvent.press(screen.getByTestId('home-financial-snapshot'));
    expect(router.push).toHaveBeenLastCalledWith('/finance');

    // Livestock State: 9 tiles
    expect(screen.getByTestId('home-state-sick')).toBeTruthy();
    expect(screen.getByTestId('home-state-inseminated')).toBeTruthy();
    expect(screen.getByTestId('home-state-repeatBreeder')).toBeTruthy();
    expect(screen.getByTestId('home-state-fattening')).toBeTruthy();

    await view.unmount();
  });

  it('navigates to /cattle, /milk, and /tasks when tapping tiles and buttons', async () => {
    const h = syncHarness({ handler: makeServer(['*']) });
    const view = await mount(
      <h.Tree>
        <HomeScreen />
      </h.Tree>,
    );

    await waitFor(() => expect(screen.getByTestId('home-hero-total-count')).toHaveTextContent('3'));

    await waitFor(() => expect(screen.getByTestId('task-card-t1')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('home-hero-total'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/(tabs)/cattle', params: { filter: 'ALL' } });

    await fireEvent.press(screen.getByTestId('home-category-BULL'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/(tabs)/cattle', params: { filter: 'BULL' } });

    await fireEvent.press(screen.getByTestId('home-pulse-milk'));
    expect(router.push).toHaveBeenCalledWith('/(tabs)/milk');

    await fireEvent.press(screen.getByTestId('task-card-t1'));
    expect(router.push).toHaveBeenCalledWith('/tasks');

    await fireEvent.press(screen.getByTestId('home-state-inseminated'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/(tabs)/cattle', params: { filter: 'INSEMINATED' } });

    await waitFor(() => expect(screen.getByTestId('home-finance-net')).toHaveTextContent(/৳75,000/));
    await view.unmount();
  });

  it('hides Financial Snapshot row when user lacks finance.read or dashboard.read', async () => {
    const h = syncHarness({ handler: makeServer(['cattle.read', 'milk.read']) });
    const view = await mount(
      <h.Tree>
        <HomeScreen />
      </h.Tree>,
    );

    await waitFor(() => expect(screen.getByTestId('home-hero-total-count')).toHaveTextContent('3'));
    expect(screen.queryByTestId('home-financial-snapshot')).toBeNull();
    expect(screen.getByTestId('home-activity-pending-tasks')).toBeTruthy();
    await view.unmount();
  });

  it('shows three task rows, late ones first, and a row for the rest', async () => {
    const rows = [
      task('today-a', 'Feed calves', 0),
      task('future', 'Next week job', 3),
      task('late-b', 'Hoof check', -1),
      task('late-a', 'Deworming', -2),
      task('today-b', 'Clean shed', 0),
      task('gone', 'Dropped job', -1, 'CANCELLED'),
    ];
    const h = syncHarness({ handler: makeServer(['*'], rows) });
    const view = await mount(
      <h.Tree>
        <HomeScreen />
      </h.Tree>,
    );

    await waitFor(() => expect(screen.getByTestId('home-tasks-overdue-count')).toHaveTextContent('2 overdue'));
    expect(screen.getByTestId('home-tasks-today-count')).toHaveTextContent('2 due today');
    expect(screen.getByTestId('home-tasks-done-count')).toHaveTextContent('0 of 2 done today');
    const shown = screen.getAllByTestId(/^task-card-title-/).map((node) => node.props.testID);
    expect(shown.slice(0, 2)).toEqual(['task-card-title-late-a', 'task-card-title-late-b']);
    expect(shown).toHaveLength(3);
    expect(screen.queryByText('Next week job')).toBeNull();
    expect(screen.queryByText('Dropped job')).toBeNull();

    await fireEvent.press(screen.getByTestId('home-tasks-more'));
    expect(router.push).toHaveBeenCalledWith('/tasks');
    await view.unmount();
  });

  it('says all caught up when nothing is late or due today', async () => {
    const h = syncHarness({ handler: makeServer(['*'], [task('future', 'Next week job', 3)]) });
    const view = await mount(
      <h.Tree>
        <HomeScreen />
      </h.Tree>,
    );

    await waitFor(() => expect(screen.getByTestId('home-hero-total-count')).toHaveTextContent('3'));
    expect(screen.getByTestId('home-tasks-caught-up')).toBeTruthy();
    expect(screen.queryByTestId('home-tasks-summary')).toBeNull();
    expect(screen.queryByTestId('home-tasks-more')).toBeNull();
    await view.unmount();
  });
});
