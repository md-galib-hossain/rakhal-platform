/** One course over the real auth + sync harness: what is listed, what is sent. */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { fail, ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { CourseSheet } from './CourseSheet.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(async () => {
  await act(async () => {});
  restoreMount();
});

const ROUND = {
  roundKey: 'app:1',
  healthPlan: { id: 'p1', name: 'FMD vaccine' },
  startDate: '2026-12-01',
  animalCount: 2,
  stepsTotal: 2,
  stepsDone: 0,
  stepsOverdue: 2,
  stepsDueToday: 0,
  status: 'RUNNING',
};

const row = (n: number) => ({
  runKey: `r${n}`,
  healthCaseId: null,
  cattle: { id: `c${n}`, tagNumber: `A-${n}` },
  overdueCount: 1,
  cells: { s1: { taskId: `t${n}`, state: 'overdue', dueDate: '2026-12-02', title: 'Dose 1' } },
});

function server(permissions: string[] = ['*'], opts: { failNextPage?: boolean; result?: object } = {}) {
  const posts: { path: string; body: unknown }[] = [];
  const handler: Handler = (url, body, method) => {
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo', role: 'OWNER' }]);
    if (method !== 'GET') {
      posts.push({ path: url.slice(url.indexOf('/health/')), body: typeof body === 'string' ? JSON.parse(body) : body });
      return ok(opts.result ?? { recorded: 2, alreadyDone: 0, failed: [], remaining: 0 });
    }
    if (url.includes('/grid')) {
      if (url.includes('cursor=')) return fail(500);
      const columns = [
        { key: 's1', dayNumber: 1, title: 'Dose 1', dueCount: 7 },
        { key: 's2', dayNumber: 3, title: 'Dose 2', dueCount: 0 },
      ];
      const rows = [1, 2].map((n) => ({ ...row(n), cells: { ...row(n).cells, s2: { taskId: `u${n}`, state: 'upcoming', dueDate: '2026-12-30', title: 'Dose 2' } } }));
      const page = ok({ round: ROUND, columns, rows });
      const meta = { hasNextPage: true, endCursor: 'c2' };
      return opts.failNextPage && typeof page !== 'string' ? { ...page, json: { ...(page.json as object), meta } } : page;
    }
    return ok([]);
  };
  return { handler, posts };
}

async function openCourse(handler: Handler, onNotice = jest.fn()) {
  const h = syncHarness({ handler });
  await mount(
    <h.Tree>
      <CourseSheet roundKey="app:1" onClose={jest.fn()} onChanged={jest.fn()} onNotice={onNotice} />
    </h.Tree>,
  );
  await waitFor(() => expect(screen.getByTestId('health-step-t1')).toBeTruthy());
  return onNotice;
}

const press = async (id: string) => {
  await act(async () => {
    fireEvent.press(screen.getByTestId(id));
  });
};

const confirm = async () => {
  await act(async () => {
    fireEvent.press(screen.getByText('Record'));
  });
};

describe('course sheet', () => {
  it('records a whole day with one call after a confirmation, counting every due animal', async () => {
    const api = server();
    const onNotice = await openCourse(api.handler);
    // The server's count for the whole course, not the two animals loaded.
    expect(screen.getByText('Record all (7)')).toBeTruthy();
    await press('health-round-column-s1');
    expect(api.posts).toHaveLength(0);
    await confirm();
    await waitFor(() => expect(api.posts).toEqual([{ path: '/health/rounds/app%3A1/record', body: { columnKey: 's1' } }]));
    expect(onNotice).toHaveBeenCalledWith('Steps recorded: 2');
    expect(screen.queryByTestId('health-round-outcome')).toBeNull();
  });

  it('shows what failed and what is still due', async () => {
    const api = server(['*'], { result: { recorded: 1, alreadyDone: 0, remaining: 1, failed: [{ taskId: 't2', cattleId: 'c2', message: 'Not enough stock' }] } });
    const onNotice = await openCourse(api.handler);
    await press('health-round-column-s1');
    await confirm();
    await waitFor(() => expect(screen.getByTestId('health-round-outcome')).toBeTruthy());
    expect(screen.getByText('Recorded: 1. Still due: 1.')).toBeTruthy();
    expect(screen.getByText('A-2: Not enough stock')).toBeTruthy();
    expect(onNotice).not.toHaveBeenCalled();
  });

  it('keeps the other days collapsed until opened', async () => {
    await openCourse(server().handler);
    expect(screen.queryByTestId('health-step-u1')).toBeNull();
    await press('health-round-day-s2');
    expect(screen.getByTestId('health-step-u1')).toBeTruthy();
    await press('health-round-day-s2');
    expect(screen.queryByTestId('health-step-u1')).toBeNull();
  });

  it('cancels the course only after the warning', async () => {
    const api = server();
    await openCourse(api.handler);
    await press('health-round-cancel');
    expect(api.posts).toHaveLength(0);
    expect(screen.getByText(/returns recorded medicine to stock/)).toBeTruthy();
  });

  it('offers no writes to someone who can only read', async () => {
    const api = server(['healthcare.read']);
    const h = syncHarness({ handler: api.handler });
    await mount(
      <h.Tree>
        <CourseSheet roundKey="app:1" onClose={jest.fn()} onChanged={jest.fn()} onNotice={jest.fn()} />
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('health-cell-t1')).toBeTruthy());
    expect(screen.queryByTestId('health-step-t1')).toBeNull();
    expect(screen.queryByTestId('health-round-column-s1')).toBeNull();
    expect(screen.queryByTestId('health-round-cancel')).toBeNull();
  });

  it('screen-reader label of a step carries its state', async () => {
    await openCourse(server().handler);
    expect(screen.getByTestId('health-step-t1').props.accessibilityLabel).toMatch(/^A-1, Dose 1, .+, Late$/);
  });

  it('says so when the next page fails and keeps the rows', async () => {
    await openCourse(server(['*'], { failNextPage: true }).handler);
    await press('health-round-more');
    await waitFor(() => expect(screen.getByTestId('health-round-error')).toBeTruthy());
    expect(screen.getByTestId('health-step-t1')).toBeTruthy();
  });
});
