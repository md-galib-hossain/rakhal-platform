import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, screen, waitFor } from '@testing-library/react-native';
import { useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { mount, restoreMount } from '../../test-utils/mount.tsx';
import { AnimatedNumber } from './AnimatedNumber.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(() => {
  restoreMount();
  jest.restoreAllMocks();
});

let setValue: (n: number) => void = () => {};
function Harness({ start, format }: { start: number; format: (n: number) => string }) {
  const [v, set] = useState(start);
  setValue = set;
  return <AnimatedNumber value={v} digits={1} format={format} testID="n" />;
}

const fmt = (n: number) => `${n} kg`;

describe('AnimatedNumber', () => {
  it('starts settled, so a row scrolling into a list shows its figure at once', async () => {
    await mount(<AnimatedNumber value={5} digits={1} format={fmt} testID="n" />);
    expect(screen.getByTestId('n').props.children).toBe('5 kg');
  });

  it('counts up from 0 when asked and ends on the exact figure', async () => {
    await mount(<AnimatedNumber value={2.2} digits={1} fromZero format={fmt} testID="n" />);
    expect(screen.getByTestId('n').props.children).toBe('0 kg');
    await waitFor(() => expect(screen.getByTestId('n').props.children).toBe('2.2 kg'), { timeout: 2000 });
  });

  it('counts from the old value to the new one, never past the final precision', async () => {
    const seen: string[] = [];
    const rec = (n: number) => {
      const text = fmt(n);
      seen.push(text);
      return text;
    };
    await mount(<Harness start={1} format={rec} />);
    await act(async () => setValue(3.4));
    await waitFor(() => expect(screen.getByTestId('n').props.children).toBe('3.4 kg'), { timeout: 2000 });
    expect(seen.length).toBeGreaterThan(3); // it moved through steps, it did not jump
    for (const text of seen) expect(text).toMatch(/^\d+(\.\d)? kg$/);
  });

  it('jumps straight to the new figure when reduced motion is on', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    await mount(<Harness start={1} format={fmt} />);
    await act(async () => {});
    await act(async () => setValue(4));
    expect(screen.getByTestId('n').props.children).toBe('4 kg');
  });

  it('gives the screen reader the final text, not the count', async () => {
    await mount(<AnimatedNumber value={7} digits={0} fromZero format={fmt} testID="n" />);
    expect(screen.getByTestId('n').props.accessibilityLabel).toBe('7 kg');
  });
});
