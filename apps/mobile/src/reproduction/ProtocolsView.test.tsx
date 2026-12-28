/**
 * Protocols view over the real auth + sync harnesses with a scripted fetch, plus the plan model.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { ToastProvider } from '../components/feedback/Toast.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { buildPlan, draftFrom, parseInstanceTasks, toProtocolBody } from './protocol-model.ts';
import { ProtocolsView } from './ProtocolsView.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: jest.fn() }));

afterEach(() => restoreMount());

const START = '2030-01-01T06:00:00.000Z';

describe('protocol plan', () => {
  it('matches a step to the task due on its day, preferring the title', () => {
    const task = (id: string, title: string, dueAt: string, sourceEventId = 'i1') => ({
      id,
      title,
      dueAt,
      status: 'PENDING',
      sourceEventType: 'REPRO_PROTOCOL_INSTANCE',
      sourceEventId,
    });
    const tasks = parseInstanceTasks(
      [task('t2', 'PGF for A-1', '2030-01-08T06:00:00.000Z'), task('t1', 'GnRH for A-1', START), task('x', 'GnRH', START, 'other')],
      'i1',
    );
    const step = (day: number, title: string) => ({ day, title, type: 'OTHER', instruction: null, required: true });
    const plan = buildPlan([step(0, 'GnRH'), step(7, 'Renamed')], tasks, START);
    expect(plan.map((r) => r.task?.id)).toEqual(['t1', 't2']);
  });
});

describe('protocol form body', () => {
  it('sends every step on edit and an empty description to clear it', () => {
    const draft = draftFrom({ name: ' Mine ', description: null, steps: [{ day_number: 2, title: 'PGF', step_type: 'PGF2ALPHA', is_required: false }] });
    expect(toProtocolBody(draft, true)).toEqual({
      name: 'Mine',
      description: '',
      steps: [{ dayNumber: 2, title: 'PGF', stepType: 'PGF2ALPHA', instruction: undefined, isRequired: false }],
    });
    expect(toProtocolBody(draft, false).description).toBeUndefined();
  });
});

async function open(permissions: string[] = ['*']) {
  const posts: string[] = [];
  const writes: { method: string; url: string; body: unknown }[] = [];
  const handler: Handler = (url, body, method) => {
    if (method !== 'GET' && url.includes('/reproduction/protocols')) writes.push({ method: method ?? '', url, body });
    if (method === 'DELETE') return ok({ deleted: true });
    if (method === 'PATCH') return ok({});
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo-farm', role: 'OWNER' }]);
    if (method === 'POST' && url.includes('/reproduction/')) {
      posts.push(url);
      return ok({});
    }
    if (url.includes('/protocols/instances')) {
      return url.includes('IN_PROGRESS')
        ? ok([{ id: 'i1', protocol_id: 'p1', protocol_name: 'Ovsynch', cattle_id: 'c1', start_date: START, status: 'IN_PROGRESS' }])
        : ok([]);
    }
    if (url.includes('/protocols/p1')) return ok({ steps: [{ day_number: 0, title: 'Timed AI', step_type: 'AI' }] });
    if (url.includes('/protocols')) {
      return ok([
        { id: 'p1', name: 'Ovsynch', duration_days: 10, step_count: 4, metrics: { in_progress: 1 }, is_system_default: true },
        { id: 'p2', name: 'Mine', duration_days: 1, step_count: 1, metrics: {}, editable: true, is_system_default: false },
      ]);
    }
    if (url.includes('/cattle/c1')) return ok({ name: 'Lakshmi', tagNumber: 'A-101' });
    return ok([]);
  };
  const h = syncHarness({ handler });
  await mount(
    <h.Tree>
      <ToastProvider>
        <ProtocolsView tab="active" refreshKey={0} />
      </ToastProvider>
    </h.Tree>,
    { locale: 'en' },
  );
  return { posts, writes };
}

describe('ProtocolsView', () => {
  it('lists a running cow and records AI from its plan', async () => {
    const { posts } = await open();
    await waitFor(() => expect(screen.getByText('Lakshmi · A-101')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('proto-instance-i1'));
    await waitFor(() => expect(screen.getByTestId('proto-record-ai')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('proto-record-ai'));
    await fireEvent.press(screen.getByTestId('proto-ai-save'));

    await waitFor(() => expect(posts.some((u) => u.endsWith('/reproduction/protocols/instances/i1/ai'))).toBe(true));
  });

  it('creates a template', async () => {
    const { writes } = await open();
    await waitFor(() => expect(screen.getByTestId('proto-new')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('proto-new'));
    await fireEvent.changeText(screen.getByTestId('proto-form-name'), 'Short sync');
    await fireEvent.changeText(screen.getByTestId('proto-form-title-0'), 'GnRH');
    await fireEvent.press(screen.getByTestId('proto-form-save'));

    await waitFor(() => expect(writes.some((w) => w.method === 'POST' && w.url.endsWith('/reproduction/protocols'))).toBe(true));
  });

  it('edits and deletes only the farm’s own template', async () => {
    const { writes } = await open();
    await waitFor(() => expect(screen.getByTestId('proto-library-edit-p2')).toBeTruthy());
    expect(screen.queryByTestId('proto-library-edit-p1')).toBeNull();
    expect(screen.queryByTestId('proto-library-delete-p1')).toBeNull();

    await fireEvent.press(screen.getByTestId('proto-library-delete-p2'));
    await fireEvent.press(screen.getByTestId('confirm-sheet-confirm'));
    await waitFor(() => expect(writes.some((w) => w.method === 'DELETE' && w.url.endsWith('/reproduction/protocols/p2'))).toBe(true));
  });

  it('offers no writes to a reader', async () => {
    await open(['reproduction.read']);
    await waitFor(() => expect(screen.getByTestId('proto-instance-i1')).toBeTruthy());
    expect(screen.queryByTestId('proto-library-apply-p1')).toBeNull();
    expect(screen.queryByTestId('proto-new')).toBeNull();
    expect(screen.queryByTestId('proto-library-edit-p2')).toBeNull();

    await fireEvent.press(screen.getByTestId('proto-instance-i1'));
    await waitFor(() => expect(screen.getByText(/Timed AI/)).toBeTruthy());
    expect(screen.queryByTestId('proto-record-ai')).toBeNull();
    expect(screen.queryByTestId('proto-close')).toBeNull();
  });
});
