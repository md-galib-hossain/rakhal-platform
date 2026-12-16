import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { FeedScreen } from './FeedScreen.tsx';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn() },
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
}));

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(() => {
  cleanup();
  restoreMount();
});

const TODAY = '2026-12-16';

const grid = {
  date: TODAY,
  sections: [
    {
      id: 'plan1:HERD:',
      plan_id: 'plan1',
      plan_name: 'Lactating TMR',
      conflict: false,
      cattle_ids: ['c1', 'c2'],
      lines: [
        {
          line_id: 'l1',
          name: 'Silage',
          kg_per_day: 10,
          prefill_kg: 10,
          source: { source_type: 'FEED_ITEM', feed_item_id: 'item-1', feed_stock_id: null },
          stock_ok: true,
        },
      ],
    },
  ],
  cows: [
    {
      cattle_id: 'c1',
      name: 'Padma',
      tag_number: 'TAG-101',
      confirmed_offered_kg: null,
      fit: { severity: 'ok', estimated: false },
      program_conflict: false,
      planned_kg_by_line: { l1: 10 },
    },
    {
      cattle_id: 'c2',
      name: 'Jamuna',
      tag_number: 'TAG-102',
      confirmed_offered_kg: 10,
      fit: null,
      program_conflict: false,
      planned_kg_by_line: { l1: 10 },
    },
  ],
};

function serverHandler(opts: { permissions?: string[]; confirm?: Handler; posts?: Array<Record<string, unknown>> }): Handler {
  return (url, body, method) => {
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions: opts.permissions ?? ['*'] });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo', role: 'OWNER' }]);
    if (method === 'GET' && /\/feed\/grid(\?|$)/.test(url)) return ok(grid);
    if (method === 'POST' && url.endsWith('/feed/grid/confirm')) {
      opts.posts?.push(body ?? {});
      return (
        opts.confirm?.(url, body, method) ??
        ok({ id: 'dist-1', date: TODAY, total_actual_kg: 10, total_actual_cost: 450.5, sources: [], cows: [] })
      );
    }
    if (method === 'GET') return ok([]);
    return ok({ ok: true });
  };
}

async function render(h: ReturnType<typeof syncHarness>, locale: 'en' | 'bn' = 'en') {
  await mount(
    <h.Tree>
      <FeedScreen today={TODAY} />
    </h.Tree>,
    { locale },
  );
}

describe('FeedScreen', () => {
  it('shows the program, the animal to feed and the animal already fed', async () => {
    const h = syncHarness({ handler: serverHandler({}) });
    await render(h);
    await waitFor(() => expect(screen.getByTestId('feed-screen')).toBeTruthy());
    expect(screen.getByTestId('feed-section-plan1:HERD:')).toBeTruthy();
    expect(screen.getByTestId('feed-cow-c1')).toBeTruthy();
    expect(screen.getByTestId('feed-refusal-c1')).toBeTruthy();
    expect(screen.getByTestId('feed-fed-c2')).toBeTruthy(); // already fed: badge, no refusal input
    expect(screen.queryByTestId('feed-refusal-c2')).toBeNull();
    expect(screen.getByText('Confirm as planned (1)')).toBeTruthy();
  });

  it('confirms only the pending cow with its planned lines, no cost sent, and shows the server cost', async () => {
    const posts: Array<Record<string, unknown>> = [];
    const h = syncHarness({ handler: serverHandler({ posts }) });
    await render(h);
    await waitFor(() => expect(screen.getByTestId('feed-confirm')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('feed-confirm'));
    });
    await waitFor(() => expect(screen.getByTestId('feed-saved')).toBeTruthy());
    expect(posts).toHaveLength(1);
    expect(posts[0]).toEqual({
      date: TODAY,
      entries: [
        {
          cattleId: 'c1',
          lines: [{ planLineId: 'l1', sourceType: 'FEED_ITEM', feedItemId: 'item-1', offeredKg: 10 }],
        },
      ],
    });
    expect(JSON.stringify(posts[0])).not.toContain('cost');
  });

  it('a refused confirm shows the server reason and keeps the screen usable (nothing was written)', async () => {
    const posts: Array<Record<string, unknown>> = [];
    const h = syncHarness({
      handler: serverHandler({
        posts,
        confirm: () => ({ status: 400, json: { success: false, message: 'Not enough stock: 5 kg available' } }),
      }),
    });
    await render(h);
    await waitFor(() => expect(screen.getByTestId('feed-confirm')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('feed-confirm'));
    });
    await waitFor(() => expect(screen.getByTestId('feed-failure')).toBeTruthy());
    expect(screen.getByText(/Not enough stock: 5 kg available/)).toBeTruthy();
    expect(screen.queryByTestId('feed-saved')).toBeNull();
    expect(screen.getByTestId('feed-cow-c1')).toBeTruthy();
  });

  it('a user without feed.distribution-log sees a reason and cannot confirm', async () => {
    const posts: Array<Record<string, unknown>> = [];
    const h = syncHarness({ handler: serverHandler({ permissions: ['feed.read'], posts }) });
    await render(h);
    await waitFor(() => expect(screen.getByTestId('feed-blocked-reason')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('feed-confirm'));
    });
    expect(posts).toHaveLength(0);
  });

  it('renders in Bangla', async () => {
    const h = syncHarness({ handler: serverHandler({}) });
    await render(h, 'bn');
    await waitFor(() => expect(screen.getByTestId('feed-screen')).toBeTruthy());
    expect(screen.queryByText('Confirm as planned (1)')).toBeNull();
  });
});
