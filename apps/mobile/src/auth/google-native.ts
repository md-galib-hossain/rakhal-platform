/**
 * The only file that touches `@react-native-google-signin/google-signin` (ADR-011). The library throws while it is
 * being loaded when its native code is missing (Expo Go, or a build made before it was added), so it is loaded only
 * after `isGoogleSignInAvailable()` says the native module is there. Android only: iOS needs its own OAuth client.
 * Without `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` (the audience the API checks) the button stays hidden.
 */
import { Platform, TurboModuleRegistry } from 'react-native';

export type GoogleTokenResult =
  | { type: 'token'; idToken: string }
  | { type: 'cancelled' }
  | { type: 'noPlayServices' }
  | { type: 'network' }
  | { type: 'failed' };

/** Google's `CommonStatusCodes.NETWORK_ERROR`; the library does not name it in `statusCodes`. */
const NETWORK_ERROR_CODE = '7';

function webClientId(): string {
  return process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim() ?? '';
}

export function isGoogleSignInAvailable(): boolean {
  return Platform.OS === 'android' && webClientId() !== '' && TurboModuleRegistry.get('RNGoogleSignin') != null;
}

/** Shows the account chooser and returns the ID token. Never throws. */
export async function requestGoogleIdToken(): Promise<GoogleTokenResult> {
  if (!isGoogleSignInAvailable()) return { type: 'failed' };
  // `require`, not `import()`: just as lazy in Metro, and Jest can run it.
  const { GoogleSignin, statusCodes } =
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('@react-native-google-signin/google-signin') as typeof import('@react-native-google-signin/google-signin');
  try {
    GoogleSignin.configure({ webClientId: webClientId() });
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    // Forget the last account first, so the chooser appears however the previous session ended (sign-out, expiry,
    // or an account the server refused).
    await GoogleSignin.signOut().catch(() => null);
    const response = await GoogleSignin.signIn();
    if (response.type === 'cancelled') return { type: 'cancelled' };
    const idToken = response.data.idToken;
    return idToken ? { type: 'token', idToken } : { type: 'failed' };
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (code === statusCodes.SIGN_IN_CANCELLED || code === statusCodes.IN_PROGRESS) return { type: 'cancelled' };
    if (code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) return { type: 'noPlayServices' };
    if (code === NETWORK_ERROR_CODE) return { type: 'network' };
    return { type: 'failed' };
  }
}
