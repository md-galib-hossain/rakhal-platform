import type { ExpoConfig } from 'expo/config';

/**
 * Static config lives in app.json; this wraps it only to point Android at the Firebase client file (WP12b, push).
 * `google-services.json` is NOT in the repo (gitignored). EAS builds get it from a file environment variable named
 * `GOOGLE_SERVICES_JSON` (a path); a local `eas build --local` or prebuild uses `./google-services.json` next to this
 * file. Without it the app still runs (Expo Go, Metro); only a native build that needs FCM fails, with Expo's own error.
 * Agents never create or print this file (owner decision D8).
 */
export default ({ config }: { config: ExpoConfig }): ExpoConfig => ({
  ...config,
  android: {
    ...config.android,
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON ?? './google-services.json',
  },
});
