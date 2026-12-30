import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Platform, TurboModuleRegistry } from 'react-native';
import { isGoogleSignInAvailable, requestGoogleIdToken } from './google-native.ts';

const mockSignin = {
  configure: jest.fn(),
  hasPlayServices: jest.fn<() => Promise<boolean>>(),
  signOut: jest.fn<() => Promise<null>>(),
  signIn: jest.fn<() => Promise<unknown>>(),
};
let mockLoaded = 0;

jest.mock('@react-native-google-signin/google-signin', () => {
  mockLoaded += 1;
  return {
    GoogleSignin: mockSignin,
    statusCodes: { SIGN_IN_CANCELLED: '12501', IN_PROGRESS: 'IN_PROGRESS', PLAY_SERVICES_NOT_AVAILABLE: 'NO_PLAY' },
  };
});

const ENV = 'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID';
let nativeModule: object | null = {};

beforeEach(() => {
  process.env[ENV] = 'web-client-id';
  nativeModule = {};
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.spyOn(TurboModuleRegistry, 'get').mockImplementation(() => nativeModule as never);
  mockSignin.hasPlayServices.mockReset().mockResolvedValue(true);
  mockSignin.signOut.mockReset().mockResolvedValue(null);
  mockSignin.signIn.mockReset().mockResolvedValue({ type: 'success', data: { idToken: 'id-token' } });
});

afterEach(() => {
  delete process.env[ENV];
  jest.restoreAllMocks();
});

describe('google-native', () => {
  // First: proves the library is not even loaded where it would crash.
  it('is unavailable, and never loads the library, without the native module (Expo Go) or the client id', async () => {
    nativeModule = null;
    expect(isGoogleSignInAvailable()).toBe(false);
    expect(await requestGoogleIdToken()).toEqual({ type: 'failed' });
    nativeModule = {};
    delete process.env[ENV];
    expect(isGoogleSignInAvailable()).toBe(false);
    expect(await requestGoogleIdToken()).toEqual({ type: 'failed' });
    expect(mockLoaded).toBe(0);
  });

  it('configures the web client id, forgets the last account, then returns the ID token', async () => {
    expect(await requestGoogleIdToken()).toEqual({ type: 'token', idToken: 'id-token' });
    expect(mockSignin.configure).toHaveBeenCalledWith({ webClientId: 'web-client-id' });
    expect(mockSignin.signOut.mock.invocationCallOrder[0]!).toBeLessThan(mockSignin.signIn.mock.invocationCallOrder[0]!);
  });

  it('treats a dismissed chooser as cancelled', async () => {
    mockSignin.signIn.mockResolvedValue({ type: 'cancelled', data: null });
    expect(await requestGoogleIdToken()).toEqual({ type: 'cancelled' });
  });

  it.each([
    ['12501', 'cancelled'],
    ['IN_PROGRESS', 'cancelled'],
    ['NO_PLAY', 'noPlayServices'],
    ['7', 'network'],
    ['10', 'failed'],
  ])('maps the native error code %s to %s', async (code, type) => {
    mockSignin.signIn.mockRejectedValue(Object.assign(new Error('x'), { code }));
    expect(await requestGoogleIdToken()).toEqual({ type });
  });
});
