/**
 * Inventory category switcher (T-20261216-claude-05): at large system font scale the five segments wrap
 * onto two rows so labels do not split mid-word; at normal scale they stay one equal-width row.
 * Real layout is verified on the emulator; this guards the style switch.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, screen, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { ToastProvider } from '../components/feedback/Toast.tsx';
import { InventoryScreen } from './InventoryScreen.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(async () => {
  await cleanup();
  restoreMount();
});

const handler: Handler = (url, _body, method) => {
  if (url.endsWith('/auth/refresh')) return sessionReply(1);
  if (url.endsWith('/auth/me')) return ok({ permissions: ['*'] });
  if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo-farm', role: 'OWNER' }]);
  if (method === 'GET') return ok([]);
  return ok({});
};

async function switcherStyles(fontScale: number, locale: 'en' | 'bn') {
  const h = syncHarness({ handler });
  await mount(<h.Tree><ToastProvider><InventoryScreen /></ToastProvider></h.Tree>, { fontScale, locale });
  await waitFor(() => expect(screen.getByTestId('inventory-category-switcher')).toBeTruthy());
  return {
    row: StyleSheet.flatten(screen.getByTestId('inventory-category-switcher').props.style),
    seg: StyleSheet.flatten(screen.getByTestId('inventory-cat-semen').props.style),
  };
}

describe('inventory category switcher', () => {
  it('stays one equal-width row at normal font scale', async () => {
    const { row, seg } = await switcherStyles(1, 'en');
    expect(row.flexWrap).toBe('nowrap');
    expect(seg.flex).toBe(1);
  });

  it('wraps onto two rows at 200% font scale in English', async () => {
    const { row, seg } = await switcherStyles(2, 'en');
    expect(row.flexWrap).toBe('wrap');
    expect(seg.flexBasis).toBe('30%');
  });

  it('wraps onto two rows at 200% font scale in Bangla', async () => {
    const { row, seg } = await switcherStyles(2, 'bn');
    expect(row.flexWrap).toBe('wrap');
    expect(seg.flexBasis).toBe('30%');
  });
});
