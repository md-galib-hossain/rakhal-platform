import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { fakeApi, ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { FollowUpsSheet } from './FollowUpsSheet.tsx';
import { RolesSheet } from './RolesSheet.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(restoreMount);

const stored = { refreshToken: 'r0', sessionId: 's1', farmId: 'farm-1' };

const rule = { ruleKey: 'BREEDING_TO_PREG_CHECK', title: 'Pregnancy check', enabled: false, defaultOn: true, offsetDays: 40, defaultOffsetDays: 35 };

const roleList = {
  roles: [{ id: 'r1', name: 'Night shift', is_system: false, editable: true, member_count: 0, matrix: { cattle: { read: true, delete: true } } }],
  catalogue: [{ resource: 'cattle', actions: ['read', 'delete'] }],
  templates: [
    { base: 'manager', permission_keys: ['cattle.read', 'cattle.delete'] },
    { base: 'worker', permission_keys: ['cattle.read'] },
  ],
};

function api(permissions: string[] = ['*']) {
  const handler: Handler = (url) => {
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions });
    if (url.endsWith('/settings/follow-up-rules')) return ok([rule]);
    if (url.includes('/settings/roles')) return ok(roleList);
    return ok({});
  };
  return fakeApi(handler, stored);
}

async function press(testID: string) {
  await act(async () => {
    fireEvent.press(screen.getByTestId(testID));
  });
}

describe('FollowUpsSheet', () => {
  it('reset stages the defaults and Save sends them', async () => {
    const a = api();
    await mount(
      <a.Wrapper>
        <FollowUpsSheet onClose={() => {}} />
      </a.Wrapper>,
    );
    await waitFor(() => expect(screen.getByText('Pregnancy check after breeding')).toBeTruthy());
    await press('followups-reset');
    expect(a.requests.some((r) => r.method === 'PUT')).toBe(false);
    await press('followups-save');
    await waitFor(() => expect(a.requests.some((r) => r.method === 'PUT')).toBe(true));
    expect(a.requests.find((r) => r.method === 'PUT')?.body).toEqual({
      rules: [{ ruleKey: 'BREEDING_TO_PREG_CHECK', enabled: true, offsetDays: null }],
    });
  });

  it('keeps an emptied days field empty while retyping, so the typed value is saved', async () => {
    const a = api();
    await mount(
      <a.Wrapper>
        <FollowUpsSheet onClose={() => {}} />
      </a.Wrapper>,
    );
    await waitFor(() => expect(screen.getByText('Pregnancy check after breeding')).toBeTruthy());
    await press('followups-reset');
    const field = () => screen.getByTestId('followup-days-BREEDING_TO_PREG_CHECK');
    await act(async () => {
      fireEvent.changeText(field(), '');
    });
    expect(field().props.value).toBe('');
    await act(async () => {
      fireEvent.changeText(field(), '50');
    });
    await press('followups-save');
    await waitFor(() => expect(a.requests.some((r) => r.method === 'PUT')).toBe(true));
    expect(a.requests.find((r) => r.method === 'PUT')?.body).toEqual({
      rules: [{ ruleKey: 'BREEDING_TO_PREG_CHECK', enabled: true, offsetDays: 50 }],
    });
  });

  it('is read-only without settings.update', async () => {
    const a = api(['settings.read']);
    await mount(
      <a.Wrapper>
        <FollowUpsSheet onClose={() => {}} />
      </a.Wrapper>,
    );
    await waitFor(() => expect(screen.getByText('Pregnancy check after breeding')).toBeTruthy());
    expect(screen.queryByTestId('followups-save')).toBeNull();
    expect(screen.queryByTestId('followups-reset')).toBeNull();
  });
});

describe('RolesSheet', () => {
  it('resets a custom role to the Worker default and saves it', async () => {
    const a = api();
    await mount(
      <a.Wrapper>
        <RolesSheet onClose={() => {}} />
      </a.Wrapper>,
    );
    await waitFor(() => expect(screen.getByTestId('role-r1')).toBeTruthy());
    await press('role-r1');
    await press('roles-reset');
    await press('roles-reset-worker');
    expect(screen.getByTestId('perm-cattle.delete').props.accessibilityState).toMatchObject({ checked: false });
    await press('roles-save');
    await waitFor(() => expect(a.requests.some((r) => r.method === 'PATCH')).toBe(true));
    expect(a.requests.find((r) => r.method === 'PATCH')?.body).toEqual({ permission_keys: ['cattle.read'] });
  });

  it('offers no changes without settings.roles-manage', async () => {
    const a = api(['settings.read']);
    await mount(
      <a.Wrapper>
        <RolesSheet onClose={() => {}} />
      </a.Wrapper>,
    );
    await waitFor(() => expect(screen.getByTestId('role-r1')).toBeTruthy());
    expect(screen.queryByTestId('roles-create')).toBeNull();
    await press('role-r1');
    expect(screen.queryByTestId('roles-save')).toBeNull();
    expect(screen.queryByTestId('roles-delete')).toBeNull();
  });
});
