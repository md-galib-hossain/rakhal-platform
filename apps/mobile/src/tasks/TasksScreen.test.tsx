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
import { todayIso } from '../cattle/cattle-detail-model.ts';
import { TasksScreen } from './TasksScreen.tsx';
import { addDaysIso } from './tasks-model.ts';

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

function makeHandler(
  opts: { permissions?: string[]; tasks?: unknown[]; failTasks?: boolean; failPost?: boolean; pages?: unknown[][] } = {},
): {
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
      if (opts.pages) {
        const next = /cursor=c(\d+)/.exec(url);
        const i = next ? Number(next[1]) : 0;
        return listReply(opts.pages[i] ?? [], { hasNextPage: i + 1 < opts.pages.length, endCursor: `c${i + 1}` });
      }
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

/** True when a ScrollView sits between the node and the root: an action in there scrolls away. The guard for the
 * "footer inside the scroll" bug class that jest cannot otherwise see (LESSONS 2026-12-16). */
function hasScrollAncestor(node: { parent: unknown }): boolean {
  type Fiber = { type?: unknown; parent: Fiber | null };
  let cur = (node as Fiber).parent;
  while (cur) {
    if (cur.type === 'RCTScrollView') return true;
    cur = cur.parent;
  }
  return false;
}

const selected = (testID: string) => expect(screen.getByTestId(testID).props.accessibilityState).toMatchObject({ checked: true });

/** The search box is closed until its button is pressed. */
async function openSearch(id: string) {
  if (!screen.queryByTestId(`${id}-search`)) await fireEvent.press(screen.getByTestId(`${id}-search-open`));
  return screen.findByTestId(`${id}-search`);
}

describe('TasksScreen', () => {
  it('shows the tabs, the highlight row and the task cards with status words', async () => {
    const { seen } = await open();
    for (const key of ['all', 'mine', 'overdue', 'blocked', 'done']) {
      expect(screen.getByTestId(`tasks-tab-${key}`)).toBeTruthy();
    }
    expect(screen.getByTestId('tasks-tab-all').props.accessibilityState).toMatchObject({
      selected: true,
    });
    await waitFor(() => expect(screen.getByTestId('task-card-t1')).toBeTruthy());
    // First request: the All tab = open statuses, oldest first.
    const first = taskUrls(seen)[0]!;
    expect(decodeURIComponent(first)).toMatch(/status=PENDING,IN_PROGRESS,BLOCKED/);
    expect(first).toMatch(/sortOrder=asc/);
    // Slim row: title, "animal · category", relative due, and only a HIGH priority gets a word badge.
    const card = screen.getByTestId('task-card-t1');
    expect(within(card).getByText('Check heifer')).toBeTruthy();
    expect(within(card).getByText('· Lakshmi · Healthcare')).toBeTruthy();
    expect(within(card).getByText('High')).toBeTruthy();
    expect(within(card).getByText('KU', { includeHiddenElements: true })).toBeTruthy(); // assignee initials; the name lives in the detail sheet
    expect(within(screen.getByTestId('task-card-t2')).queryByText('Low')).toBeNull();
    // The list is grouped by time: t1 is long overdue, t2 is far in the future (Later).
    expect(screen.getByTestId('tasks-group-overdue')).toBeTruthy();
    expect(screen.getByTestId('tasks-group-later')).toBeTruthy();
    // Farm-wide KPI tiles from meta.highlights.
    // The figures count up to the real value (LESSONS "Values move"): wait for the final text.
    await waitFor(() => expect(screen.getByTestId('tasks-kpi-overdue-value').props.children).toBe('2'));
    await waitFor(() => expect(within(screen.getByTestId('tasks-due-today')).getByText('3')).toBeTruthy());
    await waitFor(() => expect(within(screen.getByTestId('tasks-late-rate')).getByText('13%')).toBeTruthy());
    expect(screen.getByTestId('tasks-tab-blocked').props.accessibilityLabel).toBe('Blocked, 1');
  });

  it('the Overdue tile opens the Overdue tab', async () => {
    const { seen } = await open();
    await waitFor(() => expect(screen.getByTestId('task-card-t1')).toBeTruthy());
    fireEvent.press(screen.getByTestId('tasks-kpi-overdue'));
    await waitFor(() => expect(taskUrls(seen).some((u) => /filter=overdue/.test(u))).toBe(true));
    expect(screen.getByTestId('tasks-tab-overdue').props.accessibilityState).toMatchObject({ selected: true });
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
    fireEvent.changeText(await openSearch('tasks'), 'tsk-002');
    await waitFor(() => expect(taskUrls(seen).some((u) => /search=tsk-002/.test(u))).toBe(true), {
      timeout: 3000,
    });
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
    expect(screen.getByTestId('tasks-due-today').props.accessibilityState).toMatchObject({
      selected: true,
    });
    fireEvent.press(screen.getByTestId('tasks-due-today'));
    await waitFor(() =>
      expect(screen.getByTestId('tasks-due-today').props.accessibilityState).toMatchObject({
        selected: false,
      }),
    );
  });

  it('an empty list shows the empty state; with a search it offers to clear', async () => {
    await open({ tasks: [] });
    expect(await screen.findByTestId('tasks-empty')).toBeTruthy();
    fireEvent.changeText(await openSearch('tasks'), 'zzz');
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
    await act(async () => {
      fireEvent.press(screen.getByTestId('tasks-create-due-tomorrow'));
    });
    await waitFor(() => selected('tasks-create-due-tomorrow'));
    await screen.findByTestId('tasks-create-category-HEALTHCARE');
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
    const [ty, tm, td] = addDaysIso(todayIso(), 1).split('-').map(Number);
    expect(body.dueAt).toBe(new Date(ty!, tm! - 1, td!, 9, 0, 0).toISOString());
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
    expect(screen.getAllByText('বিলম্বিত').length).toBeGreaterThan(0);
  });

  it('the create sheet footer is pinned: Cancel and Create task have no scroll view above them', async () => {
    await open();
    await waitFor(() => expect(screen.getByTestId('task-card-t1')).toBeTruthy());
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('tasks-add')),
      () => expect(screen.getByTestId('tasks-create-save')).toBeTruthy(),
    );
    // Every field is on the form (no "More options" fold), the longest form state.
    await screen.findByTestId('tasks-create-repeat-WEEKLY');
    for (const id of ['tasks-create-save', 'tasks-create-cancel']) {
      expect(hasScrollAncestor(screen.getByTestId(id))).toBe(false);
    }
    // ...while the form fields are inside the scroll.
    expect(hasScrollAncestor(screen.getByTestId('tasks-create-repeat-WEEKLY'))).toBe(true);
  }, 30000);

  it('the filter sheet footer is pinned: Reset and Apply have no scroll view above them', async () => {
    await open();
    await waitFor(() => expect(screen.getByTestId('task-card-t1')).toBeTruthy());
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('tasks-filters-button')),
      () => expect(screen.getByTestId('tasks-filter-apply')).toBeTruthy(),
    );
    for (const id of ['tasks-filter-apply', 'tasks-filter-reset']) {
      expect(hasScrollAncestor(screen.getByTestId(id))).toBe(false);
    }
    expect(hasScrollAncestor(screen.getByTestId('tasks-filter-category-FEEDING'))).toBe(true);
  }, 30000);

  it('the task detail sheet actions are pinned: Mark complete has no scroll view above it', async () => {
    await open();
    await screen.findByTestId('task-card-t1');
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('task-card-t1')),
      () => expect(screen.getByTestId('btn-complete-task')).toBeTruthy(),
    );
    expect(hasScrollAncestor(screen.getByTestId('btn-complete-task'))).toBe(false);
    expect(hasScrollAncestor(screen.getByTestId('btn-snooze-task'))).toBe(false);
  }, 30000);

  it('uses infinite scroll: no Load more button, the next page loads when the end is reached', async () => {
    const page1 = [task({ id: 'p1', name: 'First page task' })];
    const page2 = [task({ id: 'p2', name: 'Second page task' })];
    const { seen } = await open({ pages: [page1, page2] });
    await screen.findByTestId('task-card-p1');
    expect(screen.queryByText('Load more')).toBeNull();
    expect(screen.queryByTestId('tasks-load-more')).toBeNull();
    await act(async () => {
      screen.getByTestId('tasks-list').props.onEndReached?.({ distanceFromEnd: 0 });
    });
    await screen.findByTestId('task-card-p2');
    expect(taskUrls(seen).some((u) => /cursor=c1/.test(u))).toBe(true);
  });

  it('page format: one sticky block (title + New task, search, chips) with fog and no border', async () => {
    await open();
    await screen.findByTestId('task-card-t1');
    expect(screen.getByTestId("tasks-list").props.stickyHeaderIndices).toEqual([1]);
    const block = screen.getByTestId('tasks-sticky-controls');
    // KPI tiles are NOT in the sticky block (they scroll away); the add button, search and chips are.
    expect(within(block).getByTestId('tasks-add')).toBeTruthy();
    expect(within(block).getByTestId('tasks-search-open')).toBeTruthy();
    expect(within(block).getByTestId('tasks-tab-all')).toBeTruthy();
    expect(within(block).queryByTestId('tasks-kpis')).toBeNull();
    expect(screen.getByTestId('tasks-sticky-fog')).toBeTruthy();
    const flat = JSON.stringify(block.props.style ?? {});
    expect(flat).not.toContain('borderBottomWidth');
  });

  it('the create sheet marks required fields with * and optional ones as optional', async () => {
    await open();
    await waitFor(() => expect(screen.getByTestId('task-card-t1')).toBeTruthy());
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('tasks-add')),
      () => expect(screen.getByTestId('tasks-create-save')).toBeTruthy(),
    );
    expect(screen.getByTestId('tasks-create-legend')).toBeTruthy();
    expect(screen.getByText('Task name *', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getAllByText(/\(optional\)/, { includeHiddenElements: true }).length).toBeGreaterThanOrEqual(5);
    expect(screen.queryByText('More options')).toBeNull();
  }, 30000);
});
