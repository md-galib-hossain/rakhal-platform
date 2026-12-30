/** Protocol rounds (T4-S3) over the real auth + sync harness: what is listed, what is sent. */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { fail, ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { RoundsSheet } from './RoundsSheet.tsx';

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

function server(permissions: string[] = ['*'], failNextPage = false) {
  const posts: string[] = [];
  const handler: Handler = (url, _body, method) => {
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo', role: 'OWNER' }]);
    if (method !== 'GET') {
      posts.push(url.slice(url.indexOf('/health/')));
      return ok({ id: 'new' });
    }
    if (url.includes('/grid')) {
      if (url.includes('cursor=')) return fail(500);
      const page = ok({ round: ROUND, columns: [{ key: 's1', dayNumber: 1, title: 'Dose 1' }], rows: [row(1), row(2)] });
      const meta = { hasNextPage: true, endCursor: 'c2' };
      return failNextPage && typeof page !== 'string' ? { ...page, json: { ...(page.json as object), meta } } : page;
    }
    if (url.includes('/health/rounds')) return ok([ROUND]);
    if (url.includes('/health/tasks')) return ok([{ id: 't1', medicineName: 'Vaccine' }, { id: 't2', medicineName: 'Vaccine' }]);
    return ok([]);
  };
  return { handler, posts };
}

async function openRound(handler: Handler) {
  const h = syncHarness({ handler });
  await mount(
    <h.Tree>
      <RoundsSheet visible onClose={jest.fn()} onChanged={jest.fn()} onNotice={jest.fn()} />
    </h.Tree>,
  );
  await waitFor(() => expect(screen.getByTestId('health-round-app:1')).toBeTruthy());
  await act(async () => {
    fireEvent.press(screen.getByTestId('health-round-app:1'));
  });
  await waitFor(() => expect(screen.getByTestId('health-step-t1')).toBeTruthy());
}

describe('protocol rounds', () => {
  it('records every due animal of a step, one write each, after a confirmation', async () => {
    const api = server();
    await openRound(api.handler);
    await act(async () => {
      fireEvent.press(screen.getByTestId('health-round-column-s1'));
    });
    expect(api.posts).toHaveLength(0);
    await act(async () => {
      fireEvent.press(screen.getByText('Record'));
    });
    await waitFor(() => expect(api.posts).toEqual(['/health/tasks/t1/log-treatment', '/health/tasks/t2/log-treatment']));
  });

  it('offers no writes to someone who can only read', async () => {
    const api = server(['healthcare.read']);
    const h = syncHarness({ handler: api.handler });
    await mount(
      <h.Tree>
        <RoundsSheet visible onClose={jest.fn()} onChanged={jest.fn()} onNotice={jest.fn()} />
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('health-round-app:1')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('health-round-app:1'));
    });
    await waitFor(() => expect(screen.getAllByText('Dose 1').length).toBeGreaterThan(0));
    expect(screen.queryByTestId('health-step-t1')).toBeNull();
    expect(screen.queryByTestId('health-round-column-s1')).toBeNull();
    expect(screen.queryByTestId('health-round-cancel')).toBeNull();
  });

  it('screen-reader labels carry the lateness of a round and the state of a step', async () => {
    const h = syncHarness({ handler: server().handler });
    await mount(
      <h.Tree>
        <RoundsSheet visible onClose={jest.fn()} onChanged={jest.fn()} onNotice={jest.fn()} />
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('health-round-app:1')).toBeTruthy());
    expect(screen.getByTestId('health-round-app:1').props.accessibilityLabel).toMatch(
      /^FMD vaccine, Started .+ animals: 2 .+ steps done: 0\/2, Late steps: 2$/,
    );
    await act(async () => {
      fireEvent.press(screen.getByTestId('health-round-app:1'));
    });
    await waitFor(() => expect(screen.getByTestId('health-step-t1')).toBeTruthy());
    expect(screen.getByTestId('health-step-t1').props.accessibilityLabel).toMatch(/^A-1, Dose 1, .+, Late$/);
  });

  it('says so when the next page fails and keeps the rows', async () => {
    await openRound(server(['*'], true).handler);
    await act(async () => {
      fireEvent.press(screen.getByTestId('health-round-more'));
    });
    await waitFor(() => expect(screen.getByTestId('health-round-error')).toBeTruthy());
    expect(screen.getByTestId('health-step-t1')).toBeTruthy();
  });
});
