/**
 * Push notifications (WP12b): registers this phone's FCM token with the API after sign-in, removes it on sign-out, and
 * opens the right screen when a push is tapped (warm and cold start).
 *
 * Mounted inside `NotificationProvider` (inside `AuthGate`): it needs the signed-in session, the inbox sheet and the
 * navigator. All native calls are in `push-native.ts` (never loaded in Expo Go, where the row shows why); all decisions
 * are in `push-model.ts` (node-tested).
 *
 * Lifecycle:
 *  - signed in + farm + user known: read the permission. Never asked and never explained -> a one-time sheet says why
 *    (the OS prompt follows only after "Allow alerts"). Granted -> channel, token, `POST /notifications/devices`.
 *  - token rotated by the OS -> register again. Farm switched -> register again (the server row carries the farm).
 *  - offline or server error -> the state says so (visible in Notification settings); the app coming back to the
 *    foreground retries.
 *  - sign-out -> `DELETE /notifications/devices` runs first through `addBeforeSignOut` (needs the still-valid token).
 *    A session the server expires cannot do this; the next user to sign in on the phone re-points the token at them.
 */
import { router, useRootNavigationState } from 'expo-router';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { ConfirmSheet } from '../components/feedback/ConfirmSheet.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { asyncStoragePrefs } from '../storage/async-storage-prefs.ts';
import { useNotificationContext } from './NotificationContext.tsx';
import {
  actionFor,
  allowedTarget,
  deviceBody,
  INITIAL_PUSH_STATE,
  isNetworkFailure,
  PUSH_PREF_KEYS,
  registrationKey,
  resolvePushTarget,
  responseKey,
  shouldShowRationale,
  targetHref,
  type PushState,
} from './push-model.ts';
import {
  clearColdStartResponse,
  coldStartResponse,
  ensureChannel,
  getDeviceToken,
  getPermission,
  installForegroundHandler,
  openAppSettings,
  pushSupport,
  requestPermission,
  subscribe,
  type PushResponse,
} from './push-native.ts';

export interface PushContextValue {
  state: PushState;
  /** Asks for the permission (or opens the phone settings when the OS will not ask again), then registers. */
  enable: () => void;
  /** Tries registering again (after offline or an error). */
  retry: () => void;
}

const NOOP_PUSH: PushContextValue = { state: INITIAL_PUSH_STATE, enable: () => undefined, retry: () => undefined };
const PushContext = createContext<PushContextValue>(NOOP_PUSH);

export function usePush(): PushContextValue {
  return useContext(PushContext);
}

/** Delay before the one-time "why we ask" sheet, so it does not land on top of the sign-in transition. */
export const RATIONALE_DELAY_MS = 1500;

export function PushProvider({ children }: { children: ReactNode }) {
  const { client, status, user, farmId, permissions, addBeforeSignOut } = useAuth();
  const { t } = useLocale();
  const { openNotifications, refreshUnreadCount } = useNotificationContext();
  const navigationKey = useRootNavigationState()?.key;

  const unsupported = pushSupport();
  const userId = user?.id ?? null;
  const ready = status === 'signedIn' && farmId !== '' && userId !== null;

  const [state, setState] = useState<PushState>(INITIAL_PUSH_STATE);
  const [rationale, setRationale] = useState(false);

  const registered = useRef<string | null>(null);
  const token = useRef<string | null>(null);
  const busy = useRef(false);
  const again = useRef(false);
  const lastHandled = useRef<string | null>(null);

  // Latest values for callbacks that outlive a render (listeners, the sign-out hook).
  const live = useRef({ t, permissions, openNotifications, refreshUnreadCount });
  live.current = { t, permissions, openNotifications, refreshUnreadCount };

  const sync = useCallback(
    async (ask = false) => {
      if (!ready || userId === null) return;
      if (unsupported !== null) {
        setState({ kind: 'unsupported', reason: unsupported });
        return;
      }
      if (busy.current) {
        again.current = true;
        return;
      }
      busy.current = true;
      try {
        const channelName = live.current.t('push.channelName');
        let perm = await getPermission();
        if (ask && perm.permission !== 'granted') perm = await requestPermission(channelName);
        if (perm.permission === 'denied') {
          setState({ kind: 'denied', canAskAgain: perm.canAskAgain });
          return;
        }
        if (perm.permission === 'undetermined') {
          setState({ kind: 'off' });
          return;
        }
        setState((prev) => (prev.kind === 'registered' ? prev : { kind: 'registering' }));
        await ensureChannel(channelName);
        const current = token.current ?? (await getDeviceToken());
        token.current = current;
        const body = deviceBody(current);
        if (body === null) {
          setState({ kind: 'error' });
          return;
        }
        const key = registrationKey(userId, farmId, current);
        if (registered.current !== key) {
          await client.post('/notifications/devices', body);
          registered.current = key;
          void asyncStoragePrefs.setItem(PUSH_PREF_KEYS.token, current).catch(() => undefined);
        }
        setState({ kind: 'registered' });
      } catch (error) {
        setState(isNetworkFailure(error) ? { kind: 'offline' } : { kind: 'error' });
      } finally {
        busy.current = false;
        if (again.current) {
          again.current = false;
          void sync();
        }
      }
    },
    [ready, userId, farmId, unsupported, client],
  );

  // Start: explain once, or register straight away when the permission is already there.
  useEffect(() => {
    if (!ready) {
      registered.current = null;
      token.current = null;
      setState(INITIAL_PUSH_STATE);
      setRationale(false);
      return;
    }
    if (unsupported !== null) {
      setState({ kind: 'unsupported', reason: unsupported });
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void (async () => {
      try {
        const perm = await getPermission();
        const alreadyPrompted = (await asyncStoragePrefs.getItem(PUSH_PREF_KEYS.prompted)) === '1';
        if (cancelled) return;
        if (shouldShowRationale({ supported: true, signedIn: true, permission: perm.permission, alreadyPrompted })) {
          timer = setTimeout(() => setRationale(true), RATIONALE_DELAY_MS);
        } else {
          void sync();
        }
      } catch {
        if (!cancelled) setState({ kind: 'error' });
      }
    })();
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [ready, unsupported, sync]);

  // Back to the foreground: the user may have allowed notifications in the phone settings, or the network is back.
  useEffect(() => {
    if (!ready || unsupported !== null) return;
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') void sync();
    });
    return () => sub.remove();
  }, [ready, unsupported, sync]);

  const handleResponse = useCallback((response: PushResponse) => {
    const key = responseKey(response.identifier, response.actionIdentifier);
    if (lastHandled.current === key) return;
    lastHandled.current = key;
    // A cold start taps before `/auth/me` answered (permissions still null, or offline with no cache): do not bounce
    // the user to the inbox for that; the screens' own PermissionGate and the server are the real gate.
    const wanted = resolvePushTarget(response.data);
    const granted = live.current.permissions;
    const target = granted === null ? wanted : allowedTarget(wanted, granted);
    const href = targetHref(target);
    if (href === null) live.current.openNotifications('inbox');
    else router.push(href as Parameters<typeof router.push>[0]);
    void clearColdStartResponse().catch(() => undefined);
  }, []);

  // Foreground banner, taps (warm), token rotation; then the tap that launched the app (cold start).
  const navigatorReady = Boolean(navigationKey);
  useEffect(() => {
    if (!ready || unsupported !== null || !navigatorReady) return;
    let cancelled = false;
    let dispose: (() => void) | undefined;
    void (async () => {
      try {
        await installForegroundHandler();
        const off = await subscribe({
          received: () => live.current.refreshUnreadCount(),
          tapped: handleResponse,
          token: (next) => {
            token.current = next;
            void sync();
          },
        });
        if (cancelled) {
          off();
          return;
        }
        dispose = off;
        const launched = await coldStartResponse();
        if (launched && !cancelled) handleResponse(launched);
      } catch {
        // No push surface on this device (no Play services, module missing): the status row already says why.
      }
    })();
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, [ready, unsupported, navigatorReady, handleResponse, sync]);

  // Sign-out: remove this phone's token while the session still works.
  useEffect(
    () =>
      addBeforeSignOut(async () => {
        const current = token.current ?? (await asyncStoragePrefs.getItem(PUSH_PREF_KEYS.token));
        const body = current ? deviceBody(current) : null;
        if (body === null) return;
        registered.current = null;
        await client.delete('/notifications/devices', { body });
      }),
    [addBeforeSignOut, client],
  );

  const answerRationale = useCallback(
    (allow: boolean) => {
      setRationale(false);
      void asyncStoragePrefs.setItem(PUSH_PREF_KEYS.prompted, '1').catch(() => undefined);
      if (allow) void sync(true);
      else setState({ kind: 'off' });
    },
    [sync],
  );

  const enable = useCallback(() => {
    if (actionFor(state) === 'openSettings') openAppSettings();
    else {
      void asyncStoragePrefs.setItem(PUSH_PREF_KEYS.prompted, '1').catch(() => undefined);
      void sync(true);
    }
  }, [state, sync]);

  const retry = useCallback(() => {
    void sync();
  }, [sync]);

  const value = useMemo<PushContextValue>(() => ({ state, enable, retry }), [state, enable, retry]);

  return (
    <PushContext.Provider value={value}>
      {children}
      {rationale ? (
        <ConfirmSheet
          visible
          title={t('push.rationale.title')}
          message={t('push.rationale.message')}
          confirmLabel={t('push.rationale.allow')}
          cancelLabel={t('push.rationale.later')}
          onConfirm={() => answerRationale(true)}
          onCancel={() => answerRationale(false)}
        />
      ) : null}
    </PushContext.Provider>
  );
}
