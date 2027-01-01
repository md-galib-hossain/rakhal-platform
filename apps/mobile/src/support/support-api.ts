/** Screenshot picking and `POST /feedback`. Online only: feedback is never queued (ADR-006). */
import { ApiError, NetworkError, type ApiClient } from '@rakhal/api-client';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import type { MessageKey } from '../i18n/messages.ts';
import { parseSubmitted, type Draft } from './support-model.ts';

/** Same limit as animal photos: the server keeps at most this long side. */
const MAX_LONG_SIDE = 1600;

export type ScreenshotPick = { status: 'picked'; uri: string } | { status: 'canceled' | 'failed' };

/** Gallery only, never cropped: a screenshot is sent as it looks. The system picker needs no permission. */
export async function pickScreenshot(): Promise<ScreenshotPick> {
  try {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    const asset = result.canceled ? undefined : result.assets[0];
    if (!asset) return { status: 'canceled' };
    if (Math.max(asset.width, asset.height) <= MAX_LONG_SIDE) return { status: 'picked', uri: asset.uri };
    const context = ImageManipulator.manipulate(asset.uri);
    context.resize(asset.width >= asset.height ? { width: MAX_LONG_SIDE } : { height: MAX_LONG_SIDE });
    const image = await context.renderAsync();
    const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 });
    context.release();
    image.release();
    return { status: 'picked', uri: saved.uri };
  } catch {
    return { status: 'failed' };
  }
}

/** Returns the new ticket, or `null` when the answer did not describe it. */
export async function sendFeedback(client: ApiClient, draft: Draft): Promise<{ id: string; code: string } | null> {
  const form = new FormData();
  form.append('category', draft.category ?? 'OTHER');
  form.append('message', draft.message.trim());
  // Expo's fetch reads a `File`; it rejects React Native's old `{ uri, name, type }` part.
  if (draft.screenshot) form.append('file', new File(draft.screenshot) as unknown as Blob);
  const { data } = await client.post<unknown>('/feedback', form);
  return parseSubmitted(data);
}

export function sendErrorKey(error: unknown): MessageKey {
  if (error instanceof NetworkError) return 'support.send.offline';
  if (error instanceof ApiError && error.status === 413) return 'support.send.tooLarge';
  if (error instanceof ApiError && error.status === 429) return 'support.send.tooMany';
  return 'support.send.failed';
}
