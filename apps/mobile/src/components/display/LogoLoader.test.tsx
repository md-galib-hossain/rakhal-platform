import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Animated } from 'react-native';
import { mount, restoreMount } from '../../test-utils/mount.tsx';
import { flatStyle } from '../../test-utils/touch-target.ts';
import { LogoLoader } from './LogoLoader.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(restoreMount);

const HIDDEN = { includeHiddenElements: true } as const;

function spyLoop() {
  const start = jest.fn();
  const stop = jest.fn();
  jest.spyOn(Animated, 'loop').mockImplementation((() => ({ start, stop, reset: () => {} })) as never);
  return { start, stop };
}

describe('LogoLoader', () => {
  it.each([
    ['en', 'Loading'],
    ['bn', 'লোড হচ্ছে'],
  ] as const)('is one busy node labelled for screen readers, with no visible text (%s)', async (locale, label) => {
    await mount(<LogoLoader testID="loader" logoTestID="logo" />, { locale });
    const node = screen.getByTestId('loader');
    expect(node.props.accessible).toBe(true);
    expect(node.props.accessibilityLabel).toBe(label);
    expect(node.props.accessibilityState).toMatchObject({ busy: true });
    expect(screen.getByTestId('logo', HIDDEN)).toBeTruthy();
    expect(screen.queryByText(/.+/)).toBeNull();
  });

  it('pulses, and stops the loop on unmount', async () => {
    const { start, stop } = spyLoop();
    const view = await mount(<LogoLoader />);
    await act(async () => {});
    expect(start).toHaveBeenCalledTimes(1);
    await view.unmount();
    expect(stop).toHaveBeenCalled();
  });

  it('is static under reduce motion', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    spyLoop();
    await mount(<LogoLoader />);
    await act(async () => {});
    expect(flatStyle(screen.getByTestId('logo-loader-pulse', HIDDEN)).opacity).toBe(1);
  });
});
