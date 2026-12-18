/**
 * TasksScreen component tests (WP12, T2): mounted over the real auth + sync harnesses with a scripted fetch, in the
 * Inventory / Events screen test style. Envelope mocks use the REAL shape: flat `data` array, sibling `meta` with the
 * cursor and (first page only) `highlights`.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { fail, ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { ToastProvider } from '../components/feedback/Toast.tsx';
import { TasksScreen } from './TasksScreen.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(restoreMount);

const FAR_PAST = '2020-01-01T03:00:00.000Z';
const FAR_FUTURE = '2099-01-01T03:00:00.000Z';

function task(patch: Record<string, unknown>) {
  return {
    id: 't1',
    reference: 'TSK-001',
    name: 'Check heifer',
    details: null,
    category: 'HEALTHCARE',
    priority: 'HIGH',
    status: 'PENDING',
    displayStatus: 'overdue',
    dueAt: FAR_PAST,
    overdueByHours: 48,
    recurring: false,
    recurrenceType: null,
    assignedToId: 'u1',
    assignedTo: { id: 'u1', name: 'Karim Uddin' },
    relatedCattleId: 'c1',
    cattleIds: [],
    relatedCattle: { id: 'c1', tagNumber: 'A-101', name: 'Lakshmi' },
    cattleTags: [],
    history: [],
    completedAt: null,
    completionNote: null,
    cancelledAt: null,
    ...patch,
  };
}

const TASKS = [
  task({}),
  task({
    id: 't2',
    reference: 'TSK-002',
    name: 'Order feed',
    category: 'FEEDING',
    priority: 'LOW',
    displayStatus: 'pending',
    dueAt: FAR_FUTURE,
    overdueByHours: null,
    assignedToId: null,
    assignedTo: null,
    relatedCattleId: null,
    relatedCattle: null,
    recurring: true,
    recurrenceType: 'WEEKLY',
  }),
];

const HIGHLIGHTS = { dueToday: 3, overdue: 2, blocked: 1, lateCompletionRatePct: 12.5 };

function listReply(list: unknown[], meta: Record<string, unknown> = {}) {
  return {
    status: 200,
    json: {
      success: true,
      data: list,
      meta: {
        count: list.length,
        limit: 20,
        hasNextPage: false,
        hasPreviousPage: false,
        startCursor: null,
        endCursor: null,
        highlights: HIGHLIGHTS,
        ...meta,
      },
    },
  };
}

interface Seen {
  urls: string[];
  posts: { url: string; body: unknown }[];
}

function makeHandler(opts: { permissions?: string[]; tasks?: unknown[]; failTasks?: boolean; failPost?: boolean } = {}): {
  handler: Handler;
  seen: Seen;
} {
  const perms = opts.permissions ?? ['*'];
  const seen: Seen = { urls: [], posts: [] };
  const handler: Handler = (url, body, method) => {
    seen.urls.push(url);
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions: perms });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo-farm', role: 'OWNER' }]);
    if (method === 'POST' && /\/tasks$/.test(url)) {
      if (opts.failPost) return fail(400, 'Assignee must be a member of this farm');
      seen.posts.push({ url, body });
      return ok(task({ id: 'new-1', name: 'Made on phone' }));
    }
    if (method === 'GET' && /\/settings\/team/.test(url)) {
      return ok({ members: [{ id: 'u1', name: 'Karim Uddin', status: 'active' }] });
    }
    if (method === 'GET' && /\/tasks(\?|$)/.test(url)) {
      if (opts.failTasks) return 'network';
      return listReply(opts.tasks ?? TASKS);
    }
    if (method === 'GET') return ok([]);
    return ok({ ok: true });
  };
  return { handler, seen };
}

async function open(opts: Parameters<typeof makeHandler>[0] = {}, locale: 'en' | 'bn' = 'en') {
  const { handler, seen } = makeHandler(opts);
  const h = syncHarness({ handler });
  await mount(
    <h.Tree>
      <ToastProvider>
        <TasksScreen />
      </ToastProvider>
    </h.Tree>,
    { locale },
  );
  await waitFor(() => expect(screen.getByTestId('screen-tasks')).toBeTruthy());
  return { h, seen };
}

// The hub's own requests always carry `sortOrder`; the offline pull (`limit=100&dueFrom..`) does not.
const taskUrls = (seen: Seen) => seen.urls.filter((u) => /\/tasks\?/.test(u) && /sortOrder=/.test(u));

// The first taps right after a sheet opens can be swallowed while it animates in (same helper as the Inventory tests).
async function tapUntil(tap: () => void, check: () => void, tries = 4): Promise<void> {
  let lastError: unknown = null;
  for (let i = 0; i < tries; i += 1) {
    tap();
    try {
      await waitFor(check, { timeout: 1500 });
      return;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

const selected = (testID: string) => expect(screen.getByTestId(testID).props.accessibilityState).toMatchObject({ checked: true });

describe('TasksScreen', () => {
  it('shows the tabs, the highlight row and the task cards with status words', async () => {
    const { seen } = await open();
    for (const key of ['all', 'mine', 'overdue', 'blocked', 'done']) {
      expect(screen.getByTestId(`tasks-tab-${key}`)).toBeTruthy();
    }
    expect(screen.getByTestId('tasks-tab-all').props.accessibilityState).toMatchObject({ selected: true });
    await waitFor(() => expect(screen.getByTestId('task-card-t1')).toBeTruthy());
    // First request: the All tab = open statuses, oldest first.
    const first = taskUrls(seen)[0]!;
    expect(decodeURIComponent(first)).toMatch(/status=PENDING,IN_PROGRESS,BLOCKED/);
    expect(first).toMatch(/sortOrder=asc/);
    // Colour is never the only signal: the status and priority words are on the card.
    const card = screen.getByTestId('task-card-t1');
    expect(within(card).getByText('Overdue')).toBeTruthy();
    expect(within(card).getByText('High')).toBeTruthy();
    expect(within(card).getByText('A-101 — Lakshmi')).toBeTruthy();
    expect(within(card).getByText('Karim Uddin')).toBeTruthy();
    expect(within(screen.getByTestId('task-card-t2')).getByText('Repeats')).toBeTruthy();
    expect(within(screen.getByTestId('task-card-t2')).getByText('Unassigned')).toBeTruthy();
    // Farm-wide counters from meta.highlights (Overdue / Blocked on the chips, Due today + late rate in the row).
    expect(within(screen.getByTestId('tasks-due-today')).getByText('3')).toBeTruthy();
    expect(within(screen.getByTestId('tasks-late-rate')).getByText('13%')).toBeTruthy();
    expect(screen.getByTestId('tasks-tab-overdue').props.accessibilityLabel).toBe('Overdue, 2');
    expect(screen.getByTestId('tasks-tab-blocked').props.accessibilityLabel).toBe('Blocked, 1');
  });

  it('switching tab asks the server for that view', async () => {
    const { seen } = await open();
    await waitFor(() => expect(screen.getByTestId('task-card-t1')).toBeTruthy());
    fireEvent.press(screen.getByTestId('tasks-tab-overdue'));
    await waitFor(() => expect(taskUrls(seen).some((u) => /filter=overdue/.test(u))).toBe(true));
    fireEvent.press(screen.getByTestId('tasks-tab-mine'));
    await waitFor(() => expect(taskUrls(seen).some((u) => /filter=my_tasks/.test(u))).toBe(true));
    fireEvent.press(screen.getByTestId('tasks-tab-done'));
    await waitFor(() => expect(taskUrls(seen).some((u) => /status=COMPLETED/.test(u) && /sortOrder=desc/.test(u))).toBe(true));
  });

  it('search hits the server search param after the debounce', async () => {
    const { seen } = await open();
    await waitFor(() => expect(screen.getByTestId('task-card-t1')).toBeTruthy());
    fireEvent.changeText(screen.getByTestId('tasks-search'), 'tsk-002');
    await waitFor(() => expect(taskUrls(seen).some((u) => /search=tsk-002/.test(u))).toBe(true), { timeout: 3000 });
  });

  it('the filter sheet sends category and priority and shows a count badge', async () => {
    const { seen } = await open();
    await waitFor(() => expect(screen.getByTestId('task-card-t1')).toBeTruthy());
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('tasks-filters-button')),
      () => expect(screen.getByTestId('tasks-filter-apply')).toBeTruthy(),
    );
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('tasks-filter-category-FEEDING')),
      () => selected('tasks-filter-category-FEEDING'),
    );
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('tasks-filter-priority-LOW')),
      () => selected('tasks-filter-priority-LOW'),
    );
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('tasks-filter-apply')),
      () => expect(taskUrls(seen).join('\n')).toMatch(/category=FEEDING[^\n]*priority=LOW|priority=LOW[^\n]*category=FEEDING/),
    );
    expect(within(screen.getByTestId('tasks-filter-count')).getByText('2')).toBeTruthy();
  });

  it('Due today shortcut sets the date range (and toggles off)', async () => {
    const { seen } = await open();
    await waitFor(() => expect(screen.getByTestId('task-card-t1')).toBeTruthy());
    fireEvent.press(screen.getByTestId('tasks-due-today'));
    await waitFor(() => expect(taskUrls(seen).some((u) => /dueFrom=/.test(u) && /dueTo=/.test(u))).toBe(true));
    expect(screen.getByTestId('tasks-due-today').props.accessibilityState).toMatchObject({ selected: true });
    fireEvent.press(screen.getByTestId('tasks-due-today'));
    await waitFor(() =>
      expect(screen.getByTestId('tasks-due-today').props.accessibilityState).toMatchObject({ selected: false }),
    );
  });

  it('an empty list shows the empty state; with a search it offers to clear', async () => {
    await open({ tasks: [] });
    expect(await screen.findByTestId('tasks-empty')).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('tasks-search'), 'zzz');
    expect(await screen.findByTestId('tasks-empty-filtered', undefined, { timeout: 3000 })).toBeTruthy();
  });

  it('a failed first load is the error state with retry', async () => {
    await open({ failTasks: true });
    expect(await screen.findByTestId('tasks-error')).toBeTruthy();
  });

  it('a card opens the shared task detail sheet', async () => {
    await open();
    await screen.findByTestId('task-card-t1');
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('task-card-t1')),
      () => expect(screen.getByTestId('task-detail-sheet')).toBeTruthy(),
    );
  });

  it('hides New task without task.create', async () => {
    await open({ permissions: ['task.read'] });
    await waitFor(() => expect(screen.getByTestId('task-card-t1')).toBeTruthy());
    expect(screen.queryByTestId('tasks-add')).toBeNull();
  });

  it('creating a task validates the name, then POSTs /tasks without a farmId and reloads', async () => {
    const { seen } = await open();
    await waitFor(() => expect(screen.getByTestId('task-card-t1')).toBeTruthy());
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('tasks-add')),
      () => expect(screen.getByTestId('tasks-create-save')).toBeTruthy(),
    );
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('tasks-create-save')),
      () => expect(screen.getByText('Enter a task name.')).toBeTruthy(),
    );
    expect(seen.posts).toHaveLength(0);

    await act(async () => {
      fireEvent.changeText(screen.getByTestId('tasks-create-name'), 'Made on phone');
    });
    for (const id of ['tasks-create-category-HEALTHCARE', 'tasks-create-priority-HIGH', 'tasks-create-repeat-WEEKLY']) {
      await act(async () => {
        fireEvent.press(screen.getByTestId(id));
      });
      await waitFor(() => selected(id));
    }
    const before = taskUrls(seen).length;
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('tasks-create-save')),
      () => expect(seen.posts).toHaveLength(1),
    );
    const body = seen.posts[0]!.body as Record<string, unknown>;
    expect(body.name).toBe('Made on phone');
    expect(body.category).toBe('HEALTHCARE');
    expect(body.priority).toBe('HIGH');
    expect(body.recurring).toBe(true);
    expect(body.recurrenceType).toBe('WEEKLY');
    expect(typeof body.dueAt).toBe('string');
    expect('farmId' in body).toBe(false);
    // The list reloads and the toast confirms.
    await waitFor(() => expect(taskUrls(seen).length).toBeGreaterThan(before));
    expect(await screen.findByText('Task created')).toBeTruthy();
  }, 30000);

  it('a server error keeps the create sheet open and shows the message', async () => {
    const { seen } = await open({ failPost: true });
    await waitFor(() => expect(screen.getByTestId('task-card-t1')).toBeTruthy());
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('tasks-add')),
      () => expect(screen.getByTestId('tasks-create-name')).toBeTruthy(),
    );
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('tasks-create-name'), 'X');
    });
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('tasks-create-save')),
      () => expect(screen.getByText('Assignee must be a member of this farm')).toBeTruthy(),
    );
    expect(screen.getByTestId('tasks-create-name')).toBeTruthy();
    expect(seen.posts).toHaveLength(0);
  }, 30000);

  it('renders in Bangla', async () => {
    await open({}, 'bn');
    expect(await screen.findByText('আমার')).toBeTruthy();
    expect(screen.getByText('বিলম্বিত')).toBeTruthy();
  });
});
