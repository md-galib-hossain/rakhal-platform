import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import Activity from '../../app/(tabs)/activity.tsx';
import { fail, ok, sessionReply, type Handler, type Reply } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount, type MountOptions } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  useFocusEffect: () => {},
}));

afterEach(restoreMount);

const entry = (id: string) => ({
  id,
  timestamp: '2026-12-20T06:00:00.000Z',
  module: 'FINANCE',
  eventTitle: `Title ${id}`,
  actionDetails: 'Paid [Rahim].',
  aqrImpact: null,
  financialImpact: -500,
  actor: { id: 'u1', name: 'Karim' },
  actorType: 'user',
  relatedCattleId: 'cow-1',
});

const page = (items: unknown[], endCursor: string | null = null): Reply => ({
  status: 200,
  json: { success: true, data: items, meta: { endCursor, hasNextPage: endCursor !== null } },
});

async function open(list: (url: string) => Reply, permissions = ['*'], options: MountOptions = {}) {
  const urls: string[] = [];
  const handler: Handler = (url) => {
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Green Valley', slug: 'gv', role: 'OWNER' }]);
    if (url.includes('/verify-chain')) return ok({ valid: true, entries: 2, brokenAt: null });
    if (url.includes('/activity-log')) {
      urls.push(url);
      return list(url);
    }
    return ok([]);
  };
  const h = syncHarness({ handler });
  await mount(
    <h.Tree>
      <Activity />
    </h.Tree>,
    options,
  );
  return { urls };
}

/** The search box is closed until its button is pressed. */
async function openSearch(id: string) {
  if (!screen.queryByTestId(`${id}-search`)) await fireEvent.press(screen.getByTestId(`${id}-search-open`));
  return screen.findByTestId(`${id}-search`);
}

describe('ActivityScreen', () => {
  it('lists entries, shows the chain badge, loads the next page and opens the animal', async () => {
    await open((url) => (url.includes('cursor=c2') ? page([entry('b')]) : page([entry('a')], 'c2')));
    await waitFor(() => expect(screen.getByTestId('activity-entry-a')).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId('activity-chain')).toBeTruthy());
    expect(screen.getByText('Verified')).toBeTruthy();
    expect(screen.getByText('By Karim')).toBeTruthy();
    expect(screen.getByText('Amount −৳500')).toBeTruthy();

    expect(screen.getByLabelText('Date, All dates')).toBeTruthy();
    expect(screen.getByLabelText('View animal, Title a')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('activity-animal-a'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/cattle/[id]', params: { id: 'cow-1' } });

    await fireEvent(screen.getByTestId('activity-list'), 'endReached');
    await waitFor(() => expect(screen.getByTestId('activity-entry-b')).toBeTruthy());
    expect(screen.queryByTestId('activity-loading-more')).toBeNull();
    await act(async () => {});
  });

  it('folds and unfolds the entries of a date, and still reaches older dates while folded', async () => {
    const older = { ...entry('old'), timestamp: '2026-12-19T06:00:00.000Z' };
    await open((url) => (url.includes('cursor=c2') ? page([older]) : page([entry('a')], 'c2')));
    await waitFor(() => expect(screen.getByTestId('activity-entry-a')).toBeTruthy());
    const header = screen.getByTestId('activity-day-2026-12-20');
    expect(header).toBeExpanded();
    expect(screen.getByLabelText('20 Dec, 2026')).toBeTruthy();

    await fireEvent.press(header);
    expect(screen.queryByTestId('activity-entry-a')).toBeNull();
    expect(screen.getByTestId('activity-day-2026-12-20')).toBeCollapsed();
    await waitFor(() => expect(screen.getByTestId('activity-entry-old')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('activity-day-2026-12-20'));
    expect(screen.getByTestId('activity-entry-a')).toBeTruthy();
    await act(async () => {});
  });

  it('does not load more on scroll while a search is typed', async () => {
    const { urls } = await open(() => page([entry('a')], 'c2'));
    await waitFor(() => expect(screen.getByTestId('activity-entry-a')).toBeTruthy());
    await fireEvent.changeText(await openSearch('activity'), 'Title');
    await fireEvent(screen.getByTestId('activity-list'), 'endReached');
    expect(urls.some((u) => u.includes('cursor=c2'))).toBe(false);
    await act(async () => {});
  });

  it('keeps the rows and offers a retry when the next page fails', async () => {
    let calls = 0;
    await open((url) => {
      if (!url.includes('cursor=c2')) return page([entry('a')], 'c2');
      return (calls += 1) === 1 ? fail(500) : page([entry('b')]);
    });
    await waitFor(() => expect(screen.getByTestId('activity-entry-a')).toBeTruthy());
    await fireEvent(screen.getByTestId('activity-list'), 'endReached');
    await waitFor(() => expect(screen.getByTestId('activity-more-failed')).toBeTruthy());
    expect(screen.getByTestId('activity-entry-a')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('activity-load-more-retry'));
    await waitFor(() => expect(screen.getByTestId('activity-entry-b')).toBeTruthy());
    await act(async () => {});
  });

  it('sends the module filter to the server and shows the empty state', async () => {
    const { urls } = await open((url) => (url.includes('module=BREEDING') ? page([]) : page([entry('a')])));
    await waitFor(() => expect(screen.getByTestId('activity-entry-a')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('activity-module-BREEDING'));
    await waitFor(() => expect(screen.getByTestId('activity-empty')).toBeTruthy());
    expect(urls.some((u) => u.includes('module=BREEDING'))).toBe(true);
    await act(async () => {});
  });

  it('shows an error with retry when the first load fails', async () => {
    let calls = 0;
    await open(() => ((calls += 1) === 1 ? fail(500) : page([entry('a')])));
    await waitFor(() => expect(screen.getByTestId('activity-error')).toBeTruthy());
    await fireEvent.press(screen.getByText('Try again'));
    await waitFor(() => expect(screen.getByTestId('activity-entry-a')).toBeTruthy());
    await act(async () => {});
  });

  it('denies an account without activity.read and fetches nothing', async () => {
    const { urls } = await open(() => page([]), ['cattle.read']);
    await waitFor(() => expect(screen.getByTestId('permission-denied')).toBeTruthy());
    expect(urls).toHaveLength(0);
  });

  it('renders in Bangla, dark, at 200% font', async () => {
    await open(() => page([entry('a')]), ['*'], { locale: 'bn', scheme: 'dark', fontScale: 2 });
    await waitFor(() => expect(screen.getByTestId('activity-entry-a')).toBeTruthy());
    await act(async () => {});
  });
});
