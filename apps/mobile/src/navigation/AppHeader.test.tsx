import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { AppHeader } from './AppHeader.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(restoreMount);

async function open(h: ReturnType<typeof syncHarness>) {
  await mount(
    <h.Tree>
      <AppHeader />
    </h.Tree>,
  );
  await waitFor(() => expect(h.sync().ready).toBe(true));
}

describe('AppHeader', () => {
  it('renders the brand logo and notification bell, but no offline icon when online', async () => {
    const h = syncHarness();
    await open(h);

    expect(screen.getByTestId('app-header-logo')).toBeTruthy();
    expect(screen.getByTestId('header-notifications')).toBeTruthy();
    expect(screen.queryByTestId('sync-pill')).toBeNull();
  });

  it('renders SyncStatusPill in the top bar when offline, opening SyncSheet when pressed', async () => {
    const h = syncHarness();
    h.setReachable(false);
    await open(h);

    await waitFor(() => expect(screen.getByTestId('sync-pill')).toBeTruthy());

    const syncPill = screen.getByTestId('sync-pill');
    expect(syncPill.props.accessibilityLabel).toBe('Offline');

    // Opening SyncSheet on tap
    fireEvent.press(syncPill);
    await waitFor(() => expect(screen.getByTestId('sync-sheet')).toBeTruthy());
  });
});
