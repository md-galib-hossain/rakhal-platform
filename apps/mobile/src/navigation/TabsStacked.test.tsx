/**
 * Stacked bottom bar (T-20261216-claude-07): at large system font scale the bar and the More items stack, with labels
 * that wrap by whole word at full size; at normal scale the bar is unchanged (one line that shrinks to fit).
 * Real layout is verified on the emulator; this guards the style switch.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import TabsLayout from '../../app/(tabs)/_layout.tsx';
import { fakeApi, ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), push: jest.fn() },
  usePathname: () => '/',
}));
jest.mock('expo-router/ui', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react') as typeof import('react');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require('react-native') as typeof import('react-native');
  return {
    Tabs: ({ children }: { children: React.ReactNode }) => React.createElement(View, { testID: 'tabs' }, children),
    TabSlot: () => React.createElement(View, { testID: 'tab-slot' }),
    TabList: ({ children }: { children: React.ReactNode }) => React.createElement(View, { testID: 'tab-list' }, children),
    TabTrigger: ({ children, name }: { children: React.ReactElement; name: string }) =>
      React.cloneElement(children as React.ReactElement<Record<string, unknown>>, { isFocused: name === 'index' }),
  };
});

beforeEach(async () => {
  await AsyncStorage.clear();
});
afterEach(restoreMount);

const handler: Handler = (url) => {
  if (url.endsWith('/auth/refresh')) return sessionReply(1);
  if (url.endsWith('/auth/me')) return ok({ permissions: ['*'] });
  if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Green Valley', slug: 'green-valley', role: 'OWNER' }]);
  return ok({});
};

async function open(fontScale: number, locale: 'en' | 'bn') {
  const api = fakeApi(handler, { refreshToken: 'refresh-0', farmId: 'farm-1' });
  await mount(
    <api.Wrapper>
      <TabsLayout />
    </api.Wrapper>,
    { fontScale, locale },
  );
  await screen.findByTestId('tab-milk');
}

const style = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style) as Record<string, unknown>;
const barLabel = (text: string) => screen.getByText(text);

describe('bottom bar by font scale', () => {
  it('1x: five equal columns, one shrinking line (unchanged)', async () => {
    await open(1, 'en');
    expect(style('tab-cattle').flex).toBe(1);
    expect(style('tab-cattle').flexBasis).toBeUndefined();
    const label = barLabel('Animal');
    expect(label.props.numberOfLines).toBe(1);
    expect(label.props.adjustsFontSizeToFit).toBe(true);
  });

  it.each([
    ['en', 'Animal'],
    ['bn', 'গরু'],
  ] as const)('2x %s: stacked, label wraps by whole word at full size, touch target stays 56dp', async (locale, text) => {
    await open(2, locale);
    const tab = style('tab-cattle');
    expect(tab.flex).toBeUndefined();
    expect(tab.flexBasis).toBe('auto');
    expect(tab.flexGrow).toBe(1);
    expect(tab.minHeight).toBeGreaterThanOrEqual(56);
    const label = barLabel(text);
    expect(label.props.numberOfLines).toBeUndefined();
    expect(label.props.adjustsFontSizeToFit).toBe(false);
  });

  it('2x: a word that still splits mid-word falls back to the one-line shrink guard', async () => {
    await open(2, 'en');
    const label = barLabel('Feeding');
    await act(async () => {
      fireEvent(label, 'textLayout', { nativeEvent: { lines: [{ text: 'Fee' }, { text: 'ding' }] } });
    });
    expect(barLabel('Feeding').props.numberOfLines).toBe(1);
    expect(barLabel('Feeding').props.adjustsFontSizeToFit).toBe(true);
    expect(barLabel('Animal').props.numberOfLines).toBeUndefined(); // other labels keep wrapping by word
  });

  it('2x: a clean whole-word wrap does not trigger the guard', async () => {
    await open(2, 'en');
    await act(async () => {
      fireEvent(barLabel('Feeding'), 'textLayout', { nativeEvent: { lines: [{ text: 'Feeding' }] } });
    });
    expect(barLabel('Feeding').props.numberOfLines).toBeUndefined();
  });
});

describe('More items by font scale', () => {
  async function openMore(fontScale: number, locale: 'en' | 'bn') {
    await open(fontScale, locale);
    await act(async () => {
      fireEvent.press(screen.getByTestId('tab-more'));
    });
    await screen.findByTestId('more-menu-inventory');
  }

  it('1x: rows under their area header, label on one line', async () => {
    await openMore(1, 'en');
    expect(screen.getByTestId('more-group-business')).toBeTruthy();
    expect(screen.getByText('Business')).toBeTruthy();
    expect(screen.getByText('Inventory').props.numberOfLines).toBeUndefined();
  });

  it.each([
    ['en', 'Inventory'],
    ['bn', 'ইনভেন্টরি'],
  ] as const)('2x %s: rows stay full width and at least 56dp tall, label never clipped', async (locale, text) => {
    await openMore(2, locale);
    expect(style('more-menu-inventory').minHeight).toBeGreaterThanOrEqual(56);
    const label = screen.getByText(text);
    expect(label.props.numberOfLines).toBeUndefined();
    expect(label.props.adjustsFontSizeToFit).toBeFalsy();
  });
});
