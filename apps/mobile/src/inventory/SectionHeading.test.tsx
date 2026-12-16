/**
 * SectionHeading (T-20261216-claude-03): the row wraps so a heading action (Add tank) drops to its own
 * line instead of squeezing the title into a narrow column that splits Bangla words mid-conjunct at
 * 200% font scale. Layout itself is verified on the emulator; this guards the wrap + min title width.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, screen } from '@testing-library/react-native';
import { StyleSheet, Text as RNText } from 'react-native';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { SectionHeading } from './InventoryVisuals.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(async () => {
  await cleanup();
  restoreMount();
});

describe('SectionHeading', () => {
  it('wraps the row and keeps a minimum title width, with an action, in Bangla at 200%', async () => {
    await mount(
      <SectionHeading
        testID="heading"
        title="সংরক্ষণ ট্যাঙ্ক"
        countText="1"
        icon={<RNText>i</RNText>}
        action={<RNText>action</RNText>}
      />,
      { locale: 'bn', fontScale: 2 },
    );
    const row = StyleSheet.flatten(screen.getByTestId('heading').props.style);
    expect(row.flexWrap).toBe('wrap');
    const title = StyleSheet.flatten(screen.getByText('সংরক্ষণ ট্যাঙ্ক').props.style);
    expect(title.minWidth).toBeGreaterThanOrEqual(120);
    expect(screen.getByText('action')).toBeTruthy();
  });
});
