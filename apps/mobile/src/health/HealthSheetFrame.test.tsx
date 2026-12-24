/** The pinned footer must clear the Android keyboard: a spacer of its height, gone when it closes. */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, screen } from '@testing-library/react-native';
import { Keyboard } from 'react-native';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { HealthSheetFrame } from './HealthSheetFrame.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(() => {
  jest.restoreAllMocks();
  restoreMount();
});

describe('HealthSheetFrame', () => {
  it('adds room for the keyboard while it is open', async () => {
    const listeners: Record<string, (e: unknown) => void> = {};
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, cb: (e: unknown) => void) => {
      listeners[name] = cb;
      return { remove: () => {} };
    }) as never);
    await mount(
      <HealthSheetFrame visible title="Sheet" onClose={() => {}} testID="frame">
        {null}
      </HealthSheetFrame>,
    );
    expect(screen.queryByTestId('frame-keyboard')).toBeNull();
    await act(async () => listeners.keyboardDidShow?.({ endCoordinates: { height: 300 } }));
    expect(screen.getByTestId('frame-keyboard').props.style).toEqual({ height: 300 });
    await act(async () => listeners.keyboardDidHide?.({}));
    expect(screen.queryByTestId('frame-keyboard')).toBeNull();
  });
});
