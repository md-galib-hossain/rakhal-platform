/**
 * Push notifications, pure part (WP12b). No React Native or expo imports: `node --test` imports this file.
 *
 * What the API sends (apps/api `FcmPushProvider.sendToToken`): an FCM `notification` (title, body) plus a flat string-only
 * `data` map `{ link, eventKey, category, priority }`. `link` is a web-style path (`/tasks`, `/animals/<id>`,
 * `/animals?due=<ruleKey>`, `/finance/receivables`, ...); empty string when there is none. There is no notification id
 * and no cattle id key today; `animalId` is read when the backend adds one.
 *
 * Registration contract (openapi `RegisterDeviceDto`): `{ token, platform: 'android' | 'ios' | 'web', provider: 'fcm' }`.
 * Only the native FCM token is accepted (`getDevicePushTokenAsync`), so only Android can register. iOS gives an APNs
 * token, not FCM, and is not built (plan D3).
 */
import { can, type Permission } from '../permissions/can.ts';

export type PushTarget = { kind: 'tasks' } | { kind: 'cattle'; id: string } | { kind: 'support'; id: string } | { kind: 'inbox' };

export interface PushPayload {
  link: string;
  eventKey: string;
  category: string;
  priority: string;
  animalId: string | null;
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Reads the FCM `data` map defensively: anything missing or not a string becomes `''` (never throws). */
export function parsePushData(raw: unknown): PushPayload {
  const data = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const animalId = str(data.animalId) || str(data.animal_id) || str(data.cattleId);
  return {
    link: str(data.link).trim(),
    eventKey: str(data.eventKey),
    category: str(data.category).toLowerCase(),
    priority: str(data.priority).toLowerCase(),
    animalId: animalId === '' ? null : animalId,
  };
}

const ANIMAL_LINK = /(?:\/animals\?view=|\/cattle\/|\/animals\/)([^&/?#]+)/i;
const TASKS_LINK = /^\/tasks(?:[/?#]|$)/i;

const SUPPORT_LINK = /^\/support\?(?:[^#]*&)?ticket=([^&#]+)/i;

/** The ticket named by a `/support?ticket=<id>` link, else null. Used by the push tap and the inbox row. */
export function supportTicketId(link: string | null | undefined): string | null {
  const match = SUPPORT_LINK.exec(link?.trim() ?? '');
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

/** Where a tap on a push goes. Anything we cannot place exactly opens the inbox: the safe default. */
export function resolvePushTarget(raw: unknown): PushTarget {
  const p = parsePushData(raw);
  const ticket = supportTicketId(p.link);
  if (ticket !== null) return { kind: 'support', id: ticket };
  if (p.animalId !== null) return { kind: 'cattle', id: p.animalId };
  const match = ANIMAL_LINK.exec(p.link);
  if (match?.[1]) {
    try {
      return { kind: 'cattle', id: decodeURIComponent(match[1]) };
    } catch {
      return { kind: 'inbox' };
    }
  }
  if (TASKS_LINK.test(p.link) || (p.link === '' && p.category === 'task')) return { kind: 'tasks' };
  return { kind: 'inbox' };
}

/** The permission a target needs. A worker who lacks it lands in the inbox instead of a screen the server would refuse. */
export function targetPermission(target: PushTarget): Permission | null {
  if (target.kind === 'tasks') return 'task.read';
  if (target.kind === 'cattle') return 'cattle.read';
  // Support has no permission: any farm member reads their own tickets.
  return null;
}

export function allowedTarget(target: PushTarget, granted: readonly Permission[] | null | undefined): PushTarget {
  return can(granted, targetPermission(target)) ? target : { kind: 'inbox' };
}

/** expo-router href for a target, or `null` for the inbox (it is a sheet, opened through the notification context). */
export function targetHref(target: PushTarget): string | null {
  if (target.kind === 'tasks') return '/tasks';
  if (target.kind === 'support') return `/support?ticket=${encodeURIComponent(target.id)}`;
  if (target.kind === 'cattle') return `/cattle/${encodeURIComponent(target.id)}`;
  return null;
}

export type PushPermission = 'granted' | 'denied' | 'undetermined';

/** Why push is not possible on this build, shown to the user instead of a silent nothing. */
export type PushUnsupportedReason = 'expo-go' | 'web' | 'ios';

export type PushState =
  | { kind: 'unsupported'; reason: PushUnsupportedReason }
  /** Permission not asked yet (or the user said "Not now"). */
  | { kind: 'off' }
  | { kind: 'denied'; canAskAgain: boolean }
  | { kind: 'registering' }
  | { kind: 'registered' }
  /** The register call failed because the server could not be reached; retried when the app returns to the foreground. */
  | { kind: 'offline' }
  | { kind: 'error' };

export const INITIAL_PUSH_STATE: PushState = { kind: 'off' };

export type PushStatusKey =
  | 'push.status.registered'
  | 'push.status.registering'
  | 'push.status.off'
  | 'push.status.denied'
  | 'push.status.deniedSettings'
  | 'push.status.offline'
  | 'push.status.error'
  | 'push.status.expoGo'
  | 'push.status.web'
  | 'push.status.ios';

/** Message key for the status line of a state (the row shows the reason, never just a switch). */
export function statusKey(state: PushState): PushStatusKey {
  switch (state.kind) {
    case 'registered':
      return 'push.status.registered';
    case 'registering':
      return 'push.status.registering';
    case 'off':
      return 'push.status.off';
    case 'denied':
      return state.canAskAgain ? 'push.status.denied' : 'push.status.deniedSettings';
    case 'offline':
      return 'push.status.offline';
    case 'error':
      return 'push.status.error';
    case 'unsupported':
      return state.reason === 'expo-go'
        ? 'push.status.expoGo'
        : state.reason === 'ios'
          ? 'push.status.ios'
          : 'push.status.web';
  }
}

export type PushAction = 'enable' | 'openSettings' | 'retry' | null;

/** The one button the status row offers for a state. */
export function actionFor(state: PushState): PushAction {
  switch (state.kind) {
    case 'off':
      return 'enable';
    case 'denied':
      return state.canAskAgain ? 'enable' : 'openSettings';
    case 'offline':
    case 'error':
      return 'retry';
    default:
      return null;
  }
}

/** True when the one-time "why we ask" sheet should open: signed in, supported, never asked, never shown. */
export function shouldShowRationale(input: {
  supported: boolean;
  signedIn: boolean;
  permission: PushPermission | null;
  alreadyPrompted: boolean;
}): boolean {
  return input.supported && input.signedIn && input.permission === 'undetermined' && !input.alreadyPrompted;
}

/** One registration per (user, farm, token): the server row is re-pointed at the user and farm, so any change re-registers. */
export function registrationKey(userId: string, farmId: string, token: string): string {
  return `${userId}|${farmId}|${token}`;
}

export interface RegisterDeviceBody {
  token: string;
  platform: 'android';
  provider: 'fcm';
}

/** Body for both `POST` and `DELETE /notifications/devices` (the API reuses `RegisterDeviceDto`; token is 10..4096 chars). */
export function deviceBody(token: string): RegisterDeviceBody | null {
  const clean = token.trim();
  if (clean.length < 10 || clean.length > 4096) return null;
  return { token: clean, platform: 'android', provider: 'fcm' };
}

/** A failed register call that means "no network" (retry later, say offline), as opposed to a server refusal. */
export function isNetworkFailure(error: unknown): boolean {
  if (error === null || typeof error !== 'object') return false;
  const e = error as { name?: unknown; status?: unknown; message?: unknown };
  if (typeof e.status === 'number') return false;
  const text = `${typeof e.name === 'string' ? e.name : ''} ${typeof e.message === 'string' ? e.message : ''}`;
  return /network|fetch|timeout|abort|offline|unreachable/i.test(text);
}

export const PUSH_PREF_KEYS = {
  /** `'1'` once the rationale sheet was answered (either way); never ask twice. */
  prompted: 'rakhal.push.prompted',
  /** Last token registered on this device, so logout can remove it even if the OS cannot return it. */
  token: 'rakhal.push.token',
} as const;

/** Android notification channel. The id must match `defaultChannel` in the expo-notifications plugin config (app.json). */
export const PUSH_CHANNEL_ID = 'default';

/** Tap handling remembers the last response it opened so a re-render or a cold-start replay never navigates twice. */
export function responseKey(identifier: string, actionIdentifier: string): string {
  return `${identifier}|${actionIdentifier}`;
}
