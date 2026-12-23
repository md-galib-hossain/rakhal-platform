/**
 * The only file that touches `expo-notifications` (WP12b). Everything is behind a dynamic `import()` guarded by
 * `pushSupport()`, for the reason in LESSONS 2026-11-19 (expo-sqlite): Expo Go on Android logs an error (and newer SDKs
 * throw) as soon as the module is evaluated, and remote push does not exist there at all. So Expo Go never loads it
 * and the app shows a visible reason instead. Tests mock this file; the logic lives in `push-model.ts`.
 */
import Constants from 'expo-constants';
import { Linking, Platform } from 'react-native';
import { PUSH_CHANNEL_ID, type PushPermission, type PushUnsupportedReason } from './push-model.ts';

type Notifications = typeof import('expo-notifications');

let loaded: Promise<Notifications> | null = null;
function load(): Promise<Notifications> {
  loaded ??= import('expo-notifications');
  return loaded;
}

/** `null` when this build can register for push; otherwise why not. */
export function pushSupport(): PushUnsupportedReason | null {
  if (Platform.OS === 'ios') return 'ios';
  if (Platform.OS !== 'android') return 'web';
  // 'storeClient' is `ExecutionEnvironment.StoreClient` (Expo Go); the literal keeps this safe under partial jest mocks.
  if (Constants.executionEnvironment === 'storeClient') return 'expo-go';
  return null;
}

export interface PermissionResult {
  permission: PushPermission;
  canAskAgain: boolean;
}

function toResult(p: { granted: boolean; canAskAgain: boolean; status: string }): PermissionResult {
  if (p.granted) return { permission: 'granted', canAskAgain: true };
  if (p.status === 'undetermined') return { permission: 'undetermined', canAskAgain: true };
  return { permission: 'denied', canAskAgain: p.canAskAgain };
}

export async function getPermission(): Promise<PermissionResult> {
  const N = await load();
  return toResult(await N.getPermissionsAsync());
}

/** Shows the Android 13+ system prompt (a no-op grant below 13). Needs the channel to exist first. */
export async function requestPermission(channelName: string): Promise<PermissionResult> {
  const N = await load();
  await ensureChannel(channelName);
  return toResult(await N.requestPermissionsAsync());
}

/** Creates (or renames, for the language) the one channel. Android 13+ only prompts after a channel exists. */
export async function ensureChannel(channelName: string): Promise<void> {
  const N = await load();
  await N.setNotificationChannelAsync(PUSH_CHANNEL_ID, {
    name: channelName,
    importance: N.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
    lockscreenVisibility: N.AndroidNotificationVisibility.PRIVATE,
  });
}

/** The native FCM registration token (the API accepts only provider `fcm`). Throws when Google Play services are missing. */
export async function getDeviceToken(): Promise<string> {
  const N = await load();
  const t = await N.getDevicePushTokenAsync();
  return String(t.data);
}

/** Foreground pushes show as a banner in the list and the shade, no sound, no badge. */
export async function installForegroundHandler(): Promise<void> {
  const N = await load();
  N.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

export interface PushResponse {
  identifier: string;
  actionIdentifier: string;
  data: unknown;
}

function toResponse(r: {
  actionIdentifier: string;
  notification: { request: { identifier: string; content: { data?: unknown } } };
}): PushResponse {
  return {
    identifier: r.notification.request.identifier,
    actionIdentifier: r.actionIdentifier,
    data: r.notification.request.content.data,
  };
}

/** Wires the three listeners; returns a disposer. */
export async function subscribe(handlers: {
  received: () => void;
  tapped: (response: PushResponse) => void;
  token: (token: string) => void;
}): Promise<() => void> {
  const N = await load();
  const subs = [
    N.addNotificationReceivedListener(() => handlers.received()),
    N.addNotificationResponseReceivedListener((r) => handlers.tapped(toResponse(r))),
    N.addPushTokenListener((t) => handlers.token(String(t.data))),
  ];
  return () => subs.forEach((s) => s.remove());
}

/** The tap that launched the app from a killed state (cold start), or `null`. */
export async function coldStartResponse(): Promise<PushResponse | null> {
  const N = await load();
  const r = await N.getLastNotificationResponseAsync();
  return r ? toResponse(r) : null;
}

export async function clearColdStartResponse(): Promise<void> {
  const N = await load();
  N.clearLastNotificationResponse();
}

export function openAppSettings(): void {
  void Linking.openSettings();
}
