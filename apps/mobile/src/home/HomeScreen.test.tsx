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

function makeServer(permissions: string[] = ['*']): Handler {
  return (url, _body, method) => {
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Green Valley Dairy', slug: 'gv', role: 'OWNER' }]);
    if (method === 'GET' && /\/cattle(\?|$)/.test(url)) return ok(cattleRows);
    if (method === 'GET' && url.includes('/dashboard/herd-status')) return ok(herdStatusPayload);
    if (method === 'GET' && url.includes('/dashboard/financial-snapshot')) return ok(financialPayload);
    if (method === 'GET' && url.includes('/milk/log')) {
      return ok({
        entries: [
          {
            cattleId: 'c1',
            tag: 'BD-001',
            name: 'Rupa',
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
  it('renders farm greeting, hero total, disposed summary, categories, states, pulse, and financial snapshot', async () => {
    const h = syncHarness({ handler: makeServer(['*']) });
    const view = await mount(
      <h.Tree>
        <HomeScreen />
      </h.Tree>,
    );

    await waitFor(() => expect(screen.getByTestId('home-hero-total-count')).toHaveTextContent('3'));
    expect(screen.getByTestId('home-farm-title')).toHaveTextContent('Green Valley Dairy');
    expect(screen.getByTestId('sync-pill')).toBeTruthy();
    expect(screen.getByTestId('home-disposed-summary')).toHaveTextContent(/Disposed: 4/);
    expect(screen.getByTestId('home-disposed-summary')).toHaveTextContent(/Sold 2/);
    expect(screen.getByTestId('home-category-COW')).toBeTruthy();
    expect(screen.getByTestId('home-category-BULL')).toBeTruthy();
    expect(screen.getByTestId('home-state-sick')).toBeTruthy();
    expect(screen.getByTestId('home-state-inseminated')).toBeTruthy();
    expect(screen.getByTestId('home-state-repeatBreeder')).toBeTruthy();
    expect(screen.getByTestId('home-state-fattening')).toBeTruthy();
    expect(screen.getByTestId('home-pulse-milk')).toHaveTextContent(/15 L/);

    await waitFor(() => expect(screen.getByTestId('home-finance-income')).toHaveTextContent('৳1,20,000'));
    expect(screen.getByTestId('home-finance-expense')).toHaveTextContent('৳45,000');
    expect(screen.getByTestId('home-finance-net')).toHaveTextContent('৳75,000');
    view.unmount();
  });

  it('navigates to /cattle with filter param when tapping hero, category, and state tiles', async () => {
    const h = syncHarness({ handler: makeServer(['*']) });
    const view = await mount(
      <h.Tree>
        <HomeScreen />
      </h.Tree>,
    );

    await waitFor(() => expect(screen.getByTestId('home-hero-total-count')).toHaveTextContent('3'));

    fireEvent.press(screen.getByTestId('home-hero-total'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/(tabs)/cattle', params: { filter: 'ALL' } });

    fireEvent.press(screen.getByTestId('home-category-BULL'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/(tabs)/cattle', params: { filter: 'BULL' } });

    fireEvent.press(screen.getByTestId('home-state-inseminated'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/(tabs)/cattle', params: { filter: 'INSEMINATED' } });
    await waitFor(() => expect(screen.getByTestId('home-finance-income')).toBeTruthy());
    view.unmount();
  });

  it('hides Financial Snapshot when user lacks finance.read or dashboard.read', async () => {
    const h = syncHarness({ handler: makeServer(['cattle.read', 'milk.read']) });
    const view = await mount(
      <h.Tree>
        <HomeScreen />
      </h.Tree>,
    );

    await waitFor(() => expect(screen.getByTestId('home-hero-total-count')).toHaveTextContent('3'));
    expect(screen.queryByTestId('home-financial-snapshot')).toBeNull();
    view.unmount();
  });
});
