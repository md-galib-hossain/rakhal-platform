/**
 * Animal photo actions: pick (camera or gallery), upload, remove. Online-only: never queued offline (ADR-006).
 */
import { ApiError, NetworkError, type ApiClient } from '@rakhal/api-client';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import type { MessageKey } from '../i18n/messages.ts';

export type PhotoSource = 'camera' | 'gallery';

export type PickResult = { status: 'picked'; uri: string } | { status: 'canceled' | 'denied' | 'failed' };

const PICKER_OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: ['images'],
  allowsEditing: true,
  aspect: [1, 1],
  quality: 0.8,
};

export async function pickPhoto(source: PhotoSource): Promise<PickResult> {
  try {
    // The system photo picker needs no permission; only the camera does.
    if (source === 'camera') {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) return { status: 'denied' };
    }
    const result =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync(PICKER_OPTIONS)
        : await ImagePicker.launchImageLibraryAsync(PICKER_OPTIONS);
    const uri = result.canceled ? undefined : result.assets[0]?.uri;
    return uri ? { status: 'picked', uri } : { status: 'canceled' };
  } catch {
    return { status: 'failed' };
  }
}

const photoPath = (cattleId: string) => `/cattle/${encodeURIComponent(cattleId)}/photo`;

export async function uploadCattlePhoto(client: ApiClient, cattleId: string, uri: string): Promise<void> {
  const form = new FormData();
  // Expo's fetch reads a `File` (name, type, bytes); it rejects React Native's old `{ uri, name, type }` part.
  form.append('file', new File(uri) as unknown as Blob);
  await client.post(photoPath(cattleId), form);
}

export async function removeCattlePhoto(client: ApiClient, cattleId: string): Promise<void> {
  await client.delete(photoPath(cattleId));
}

/** What to tell the user when an upload or removal fails. */
export function photoErrorKey(error: unknown, fallback: MessageKey): MessageKey {
  if (error instanceof NetworkError) return 'cattle.photo.offline';
  if (error instanceof ApiError && error.status === 413) return 'cattle.photo.tooLarge';
  return fallback;
}
