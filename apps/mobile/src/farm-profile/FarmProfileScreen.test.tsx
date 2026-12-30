import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ToastProvider } from '../components/feedback/Toast.tsx';
import { fail, ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { FarmProfileScreen } from './FarmProfileScreen.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: () => {} }));

afterEach(restoreMount);

const farm = {
  farm_name: 'Green Valley',
  public_id: 'F-7K4M2',
  description: 'Crossbred dairy',
  division: 'Rajshahi',
  district: 'Sirajganj',
  upazila: 'Shahjadpur',
  can_edit: true,
  logo: null,
  cover: null,
};

async function open(reply: { farm?: ReturnType<Handler>; summary?: ReturnType<Handler> } = {}) {
  const calls: { method: string; url: string; body: unknown }[] = [];
  const handler: Handler = (url, body, method) => {
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions: ['*'] });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Green Valley', slug: 'gv', role: 'OWNER' }]);
    calls.push({ method, url, body });
    if (url.endsWith('/settings/farm')) return reply.farm ?? ok(farm);
    if (url.includes('/scoreboard/summary')) return reply.summary ?? ok({ score: 71.5, streak_days: 9, min_logged_days: 20 });
    if (url.includes('/scoreboard/badges')) return ok({ entries: [] });
    return ok({});
  };
  const h = syncHarness({ handler });
  await mount(
    <h.Tree>
      <ToastProvider>
        <FarmProfileScreen />
      </ToastProvider>
    </h.Tree>,
  );
  return calls;
}

describe('FarmProfileScreen', () => {
  it('shows identity, score and the owner controls', async () => {
    await open();
    await waitFor(() => expect(screen.getByTestId('farm-score')).toBeTruthy());
    expect(screen.getByText('Green Valley')).toBeTruthy();
    expect(screen.getByText('F-7K4M2 · Shahjadpur, Sirajganj')).toBeTruthy();
    expect(screen.getByTestId('farm-change-cover')).toBeTruthy();
    expect(screen.getByTestId('farm-change-logo')).toBeTruthy();
    expect(screen.getByLabelText('Change cover picture')).toBeTruthy();
    expect(screen.getByLabelText('Change farm picture')).toBeTruthy();
    expect(screen.getByTestId('farm-edit')).toBeTruthy();
  });

  it('has no edit control for someone who is not the owner', async () => {
    await open({ farm: ok({ ...farm, can_edit: false }) });
    await waitFor(() => expect(screen.getByTestId('farm-profile')).toBeTruthy());
    expect(screen.queryByTestId('farm-change-cover')).toBeNull();
    expect(screen.queryByTestId('farm-change-logo')).toBeNull();
    expect(screen.queryByTestId('farm-edit')).toBeNull();
  });

  it('saves only the fields that changed', async () => {
    const calls = await open();
    await waitFor(() => expect(screen.getByTestId('farm-edit')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('farm-edit'));
    await fireEvent.changeText(screen.getByDisplayValue('Shahjadpur'), 'Ullapara');
    await fireEvent.press(screen.getByTestId('farm-edit-save'));
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ upazila: 'Ullapara' });
  });

  it('shows one error when the farm cannot be read', async () => {
    await open({ farm: fail(500), summary: fail(500) });
    await waitFor(() => expect(screen.getByTestId('farm-profile-error')).toBeTruthy());
    expect(screen.queryByTestId('farm-profile-board-error')).toBeNull();
  });
});
