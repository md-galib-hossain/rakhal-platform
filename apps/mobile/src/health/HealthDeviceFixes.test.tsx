/** Bugs found on a device (T-20261231-galib-06): repeated pages, a retry that reloads half the page, wording. */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ToastProvider } from '../components/feedback/Toast.tsx';
import { fail, ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { HealthScreen } from './HealthScreen.tsx';
import type { HealthTab } from './tab-view.ts';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(async () => {
  await act(async () => {});
  restoreMount();
});

const COW = { id: 'c1', tagNumber: 'A-101', name: 'Lakshmi' };
const sickCase = (id: string) => ({
  id,
  caseCode: id,
  cattle: COW,
  condition: 'MASTITIS',
  priority: 'MEDIUM',
  status: 'ACTIVE',
  careType: 'CURATIVE',
  shedName: null,
  startDate: new Date().toISOString(),
  tasks: [],
  symptoms: [],
});
const round = (key: string, status = 'RUNNING') => ({
  roundKey: key,
  healthPlan: { id: 'p1', name: 'FMD vaccine' },
  startDate: '2026-12-01',
  animalCount: 2,
  stepsTotal: 4,
  stepsDone: 0,
  stepsOverdue: 2,
  status,
});
const plan = (id: string) => ({ id, name: `Plan ${id}`, category: 'TREATMENT', cycleLengthDays: 1, steps: [], stats: { kind: 'TREATMENT' } });
const paged = (data: unknown[], cursor: string | null = null) => ({
  status: 200,
  json: { success: true, data, meta: { hasNextPage: cursor !== null, endCursor: cursor } },
});

function server(opts: { permissions?: string[]; releasable?: boolean; downOnce?: string } = {}) {
  const urls: string[] = [];
  const posts: string[] = [];
  let down = opts.downOnce !== undefined;
  const handler: Handler = (url, _body, method) => {
    urls.push(url);
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions: opts.permissions ?? ['*'] });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo', role: 'OWNER' }]);
    if (method !== 'GET') {
      posts.push(url.slice(url.indexOf('/health/')));
      return ok({ id: 'w1' });
    }
    // Offline until the test asks for a retry.
    if (down && (url.includes(opts.downOnce!) || url.includes('/health/summary'))) return 'network';
    const second = url.includes('cursor=');
    if (url.includes('/health/summary')) return ok({ sick: { cases: 1, animals: 1 }, herd: { animals: 4, healthy: 3, healthyPct: 75 }, due: { animals: 0 }, work: { late: 2 }, withholding: { animals: 1 } });
    // Page 2 repeats the last row of page 1, as a list that moved between two requests does.
    if (url.includes('/health/sick-bay')) return second ? paged([sickCase('h1'), sickCase('h2')]) : paged([sickCase('h1')], 'n1');
    if (url.includes('/health/rounds')) {
      if (url.includes('status=FINISHED')) return paged([round('app:9', 'FINISHED')]);
      return second ? paged([round('app:1'), round('app:2')]) : paged([round('app:1')], 'n1');
    }
    if (url.includes('/health/plans')) return second ? paged([plan('p1'), plan('p2')]) : paged([plan('p1')], 'n1');
    if (url.includes('/health/withholding')) {
      return paged([
        { cattle: COW, milkHeld: true, meatHeld: false, milkUntil: '2026-12-01T00:00:00.000Z', releasable: opts.releasable ?? true, withdrawalIds: ['w1', 'w2'] },
      ]);
    }
    if (url.includes('/health/cases/h1')) return ok({ ...sickCase('h1'), condition: null, treatmentLogs: [], healthUpdates: [], summary: null });
    if (url.includes('/health/tasks')) return paged([]);
    return fail(404);
  };
  return { handler, urls, posts, reconnect: () => (down = false) };
}

async function open(handler: Handler, tab?: HealthTab) {
  const h = syncHarness({ handler });
  await mount(
    <h.Tree>
      <ToastProvider>
        <HealthScreen requestedTab={tab} />
      </ToastProvider>
    </h.Tree>,
  );
}

const press = async (id: string) => {
  await act(async () => {
    fireEvent.press(screen.getByTestId(id));
  });
};

const shown = (id: string) => waitFor(() => expect(screen.getByTestId(id)).toBeTruthy());

/** The list's own `onEndReached`, as the native scroller holds it: a fast fling calls it again before React renders. */
function endReached(testID: string): () => void {
  let node: ReturnType<typeof screen.getByTestId> | null = screen.getByTestId(testID);
  while (node && typeof node.props.onEndReached !== 'function') node = node.parent;
  if (!node) throw new Error(`no onEndReached above ${testID}`);
  return node.props.onEndReached as () => void;
}

describe.each([
  ['sick', 'health-list', 'health-case-h1', 'health-case-h2', '/health/sick-bay'],
  ['work', 'health-work-list', 'health-round-app:1', 'health-round-app:2', '/health/rounds'],
  ['plans', 'plans-list', 'plan-row-p1', 'plan-row-p2', '/health/plans'],
] as const)('%s list paging', (tab, list, first, second, path) => {
  it('asks for a cursor once and shows no row twice', async () => {
    const api = server();
    await open(api.handler, tab);
    await shown(first);
    const fire = endReached(list);
    await act(async () => {
      fire();
      fire();
      fire();
    });
    await shown(second);
    // A late event still holding the old cursor.
    await act(async () => fire());
    expect(api.urls.filter((u) => u.includes(path) && u.includes('cursor=n1'))).toHaveLength(1);
    expect(screen.getAllByTestId(first)).toHaveLength(1);
  });
});

describe('one retry reloads the whole page', () => {
  it.each([
    ['work', '/health/rounds', 'health-work-error', 'health-round-app:1'],
    ['plans', '/health/plans', 'plans-offline', 'plan-row-p1'],
  ] as const)('%s', async (tab, path, error, row) => {
    const api = server({ downOnce: path });
    await open(api.handler, tab);
    await shown(error);
    api.reconnect();
    await act(async () => {
      fireEvent.press(screen.getByText('Try again'));
    });
    await shown(row);
    await waitFor(() => expect(screen.getByTestId('health-tab-sick').props.accessibilityLabel).toBe('Sick animals, 1'));
    await press('health-tab-sick');
    await shown('health-held-line');
  });
});

describe('wording', () => {
  it('offers to clear the search, not filters, when only a search is active', async () => {
    const api = server();
    const handler: Handler = (url, body, method) => (url.includes('search=zz') ? paged([]) : api.handler(url, body, method));
    await open(handler);
    await shown('health-case-h1');
    await press('health-search-open');
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('health-search'), 'zz');
    });
    await shown('health-empty-filtered');
    expect(screen.getByText('Clear search')).toBeTruthy();
    expect(screen.queryByText('Clear filters')).toBeNull();
  });

  it('gives the finished view a heading', async () => {
    await open(server().handler, 'work');
    await shown('health-round-app:1');
    await press('health-work-filter');
    await press('health-work-filter-finished');
    await shown('health-round-app:9');
    expect(screen.getByRole('header', { name: 'Finished' })).toBeTruthy();
  });

  it('leaves out case rows that have nothing to say', async () => {
    await open(server().handler);
    await shown('health-case-h1');
    await press('health-case-h1');
    await shown('health-event-opened');
    expect(screen.queryByText('—')).toBeNull();
  });
});

describe('held animals', () => {
  const openHeld = async (api: ReturnType<typeof server>) => {
    await open(api.handler);
    await shown('health-held-line');
    await press('health-held-line');
    await shown('health-held-c1');
  };

  it('releases every hold of the animal after a confirmation, once', async () => {
    const api = server();
    await openHeld(api);
    await press('health-held-release-c1');
    expect(api.posts).toHaveLength(0);
    // The row's button comes first, the sheet's confirm last.
    const confirm = screen.getAllByText('Release').at(-1)!;
    await act(async () => {
      fireEvent.press(confirm);
      fireEvent.press(confirm);
    });
    await waitFor(() => expect(api.posts).toEqual(['/health/safety-withdrawals/w1/release', '/health/safety-withdrawals/w2/release']));
  });

  it('says who can release to someone without the permission', async () => {
    await openHeld(server({ permissions: ['healthcare.read'] }));
    expect(screen.queryByTestId('health-held-release-c1')).toBeNull();
    expect(screen.getByText('Date passed. A manager must release it.')).toBeTruthy();
  });

  it('offers no release before the date has passed', async () => {
    await openHeld(server({ releasable: false }));
    expect(screen.queryByTestId('health-held-release-c1')).toBeNull();
  });
});
