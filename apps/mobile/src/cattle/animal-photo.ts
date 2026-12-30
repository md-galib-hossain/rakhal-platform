/**
 * Animal photo actions: pick (camera or gallery), upload, remove. Online-only: never queued offline (ADR-006).
 */
import { ApiError, NetworkError, type ApiClient } from '@rakhal/api-client';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import type { MessageKey } from '../i18n/messages.ts';
import { toPhoto, type CattlePhoto } from './cattle-model.ts';

export type PhotoSource = 'camera' | 'gallery';

export type PickResult = { status: 'picked'; uri: string } | { status: 'canceled' | 'denied' | 'failed' };

const PICKER_OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: ['images'],
  allowsEditing: true,
  aspect: [1, 1],
  quality: 0.8,
};

/** The server refuses images over 25 megapixels and keeps at most this long side, so nothing larger is sent. */
const MAX_LONG_SIDE = 1600;

async function downscale({ uri, width, height }: ImagePicker.ImagePickerAsset): Promise<string> {
  if (Math.max(width, height) <= MAX_LONG_SIDE) return uri;
  const context = ImageManipulator.manipulate(uri);
  context.resize(width >= height ? { width: MAX_LONG_SIDE } : { height: MAX_LONG_SIDE });
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 });
  context.release();
  image.release();
  return saved.uri;
}

/** `aspect` is the crop frame of the system editor: square for an animal or a logo, wide for a cover. */
export async function pickPhoto(source: PhotoSource, aspect: [number, number] = [1, 1]): Promise<PickResult> {
  const options = { ...PICKER_OPTIONS, aspect };
  try {
    // The system photo picker needs no permission; only the camera does.
    if (source === 'camera') {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) return { status: 'denied' };
    }
    const result =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
    const asset = result.canceled ? undefined : result.assets[0];
    return asset ? { status: 'picked', uri: await downscale(asset) } : { status: 'canceled' };
  } catch {
    return { status: 'failed' };
  }
}

const photoPath = (cattleId: string) => `/cattle/${encodeURIComponent(cattleId)}/photo`;

/** Returns the stored photo, or `undefined` if the answer did not describe it. */
export async function uploadCattlePhoto(client: ApiClient, cattleId: string, uri: string): Promise<CattlePhoto | undefined> {
  const form = new FormData();
  // Expo's fetch reads a `File` (name, type, bytes); it rejects React Native's old `{ uri, name, type }` part.
  form.append('file', new File(uri) as unknown as Blob);
  const { data } = await client.post<unknown>(photoPath(cattleId), form);
  return toPhoto(data) ?? undefined;
}

export async function removeCattlePhoto(client: ApiClient, cattleId: string): Promise<null> {
  await client.delete(photoPath(cattleId));
  return null;
}

/** What to tell the user when an upload or removal fails. */
export function photoErrorKey(error: unknown, fallback: MessageKey): MessageKey {
  if (error instanceof NetworkError) return 'cattle.photo.offline';
  if (error instanceof ApiError && error.status === 413) return 'cattle.photo.tooLarge';
  return fallback;
}
