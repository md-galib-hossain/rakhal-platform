/** The window does not resize for the keyboard on Android: the page has to pad by the part the keyboard covers. */
import { expect, it, jest } from '@jest/globals';
import { act, screen } from '@testing-library/react-native';
import { Keyboard, StyleSheet, View } from 'react-native';
import { mount } from '../../test-utils/mount.tsx';
import { focusedScrollOffset, KeyboardRoom } from './KeyboardRoom.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));

it('pads by the covered height and releases it', async () => {
  const listeners: Record<string, ((e: unknown) => void)[]> = {};
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, fn: (e: unknown) => void) => {
    (listeners[name] ??= []).push(fn);
    return { remove: () => {} };
  }) as never);
  // A page from y=0 to y=800, keyboard top at 500: 300 covered.
  jest
    .spyOn(View.prototype as unknown as { measure: (cb: (...n: number[]) => void) => void }, 'measure')
    .mockImplementation((cb) => cb(0, 0, 400, 800, 0, 0));

  await mount(<KeyboardRoom testID="room">{null}</KeyboardRoom>);
  const padding = () => StyleSheet.flatten(screen.getByTestId('room').props.style).paddingBottom;

  await act(async () => listeners.keyboardDidShow!.forEach((fn) => fn({ endCoordinates: { screenY: 500 } })));
  expect(padding()).toBe(300);
  await act(async () => listeners.keyboardDidHide!.forEach((fn) => fn({})));
  expect(padding()).toBe(0);
});

it('scrolls so the input ends just above the visible bottom of the list', () => {
  // List from 200 to 600, keyboard top at 700: the list's own bottom is what counts.
  expect(focusedScrollOffset(900, 200, 400, 700)).toBe(900 - 400 + 16);
  // The same list running behind the keyboard: the keyboard top counts.
  expect(focusedScrollOffset(900, 200, 800, 500)).toBe(900 - 300 + 16);
  // Already near the top of the content: no scroll.
  expect(focusedScrollOffset(100, 200, 400, 700)).toBe(0);
});
