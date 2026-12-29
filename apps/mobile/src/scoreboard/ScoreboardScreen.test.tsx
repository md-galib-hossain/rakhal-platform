import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import Scoreboard from '../../app/(tabs)/scoreboard.tsx';
import { ToastProvider } from '../components/feedback/Toast.tsx';
import { fail, ok, sessionReply, type Handler, type Reply } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount, type MountOptions } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { AqrSheet } from './AqrSheet.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: () => {} }));

afterEach(restoreMount);

const summary = {
  month: '2026-12',
  days_left: 4,
  past_months: ['2026-11'],
  farm_name: 'Green Valley',
  district: null,
  division: null,
  leaderboard_joined: false,
  score: 71.5,
  previous_score: 70,
  parts: [{ key: 'milk', points: 30, max: 40 }],
  litres_per_cow: 9,
  full_litres: 12,
  logged_days: 25,
  window_days: 30,
  min_logged_days: 20,
  streak_days: 9,
  animals: 3,
  herd_size: '11-50',
};
const animal = (rank: number, over: object = {}) => ({
  rank,
  rank_change: rank === 1 ? 2 : null,
  name: `Cow ${rank}`,
  farm_name: 'Green Valley',
  district: null,
  score: 90 - rank,
  is_own: true,
  cattle_id: `c${rank}`,
  tag: `T-${rank}`,
  litres_per_day: 14,
  ...over,
});
const aqr = {
  cattle_id: 'c1',
  name: 'Cow 1',
  category: 'COW',
  score: 63,
  missing: null,
  parts: [
    { key: 'milk', max: 55, points: 43, lines: [{ code: 'milk_yield', points: 33, params: { litres: 14, expected: 12 } }] },
    { key: 'health', max: 25, points: 0, lines: [{ code: 'sick_active', points: -25, params: { condition: 'MASTITIS', severity: 'HIGH', repeat: 0 } }] },
    { key: 'breeding', max: 20, points: null, lines: [] },
  ],
  previous_month: { month: '2026-11', score: 60 },
  badges: [{ code: 'TOP_MILKER', key: '2026-11' }],
  rules: { part_max: { COW: { milk: 55, health: 25, breeding: 20 } } },
};
const noScore = { ...aqr, score: null, missing: { code: 'few_milk_records', params: { logged: 2, needed: 7 } }, parts: [], previous_month: null, badges: [] };

interface Options {
  board?: (url: string) => Reply;
  sum?: object;
  sumReply?: Reply;
  breakdown?: Reply;
  profile?: (url: string) => Reply;
  permissions?: string[];
  mount?: MountOptions;
  tree?: React.ReactElement;
}

async function open({ board, profile, sum = summary, sumReply, breakdown = ok(aqr), permissions = ['*'], mount: options, tree }: Options = {}) {
  const calls: { method: string; url: string; body: unknown }[] = [];
  const handler: Handler = (url, body, method) => {
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Green Valley', slug: 'gv', role: 'OWNER' }]);
    calls.push({ method, url, body });
    if (url.includes('/scoreboard/summary')) return sumReply ?? ok(sum);
    if (url.includes('/scoreboard/badges')) return ok({ entries: [{ code: 'STREAK_7', key: 'x', earned_at: '2026-12-20', cattle_id: null, name: null }] });
    if (url.includes('/aqr')) return breakdown;
    if (/\/scoreboard\/(farms|animals)\/[FA]-/.test(url)) return profile?.(url) ?? ok({});
    if (url.includes('/scoreboard/animals') || url.includes('/scoreboard/leaderboard'))
      return board?.(url) ?? ok({ entries: [animal(1), animal(2)], own: [], meta: { page: 1, has_more: false } });
    return ok({});
  };
  const h = syncHarness({ handler });
  await mount(<h.Tree>
      <ToastProvider>{tree ?? <Scoreboard />}</ToastProvider>
    </h.Tree>, options);
  return calls;
}

describe('ScoreboardScreen', () => {
  it('shows the farm score, streak and badges, and explains an own animal on tap', async () => {
    await open();
    await waitFor(() => expect(screen.getByTestId('board-row-1-0')).toBeTruthy());
    expect(screen.getByLabelText('Farm score, 71.5 of 100, +1.5 since last month')).toBeTruthy();
    expect(screen.getByLabelText('Milk logged in a row, 9 days')).toBeTruthy();
    expect(screen.getByLabelText('Badges, 1 of 8')).toBeTruthy();
    expect(screen.getByText('December 2026, days left: 4')).toBeTruthy();
    expect(screen.getByLabelText('Place 1, Cow 1, T-1, 14 L a day, 89 of 100, Up 2')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('board-row-1-0'));
    await waitFor(() => expect(screen.getByText('14 L a day. 12 L is usual at this stage.')).toBeTruthy());
    expect(screen.getByLabelText('Mastitis (High), under treatment, −25')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('aqr-open-animal'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/cattle/[id]', params: { id: 'c1' } });
  });

  it('shows the badge shelf: earned, locked with how to earn it, and the next streak goal', async () => {
    await open();
    await waitFor(() => expect(screen.getByLabelText('Badges, 1 of 8')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('board-badges'));
    await waitFor(() => expect(screen.getByText('21 more days of milk records to the 30-day badge')).toBeTruthy());
    expect(screen.getAllByText('Not earned yet')).toHaveLength(7);
    expect(screen.getByText('Log milk 30 days in a row')).toBeTruthy();
    // Every badge says how it is earned and what starts over, earned ones too.
    expect(screen.getByText('Log milk 7 days in a row')).toBeTruthy();
    expect(screen.getAllByText('Earned once and kept forever. A missed day starts the count again from 0.')).toHaveLength(3);
  });

  it.each([
    ['en', 'light', 1, 'How the scoreboard works', 'When scores are the same'],
    ['bn', 'dark', 2, 'স্কোরবোর্ড কীভাবে চলে', 'স্কোর সমান হলে'],
  ] as const)('explains scores, places, ties and badges from the info button (%s, %s, %s)', async (locale, scheme, fontScale, title, ties) => {
    await open({ mount: { locale, scheme, fontScale } });
    const button = await waitFor(() => screen.getByTestId('board-guide-button'));
    expect(button.props.accessibilityLabel).toBe(title);
    await fireEvent.press(button);
    await waitFor(() => expect(screen.getByTestId('board-guide')).toBeTruthy());
    expect(screen.getByText(ties)).toBeTruthy();
    expect(within(screen.getByTestId('guide-badges')).getAllByTestId(/^guide-badge-/)).toHaveLength(8);
    for (const part of ['score', 'places', 'months', 'privacy']) expect(screen.getByTestId(`guide-${part}`)).toBeTruthy();
  });

  it('opens the guide even when the board could not load', async () => {
    await open({ board: () => fail(500, 'INTERNAL') });
    await fireEvent.press(await waitFor(() => screen.getByTestId('board-guide-button')));
    await waitFor(() => expect(screen.getByText('Each place has only one animal or farm.', { exact: false })).toBeTruthy());
  });

  it('puts three on the podium and the rest in rows; rows only at large text', async () => {
    const board = () => ok({ entries: [1, 2, 3, 4].map((r) => animal(r)), own: [], meta: { page: 1, has_more: false } });
    await open({ board });
    await waitFor(() => expect(screen.getByTestId('board-podium')).toBeTruthy());
    const inside = within(screen.getByTestId('board-podium'));
    expect(inside.getByTestId('board-row-1-2')).toBeTruthy();
    expect(inside.queryByTestId('board-row-1-3')).toBeNull();
    expect(screen.getByLabelText('Place 4, Cow 4, T-4, 14 L a day, 86 of 100, New')).toBeTruthy();
  });

  it('names a past month as its winners', async () => {
    await open();
    await waitFor(() => expect(screen.getByText('December 2026, days left: 4')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('board-filter-button'));
    await waitFor(() => expect(screen.getByTestId('board-month-2026-11')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('board-month-2026-11'));
    await fireEvent.press(screen.getByTestId('board-filter-apply'));
    await waitFor(() => expect(screen.getByText('Best of November 2026')).toBeTruthy());
  });

  it('has no podium at 200% text, and every place is still there', async () => {
    const board = () => ok({ entries: [1, 2, 3, 4].map((r) => animal(r)), own: [], meta: { page: 1, has_more: false } });
    await open({ board, mount: { locale: 'bn', scheme: 'dark', fontScale: 2 } });
    await waitFor(() => expect(screen.getByTestId('board-row-1-0')).toBeTruthy());
    expect(screen.queryByTestId('board-podium')).toBeNull();
    expect(screen.getByTestId('board-row-1-3')).toBeTruthy();
  });

  it('explains the farm score', async () => {
    await open();
    await waitFor(() => expect(screen.getByTestId('board-farm-score')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('board-farm-score'));
    await waitFor(() => expect(screen.getByText(/12 litres earns full points. Now: 9/)).toBeTruthy());
  });

  it('offers the plans when other farms are locked, without asking to join', async () => {
    await open({ board: (url) => (url.includes('leaderboard') ? fail(403, 'FORBIDDEN') : ok({ entries: [], meta: {} })) });
    await waitFor(() => expect(screen.getByTestId('board-empty')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('board-view-farms'));
    await waitFor(() => expect(screen.getByTestId('board-locked')).toBeTruthy());
    expect(screen.queryByTestId('board-join-banner')).toBeNull();
    await fireEvent.press(screen.getByText('See plans'));
    expect(router.push).toHaveBeenCalledWith('/subscription');
  });

  it('joins only after a district is chosen, and saves the district first', async () => {
    const calls = await open();
    await waitFor(() => expect(screen.getByTestId('board-row-1-0')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('board-view-animals'));
    await waitFor(() => expect(screen.getByTestId('board-join')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('board-join'));
    expect(screen.getByText(/They never see money, litres, tag numbers/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('join-agree'));
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await fireEvent.press(screen.getByTestId('join-district'));
    await fireEvent.changeText(screen.getByTestId('join-district-search'), 'gazi');
    await fireEvent.press(screen.getByTestId('join-district-Gazipur'));
    await fireEvent.press(screen.getByTestId('join-agree'));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const writes = calls.filter((c) => c.method !== 'GET');
    expect(writes.map((c) => [c.method, c.body])).toEqual([
      ['PATCH', { district: 'Gazipur', division: 'Dhaka' }],
      ['POST', { accept_data_visibility_terms: true }],
    ]);
  });

  it('pins the own place that is further down; without a Rakhal ID another farm’s animal opens nothing', async () => {
    await open({
      sum: { ...summary, leaderboard_joined: true, district: 'Gazipur' },
      board: () =>
        ok({
          entries: [animal(1, { is_own: false, cattle_id: null, tag: null, litres_per_day: null, farm_name: 'Rahim Dairy', district: 'Pabna' })],
          own: [animal(60)],
          meta: { page: 1, has_more: false },
        }),
    });
    await waitFor(() => expect(screen.getByTestId('board-row-1-0')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('board-view-animals'));
    await waitFor(() => expect(screen.getByText('Your best place')).toBeTruthy());
    expect(screen.getByLabelText('Your best place, Place 60, Cow 60, You, Green Valley, T-60, 14 L a day, 30 of 100, New')).toBeTruthy();
    expect(screen.getByLabelText('Place 1, Cow 1, Rahim Dairy, Pabna, 89 of 100, Up 2').props.accessibilityRole).toBeUndefined();
    expect(screen.queryByTestId('board-join-banner')).toBeNull();
    expect(screen.getByTestId('board-leave')).toBeTruthy();
  });

  const joined = { ...summary, leaderboard_joined: true, district: 'Gazipur', farm_public_id: 'F-M4N5P' };
  const jamuna = (rank: number, animalId: string, farmId: string) =>
    animal(rank, { name: null, is_own: false, cattle_id: null, tag: null, litres_per_day: null, farm_name: 'Jamuna Dairy', district: 'Bogura', public_id: animalId, farm_public_id: farmId });
  const animalProfile = {
    public_id: 'A-7K4M2X', name: null, category: 'COW', is_own: false,
    farm: { public_id: 'F-7K4M2', name: 'Jamuna Dairy', district: 'Bogura' },
    month: '2026-12', score: 89, rank: 1, total: 12, badges: ['TOP_MILKER', 'SOMETHING_NEW'],
    history: [{ month: '2026-12', score: 89, rank: 1, total: 12 }, { month: '2026-11', score: 80, rank: 4, total: 9 }],
  };
  const farmProfile = {
    public_id: 'F-7K4M2', name: 'Jamuna Dairy', district: 'Bogura', is_own: false,
    month: '2026-12', score: null, rank: null, total: null, history: [], badges: [],
    top_animals: [{ public_id: 'A-7K4M2X', name: null, category: 'COW', score: 89 }],
  };

  it('tells same-named farms apart by ID and opens an animal, then her farm, then goes back', async () => {
    const calls = await open({
      sum: joined,
      board: () => ok({ entries: [jamuna(1, 'A-7K4M2X', 'F-7K4M2'), jamuna(2, 'A-9QRST3', 'F-W8XYZ')], own: [], meta: { page: 1, has_more: false } }),
      profile: (url) => ok(url.includes('/farms/') ? farmProfile : animalProfile),
    });
    await waitFor(() => expect(screen.getByTestId('board-row-1-0')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('board-view-animals'));
    await waitFor(() => expect(screen.getByLabelText('Place 2, A-9QRST3, Rakhal ID A-9QRST3, Jamuna Dairy, Bogura, 88 of 100, New')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('board-row-1-0'));
    await waitFor(() => expect(screen.getByText('Rakhal ID A-7K4M2X')).toBeTruthy());
    expect(screen.getByText('Place 1 of 12 · December 2026')).toBeTruthy();
    expect(within(screen.getByTestId('profile-badges')).getByText('Top milker')).toBeTruthy();
    expect(screen.getByTestId('profile-month-2026-11')).toBeTruthy();
    expect(screen.queryByTestId('profile-month-2026-12')).toBeNull();
    expect(screen.queryByTestId('profile-back')).toBeNull();

    await fireEvent.press(screen.getByLabelText('Jamuna Dairy, Rakhal ID F-7K4M2'));
    await waitFor(() => expect(screen.getByText('No score this month')).toBeTruthy());
    expect(screen.getByText('No badges yet')).toBeTruthy();
    expect(screen.getByLabelText('A-7K4M2X, Cow, 89 of 100')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('profile-back'));
    await waitFor(() => expect(screen.getByText('Rakhal ID A-7K4M2X')).toBeTruthy());
    expect(calls.some((c) => c.url.includes('/cattle/'))).toBe(false);
  });

  it('opens a farm by its ID, the own farm with its full score, and says when a farm has left', async () => {
    const farm = (rank: number, id: string, own: boolean) => ({ rank, rank_change: 0, farm_public_id: id, farm_name: 'Jamuna Dairy', district: 'Bogura', score: 70, is_own: own });
    await open({
      sum: joined,
      board: (url) =>
        url.includes('top_firms')
          ? ok({ entries: [farm(1, 'F-7K4M2', false), farm(2, 'F-M4N5P', true)], own: [], meta: { page: 1, has_more: false } })
          : ok({ entries: [animal(1)], own: [], meta: { page: 1, has_more: false } }),
      profile: () => fail(404, 'NOT_FOUND'),
    });
    await waitFor(() => expect(screen.getByTestId('board-row-1-0')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('board-view-farms'));
    await waitFor(() => expect(screen.getByLabelText('Place 1, Jamuna Dairy, Rakhal ID F-7K4M2, Bogura, 70 of 100, Same place')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('board-row-1-0'));
    await waitFor(() => expect(screen.getByText('No longer on the scoreboard')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('profile-sheet-close'));
    await fireEvent.press(screen.getByTestId('board-row-1-1'));
    await waitFor(() => expect(screen.getByText('Green Valley · F-M4N5P')).toBeTruthy());
  });

  it('shows one message and one retry when nothing can load, and the retry reloads both', async () => {
    const calls = await open({ sumReply: 'network', board: () => 'network' });
    await waitFor(() => expect(screen.getByTestId('board-error')).toBeTruthy());
    expect(screen.queryByTestId('board-summary-error')).toBeNull();
    expect(screen.getAllByText('Try again')).toHaveLength(1);

    const count = (path: string) => calls.filter((c) => c.url.includes(path)).length;
    const before = [count('/scoreboard/summary'), count('/scoreboard/animals')];
    await fireEvent.press(screen.getByText('Try again'));
    await waitFor(() => expect(count('/scoreboard/summary')).toBeGreaterThan(before[0]!));
    expect(count('/scoreboard/animals')).toBeGreaterThan(before[1]!);
  });

  it('keeps a retry for the header when only the farm score fails', async () => {
    await open({ sumReply: fail(500, 'INTERNAL') });
    await waitFor(() => expect(screen.getByTestId('board-summary-error')).toBeTruthy());
    expect(screen.getByTestId('board-row-1-0')).toBeTruthy();
    expect(screen.queryByTestId('board-error')).toBeNull();
  });

  it('shows only the error when the farm score fails and the list is empty', async () => {
    const calls = await open({ sumReply: 'network', board: () => ok({ entries: [], own: [], meta: { page: 1, has_more: false } }) });
    await fireEvent.press(screen.getByTestId('board-view-farms'));
    await waitFor(() => expect(screen.getByTestId('board-summary-error')).toBeTruthy());
    expect(screen.queryByTestId('board-empty')).toBeNull();
    expect(screen.queryByTestId('board-error')).toBeNull();

    const count = (path: string) => calls.filter((c) => c.url.includes(path)).length;
    const before = [count('/scoreboard/summary'), count('top_firms')];
    await fireEvent.press(screen.getByText('Try again'));
    await waitFor(() => expect(count('/scoreboard/summary')).toBeGreaterThan(before[0]!));
    expect(count('top_firms')).toBeGreaterThan(before[1]!);
  });

  it('hides Leave under a failed list', async () => {
    await open({ sum: { ...summary, leaderboard_joined: true }, board: (url) => (url.includes('leaderboard') ? 'network' : ok({ entries: [], meta: {} })) });
    await waitFor(() => expect(screen.getByTestId('board-empty')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('board-view-farms'));
    await waitFor(() => expect(screen.getByTestId('board-error')).toBeTruthy());
    expect(screen.queryByTestId('board-leave')).toBeNull();
  });

  it('is closed without the permission', async () => {
    const calls = await open({ permissions: ['cattle.read'] });
    expect(calls.some((c) => c.url.includes('/scoreboard'))).toBe(false);
  });
});

describe('AqrSheet', () => {
  const sheet = <AqrSheet animal={{ id: 'c1', name: 'Cow 1' }} onClose={() => {}} />;

  it('shows parts, a dash for a part without records, last month and the rules', async () => {
    await open({ tree: sheet });
    await waitFor(() => expect(screen.getByText('+3 since last month')).toBeTruthy());
    expect(screen.getByText('— of 20')).toBeTruthy();
    expect(screen.getByText('Top milker')).toBeTruthy();
    expect(screen.getByText('How points are counted')).toBeTruthy();
  });

  it.each([
    ['en', 'light', 1, 'Log her milk on 7 days to get a score. 2 done so far.'],
    ['bn', 'dark', 2, /স্কোর পেতে/],
  ] as const)('says what is missing instead of a zero (%s, %s, %s)', async (locale, scheme, fontScale, text) => {
    await open({ tree: sheet, breakdown: ok(noScore), mount: { locale, scheme, fontScale } });
    await waitFor(() => expect(screen.getByText(text)).toBeTruthy());
    expect(screen.queryByText('0')).toBeNull();
  });

  it('offers a retry when it cannot load', async () => {
    await open({ tree: sheet, breakdown: fail(500, 'INTERNAL') });
    await waitFor(() => expect(screen.getByTestId('aqr-error')).toBeTruthy());
  });
});
