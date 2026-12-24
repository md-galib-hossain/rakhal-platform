/** An Android Modal does not resize for the keyboard: the sheet has to lift and shrink itself. */
import { expect, it, jest } from '@jest/globals';
import { act, screen } from '@testing-library/react-native';
import { Keyboard, StyleSheet } from 'react-native';
import { mount } from '../../test-utils/mount.tsx';
import { Text } from '../primitives/Text.tsx';
import { SheetModal } from './SheetModal.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }) }));

it('lifts by the keyboard height and comes back down', async () => {
  const listeners: Record<string, (e: unknown) => void> = {};
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, fn: (e: unknown) => void) => {
    listeners[name] = fn;
    return { remove: () => {} };
  }) as never);

  await mount(
    <SheetModal visible onRequestClose={() => {}}>
      <Text role="body" color="foreground">
        body
      </Text>
    </SheetModal>,
  );
  const flat = (id: string) => StyleSheet.flatten(screen.getByTestId(id, { includeHiddenElements: true }).props.style);
  const before = flat('sheet-surface').maxHeight as number;

  await act(async () => listeners.keyboardDidShow!({ endCoordinates: { height: 600 } }));
  expect(flat('sheet-frame').paddingBottom).toBe(600);
  expect(flat('sheet-surface').maxHeight as number).toBeLessThan(before);

  await act(async () => listeners.keyboardDidHide!({}));
  expect(flat('sheet-frame').paddingBottom).toBe(0);
  expect(flat('sheet-surface').maxHeight).toBe(before);
});
