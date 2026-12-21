import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import type { AuthContextValue } from '../auth/AuthProvider.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: { push: (...args: unknown[]) => mockPush(...args) },
  useRootNavigationState: () => ({ key: 'nav-1' }),
}));

// The native wrapper is mocked whole: Jest has no FCM. Logic under test is PushProvider + push-model.
type Resp = { identifier: string; actionIdentifier: string; data: unknown };
const mockNative = {
  support: null as null | 'expo-go' | 'ios' | 'web',
  permission: { permission: 'granted', canAskAgain: true } as { permission: string; canAskAgain: boolean },
  requested: { permission: 'granted', canAskAgain: true } as { permission: string; canAskAgain: boolean },
  token: 'fcm-token-aaaaaaaaaa',
  cold: null as null | Resp,
  tapped: null as null | ((r: Resp) => void),
  onToken: null as null | ((t: string) => void),
  settingsOpened: 0,
};
jest.mock('./push-native.ts', () => ({
  pushSupport: () => mockNative.support,
  getPermission: async () => mockNative.permission,
  requestPermission: async () => {
    mockNative.permission = mockNative.requested;
    return mockNative.requested;
  },
  ensureChannel: async () => undefined,
  getDeviceToken: async () => mockNative.token,
  installForegroundHandler: async () => undefined,
  subscribe: async (h: { tapped: (r: Resp) => void; token: (t: string) => void }) => {
    mockNative.tapped = h.tapped;
    mockNative.onToken = h.token;
    return () => undefined;
  },
  coldStartResponse: async () => mockNative.cold,
  clearColdStartResponse: async () => undefined,
  openAppSettings: () => {
    mockNative.settingsOpened += 1;
  },
}));

import { useAuth } from '../auth/AuthProvider.tsx';
import { fakeApi, ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { PushProvider, usePush } from './PushProvider.tsx';

let auth: AuthContextValue;
function Probe() {
  auth = useAuth();
  const { state, enable, retry } = usePush();
  return (
    <>
      <Text testID="state">{state.kind}</Text>
      <Text testID="enable" onPress={enable}>
        enable
      </Text>
      <Text testID="retry" onPress={retry}>
        retry
      </Text>
    </>
  );
}

const DEFAULT: Handler = () => ({ status: 404 });

function setup(overrides: Handler = DEFAULT) {
  return fakeApi(
    (url, body, method) => {
      const custom = overrides(url, body, method);
      if (custom === 'network' || custom.status !== 404) return custom;
      if (url.endsWith('/auth/refresh')) return sessionReply(1);
      if (url.endsWith('/auth/me')) return ok({ permissions: ['*'] });
      if (url.endsWith('/farms')) return ok([]);
      if (url.endsWith('/notifications/devices')) return ok({ registered: true });
      if (url.endsWith('/auth/logout')) return ok({});
      return ok({ unread_count: 0, notifications: [] });
    },
    { refreshToken: 'refresh-0', farmId: 'farm-1' },
  );
}

type Api = ReturnType<typeof setup>;
const devices = (api: Api, method: string) =>
  api.requests.filter((r) => r.url.endsWith('/notifications/devices') && r.method === method);
const stateText = () => screen.getByTestId('state').props.children;

async function mountWith(api: Api) {
  await mount(
    <api.Wrapper>
      <PushProvider>
        <Probe />
      </PushProvider>
    </api.Wrapper>,
  );
}

beforeEach(() => {
  mockPush.mockClear();
  Object.assign(mockNative, {
    support: null,
    permission: { permission: 'granted', canAskAgain: true },
    requested: { permission: 'granted', canAskAgain: true },
    token: 'fcm-token-aaaaaaaaaa',
    cold: null,
    tapped: null,
    onToken: null,
    settingsOpened: 0,
  });
});
afterEach(restoreMount);

describe('PushProvider', () => {
  it('registers the FCM token after sign-in, once, with no farm in the body', async () => {
    const api = setup();
    await mountWith(api);
    await waitFor(() => expect(stateText()).toBe('registered'));
    const posts = devices(api, 'POST');
    expect(posts).toHaveLength(1);
    expect(posts[0]?.body).toEqual({ token: 'fcm-token-aaaaaaaaaa', platform: 'android', provider: 'fcm' });
    expect(posts[0]?.body).not.toHaveProperty('farmId');
  });

  it('registers again when the OS rotates the token', async () => {
    const api = setup();
    await mountWith(api);
    await waitFor(() => expect(stateText()).toBe('registered'));
    await act(async () => {
      mockNative.onToken?.('fcm-token-bbbbbbbbbb');
    });
    await waitFor(() => expect(devices(api, 'POST')).toHaveLength(2));
    expect(devices(api, 'POST')[1]?.body?.token).toBe('fcm-token-bbbbbbbbbb');
  });

  it('removes the token on sign-out before the session ends', async () => {
    const api = setup();
    await mountWith(api);
    await waitFor(() => expect(stateText()).toBe('registered'));
    await act(async () => {
      await auth.signOut();
    });
    const order = api.requests.map((r) => `${r.method} ${r.url.split('/api/v1')[1]}`);
    const del = order.indexOf('DELETE /notifications/devices');
    expect(del).toBeGreaterThan(-1);
    expect(del).toBeLessThan(order.indexOf('POST /auth/logout'));
    expect(devices(api, 'DELETE')[0]?.body).toEqual({
      token: 'fcm-token-aaaaaaaaaa',
      platform: 'android',
      provider: 'fcm',
    });
    expect(auth.status).toBe('signedOut');
  });

  it('a failing DELETE never blocks sign-out', async () => {
    const api = setup((url, _body, method) =>
      url.endsWith('/notifications/devices') && method === 'DELETE' ? 'network' : { status: 404 },
    );
    await mountWith(api);
    await waitFor(() => expect(stateText()).toBe('registered'));
    await act(async () => {
      await auth.signOut();
    });
    expect(auth.status).toBe('signedOut');
  });

  it('shows denied (no register call) and opens the phone settings when the OS will not ask again', async () => {
    mockNative.permission = { permission: 'denied', canAskAgain: false };
    const api = setup();
    await mountWith(api);
    await waitFor(() => expect(stateText()).toBe('denied'));
    expect(devices(api, 'POST')).toHaveLength(0);
    await act(async () => {
      screen.getByTestId('enable').props.onPress();
    });
    expect(mockNative.settingsOpened).toBe(1);
  });

  it('says offline when the register call has no network, and registers on retry', async () => {
    let failNext = true;
    const api = setup((url, _body, method) =>
      url.endsWith('/notifications/devices') && method === 'POST' && failNext ? 'network' : { status: 404 },
    );
    await mountWith(api);
    await waitFor(() => expect(stateText()).toBe('offline'));
    failNext = false;
    await act(async () => {
      screen.getByTestId('retry').props.onPress();
    });
    await waitFor(() => expect(stateText()).toBe('registered'));
  });

  it('Expo Go: unsupported, nothing registered', async () => {
    mockNative.support = 'expo-go';
    const api = setup();
    await mountWith(api);
    await waitFor(() => expect(stateText()).toBe('unsupported'));
    expect(devices(api, 'POST')).toHaveLength(0);
  });

  it('a tap on a task push opens the Tasks tab (warm start), and a replay does not navigate twice', async () => {
    const api = setup();
    await mountWith(api);
    await waitFor(() => expect(mockNative.tapped).not.toBeNull());
    await act(async () => {
      mockNative.tapped?.({ identifier: 'n1', actionIdentifier: 'default', data: { link: '/tasks', category: 'task' } });
    });
    expect(mockPush).toHaveBeenCalledWith('/tasks');
    await act(async () => {
      mockNative.tapped?.({ identifier: 'n1', actionIdentifier: 'default', data: { link: '/tasks' } });
    });
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it('a push that launched the app from a killed state opens the cattle screen once signed in', async () => {
    mockNative.cold = { identifier: 'n2', actionIdentifier: 'default', data: { link: '/animals/c-7' } };
    const api = setup();
    await mountWith(api);
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/cattle/c-7'));
  });

  it('a link with no screen of its own opens the inbox, not a route', async () => {
    const api = setup();
    await mountWith(api);
    await waitFor(() => expect(mockNative.tapped).not.toBeNull());
    await act(async () => {
      mockNative.tapped?.({ identifier: 'n3', actionIdentifier: 'default', data: { link: '/finance/receivables' } });
    });
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('a worker without cattle.read who taps an animal push lands in the inbox, not the cattle screen', async () => {
    const api = setup((url) => (url.endsWith('/auth/me') ? ok({ permissions: ['task.read'] }) : { status: 404 }));
    await mountWith(api);
    await waitFor(() => expect(auth.permissions).toEqual(['task.read']));
    await waitFor(() => expect(mockNative.tapped).not.toBeNull());
    await act(async () => {
      mockNative.tapped?.({ identifier: 'n4', actionIdentifier: 'default', data: { link: '/animals/c-7' } });
    });
    expect(mockPush).not.toHaveBeenCalled();
  });
});
