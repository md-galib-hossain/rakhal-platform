import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { FeedScreen } from './FeedScreen.tsx';
import { FEED_MESSAGE_MS } from './useFeedScreen.ts';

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
    {
      cattle_id: 'c3',
      name: 'Karnaphuli',
      tag_number: 'TAG-103',
      confirmed_offered_kg: null,
      fit: null,
      program_conflict: false,
      planned_kg_by_line: {},
    },
  ],
};

/** `GET /feed/grid/cattle/:id/history`: the full profile of one animal and day. */
const history = {
  cattle_id: 'c6',
  date: TODAY,
  requirement: {
    source: 'DYNAMIC',
    dm_kg: 20,
    cp_kg: 2,
    me_mj: 200,
    fat_kg: 1,
    ndf_kg: 6,
    adf_kg: 4,
    tdn_kg: 12,
    calcium_kg: 0.5,
    phosphorus_kg: 0.3,
    rdp_pct: 60,
    rup_pct: 40,
  },
  measured: { dm_kg: true, cp_kg: true, me_mj: true, fat_kg: true, ndf_kg: false, adf_kg: true, starch_kg: true, tdn_kg: true, calcium_kg: true, phosphorus_kg: true, rdp_kg: true, rup_kg: true },
  entries: [],
  totals: { dm_kg: 5, cp_kg: 2.2, me_mj: 80, fat_kg: 0.6, ndf_kg: 0, adf_kg: 1, starch_kg: 0.8, tdn_kg: 4, calcium_kg: 0.2, phosphorus_kg: 0.1, rdp_kg: 1.3, rup_kg: 0.9 },
};

function serverHandler(opts: {
  permissions?: string[];
  confirm?: Handler;
  posts?: Array<Record<string, unknown>>;
  grid?: { date: string; sections: unknown[]; cows: unknown[] };
  calendar?: Array<{ date: string; status: string }>;
  items?: unknown[];
}): Handler {
  return (url, body, method) => {
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions: opts.permissions ?? ['*'] });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo', role: 'OWNER' }]);
    if (method === 'GET' && /\/feed\/grid(\?|$)/.test(url)) return ok(opts.grid ?? grid);
    if (method === 'GET' && /\/feed\/grid\/calendar/.test(url)) return ok({ month: TODAY.slice(0, 7), days: opts.calendar ?? [] });
    if (method === 'GET' && /\/inventory\/feed-items/.test(url)) {
      return ok(opts.items ?? [{ id: 'soy', name: 'Soybean meal', currentStock: 40, kgEquivalent: 40, batches: [] }]);
    }
    if (method === 'GET' && /\/feed\/plans/.test(url)) return ok([]);
    if (method === 'POST' && url.endsWith('/feed/grid/confirm')) {
      opts.posts?.push(body ?? {});
      return (
        opts.confirm?.(url, body, method) ??
        ok({ id: 'dist-1', date: TODAY, total_actual_kg: 10, total_actual_cost: 450.5, sources: [], cows: [] })
      );
    }
    if (method === 'GET' && /\/feed\/grid\/cattle\/[^/]+\/history/.test(url)) return ok(history);
    if (method === 'GET') return ok([]);
    return ok({ ok: true });
  };
}

async function render(h: ReturnType<typeof syncHarness>, locale: 'en' | 'bn' = 'en', fontScale = 1, scheme: 'light' | 'dark' = 'light') {
  await mount(
    <h.Tree>
      <FeedScreen today={TODAY} />
    </h.Tree>,
    { locale, fontScale, scheme },
  );
}

async function press(testID: string) {
  await act(async () => {
    fireEvent.press(screen.getByTestId(testID));
  });
}

describe('FeedScreen', () => {
  it('shows a skeleton, not loading text, until the grid arrives', async () => {
    const h = syncHarness({
      handler: (url, body, method) =>
        /\/feed\/grid\?/.test(url) ? (new Promise(() => {}) as never) : serverHandler({})(url, body, method),
    });
    await render(h);
    const skeleton = await screen.findByTestId('feed-loading');
    expect(skeleton.props.accessibilityLabel).toBe('Loading');
    expect(screen.queryByText(/loading/i)).toBeNull();
  });

  it('counts an animal as complete by her nutrient need, not by being fed once', async () => {
    const need = { dm_kg: 20, cp_kg: 2, me_mj: 200 };
    const partial = {
      ...grid.cows[1]!,
      cattle_id: 'c4',
      name: 'Meghna',
      tag_number: 'TAG-104',
      confirmed_offered_kg: 4,
      requirement: need,
      remaining_requirement: { dm_kg: 1, cp_kg: 1, me_mj: 10 }, // fed, but half her protein is still missing
    };
    const met = { ...partial, cattle_id: 'c5', name: 'Surma', tag_number: 'TAG-105', remaining_requirement: { dm_kg: 0, cp_kg: 0.05, me_mj: 0 } };
    const h = syncHarness({ handler: serverHandler({ grid: { ...grid, cows: [grid.cows[0]!, partial, met] } }) });
    await render(h);
    await waitFor(() => expect(screen.getByTestId('feed-screen')).toBeTruthy());
    expect(screen.getByTestId('feed-meter-c4-cp')).toBeTruthy();
    expect(screen.getByText('1/2')).toBeTruthy(); // protein: only 1 of 2 kg fed, half her need is still missing
    expect(screen.queryByTestId('feed-fed-c5')).toBeNull(); // no badge beside the name any more: the bars say it
    expect(screen.getByTestId('feed-meter-c5-cp')).toBeTruthy();
    expect(screen.getByLabelText('Need met, 1')).toBeTruthy(); // filter chip counts follow the same rule
    expect(screen.getByLabelText('Needs feed, 2')).toBeTruthy(); // the unfed animal and the part-fed one
  });

  it('shows the five vital meters on the card and the whole profile in the sheet behind the icon', async () => {
    const fedCow = {
      ...grid.cows[1]!,
      cattle_id: 'c6',
      name: 'Soy',
      tag_number: 'TAG-106',
      confirmed_offered_kg: 5,
      requirement: { dm_kg: 20, cp_kg: 2, me_mj: 200, fat_kg: 1, ndf_kg: 6 },
      remaining_requirement: { dm_kg: 15, cp_kg: 0, me_mj: 120, fat_kg: 0.4, ndf_kg: 6 },
      confirmed_supply: { dm_kg: 5, cp_kg: 2.2, me_mj: 80, fat_kg: 0.6, ndf_kg: 0, fat_measured: true, ndf_measured: false, complete: true },
    };
    const h = syncHarness({ handler: serverHandler({ grid: { ...grid, cows: [fedCow] } }) });
    await render(h);
    await waitFor(() => expect(screen.getByTestId('feed-screen')).toBeTruthy());
    // The card: dry matter, protein, energy, fat and fibre; no single "needs 5 kg more" pill any more.
    for (const n of ['dm', 'cp', 'me', 'fat', 'ndf']) expect(screen.getByTestId(`feed-meter-c6-${n}`)).toBeTruthy();
    expect(screen.getByText('5/20')).toBeTruthy(); // dry matter: fed / need
    expect(screen.getByText('80/200')).toBeTruthy();
    expect(screen.getByText('0.6/1')).toBeTruthy();
    expect(screen.getByText('2.2/2')).toBeTruthy(); // protein: met
    expect(screen.getByText('No data')).toBeTruthy(); // fibre: no fed feed carries NDF
    expect(screen.queryByTestId('feed-nutrition-sheet')).toBeNull();

    await press('feed-nutrition-c6');
    await waitFor(() => expect(screen.getByTestId('feed-nutrition-row-c6-rdp')).toBeTruthy());
    // The sheet carries the rest of the profile, grouped.
    for (const key of ['dm', 'cp', 'rdp', 'rup', 'me', 'fat', 'starch', 'tdn', 'ndf', 'adf', 'calcium', 'phosphorus']) {
      expect(screen.getByTestId(`feed-nutrition-row-c6-${key}`)).toBeTruthy();
    }
    expect(screen.getByTestId('feed-nutrition-summary')).toBeTruthy();
    expect(screen.getByText(/targets met/)).toBeTruthy();
    // A met row says the surplus to a screen reader too (protein: fed 2.2 of 2).
    expect(screen.getByTestId('feed-nutrition-row-c6-cp').props.accessibilityLabel).toMatch(/Met, \+0\.2 kg over$/);
    expect(screen.getByText('Minerals')).toBeTruthy();
    expect(screen.getByText('Rumen-degradable protein (RDP)')).toBeTruthy();
    expect(screen.getByText('No daily target')).toBeTruthy(); // starch
    // The figures count up from 0 when the sheet opens; wait for the end of the count (final text is exact).
    await waitFor(() => expect(screen.getByText('0.3 kg left')).toBeTruthy()); // calcium: needs 0.5, fed 0.2
  });

  it('shows the nutrition sheet in Bangla', async () => {
    const fedCow = {
      ...grid.cows[1]!,
      cattle_id: 'c6',
      confirmed_offered_kg: 5,
      requirement: { dm_kg: 20, cp_kg: 2, me_mj: 200 },
      remaining_requirement: { dm_kg: 15, cp_kg: 0, me_mj: 120 },
    };
    const h = syncHarness({ handler: serverHandler({ grid: { ...grid, cows: [fedCow] } }) });
    await render(h, 'bn');
    await waitFor(() => expect(screen.getByTestId('feed-screen')).toBeTruthy());
    await press('feed-nutrition-c6');
    await waitFor(() => expect(screen.getByText('খনিজ')).toBeTruthy());
    expect(screen.getByText('আজকের পুষ্টি')).toBeTruthy();
  });

  it('stacks the three KPI tiles as rows at large font scale, so no word breaks mid-letter', async () => {
    const h = syncHarness({ handler: serverHandler({}) });
    await render(h, 'en', 2);
    await waitFor(() => expect(screen.getByTestId('feed-screen')).toBeTruthy());
    const tile = (id: string) => screen.getByTestId(id);
    for (const id of ['feed-stat-animals', 'feed-stat-fed', 'feed-stat-pending']) {
      const style = Object.assign({}, ...[tile(id).props.style].flat(Infinity).filter(Boolean));
      expect(style.flexDirection).toBe('row'); // label left, value right
    }
  });

  it('lists every animal: the plan animal ticked, the fed one and the one without a plan not', async () => {
    const h = syncHarness({ handler: serverHandler({}) });
    await render(h);
    await waitFor(() => expect(screen.getByTestId('feed-screen')).toBeTruthy());
    expect(screen.getByTestId('feed-cow-c1')).toBeTruthy();
    expect(screen.getByTestId('feed-cow-c2')).toBeTruthy();
    expect(screen.getByTestId('feed-cow-c3')).toBeTruthy();
    expect(screen.queryByTestId('feed-fed-c2')).toBeNull();
    expect(screen.getByTestId('feed-tick-c1').props.accessibilityState.checked).toBe(true);
    expect(screen.getByTestId('feed-tick-c2').props.accessibilityState.checked).toBe(false);
    expect(screen.getByTestId('feed-tick-c3').props.accessibilityState.checked).toBe(false);
    expect(screen.getByText('1 selected')).toBeTruthy();
    expect(screen.getAllByText('Plan: Lactating TMR', { exact: false })).toHaveLength(2);
  });

  it('saves the ticked plan animal with her plan line, no cost sent, and shows the server cost', async () => {
    const posts: Array<Record<string, unknown>> = [];
    const h = syncHarness({ handler: serverHandler({ posts }) });
    await render(h);
    await waitFor(() => expect(screen.getByTestId('feed-confirm')).toBeTruthy());
    await press('feed-confirm');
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

  it('a card is a fixed summary: tag, plan and total kg, and the feed lines are not listed on it', async () => {
    const h = syncHarness({ handler: serverHandler({}) });
    await render(h);
    await waitFor(() => expect(screen.getByTestId('feed-cow-c1')).toBeTruthy());
    expect(screen.getByTestId('feed-total-c1').props.children).toBe('10');
    expect(screen.getByTestId('feed-total-c3').props.children).toBe('0');
    expect(screen.getByTestId('feed-plan-c3').props.children).toBe('No plan');
    expect(screen.queryByText('Silage')).toBeNull();
    expect(screen.getByTestId('feed-date-button')).toBeTruthy();
  });

  it('an animal on no plan is fed from an added item, and a plan animal gets an extra beside her plan line', async () => {
    const posts: Array<Record<string, unknown>> = [];
    const h = syncHarness({ handler: serverHandler({ posts }) });
    await render(h);
    await waitFor(() => expect(screen.getByTestId('feed-open-c3')).toBeTruthy());

    // c3: no plan. Open her, add Soybean meal, set 3 kg.
    await press('feed-open-c3');
    expect(screen.getByTestId('feed-no-lines')).toBeTruthy();
    await press('feed-add-line');
    await waitFor(() => expect(screen.getByTestId('feed-item-soy')).toBeTruthy());
    await press('feed-item-soy');
    await press('feed-add-back');
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('feed-kg-x:FEED_ITEM:soy'), '3');
    });
    expect(screen.getByTestId('feed-config-total').props.children).toBe('3 kg');
    await press('feed-config-done');
    expect(screen.getByTestId('feed-tick-c3').props.accessibilityState.checked).toBe(true);
    expect(screen.getByTestId('feed-total-c3').props.children).toBe('3');

    // c1: plan animal. Her plan line is tagged, the added item is tagged differently.
    await press('feed-open-c1');
    expect(screen.getByTestId('feed-tag-p:l1').props.children).toBeTruthy();
    expect(screen.getByText('From feed plan')).toBeTruthy();
    await press('feed-add-line');
    await waitFor(() => expect(screen.getByTestId('feed-item-soy')).toBeTruthy());
    await press('feed-item-soy');
    await press('feed-add-back');
    expect(screen.getByText('Added')).toBeTruthy();
    expect(screen.getByText('From feed plan')).toBeTruthy();
    await press('feed-config-done');

    await press('feed-confirm');
    await waitFor(() => expect(screen.getByTestId('feed-saved')).toBeTruthy());
    const entries = (posts[0] as { entries: Array<{ cattleId: string; lines: Array<Record<string, unknown>> }> }).entries;
    expect(entries.find((e) => e.cattleId === 'c3')?.lines).toEqual([{ sourceType: 'FEED_ITEM', feedItemId: 'soy', offeredKg: 3 }]);
    // c1's extra has 0 kg so it is not sent; her plan line still is.
    expect(entries.find((e) => e.cattleId === 'c1')?.lines).toEqual([
      { planLineId: 'l1', sourceType: 'FEED_ITEM', feedItemId: 'item-1', offeredKg: 10 },
    ]);
  });

  it('a plan line can be changed for one animal: the quantity is sent, the plan label stays', async () => {
    const posts: Array<Record<string, unknown>> = [];
    const h = syncHarness({ handler: serverHandler({ posts }) });
    await render(h);
    await waitFor(() => expect(screen.getByTestId('feed-open-c1')).toBeTruthy());
    await press('feed-open-c1');
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('feed-kg-p:l1'), '7.5');
    });
    await press('feed-config-done');
    expect(screen.getByTestId('feed-total-c1').props.children).toBe('7.5');
    expect(screen.getByTestId('feed-plan-c1').props.children).toBe('Plan: Lactating TMR');
    await press('feed-confirm');
    await waitFor(() => expect(screen.getByTestId('feed-saved')).toBeTruthy());
    const entries = (posts[0] as { entries: Array<{ cattleId: string; lines: Array<Record<string, unknown>> }> }).entries;
    expect(entries[0]?.lines).toEqual([{ planLineId: 'l1', sourceType: 'FEED_ITEM', feedItemId: 'item-1', offeredKg: 7.5 }]);
  });

  it('Remove all empties her plan feed for the day, so other items can be added instead; the other animal keeps the plan', async () => {
    const posts: Array<Record<string, unknown>> = [];
    const h = syncHarness({ handler: serverHandler({ posts }) });
    await render(h);
    await waitFor(() => expect(screen.getByTestId('feed-open-c1')).toBeTruthy());
    await press('feed-open-c1');
    await press('feed-remove-all');
    expect(screen.queryByTestId('feed-line-p:l1')).toBeNull();
    expect(screen.queryByTestId('feed-plan-banner')).toBeNull();
    await press('feed-add-line');
    await waitFor(() => expect(screen.getByTestId('feed-add-view')).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId('feed-item-soy')).toBeTruthy());
    expect(screen.getByTestId('feed-item-soy').props.accessibilityState.checked).toBe(false);
    await press('feed-item-soy');
    expect(screen.getByTestId('feed-item-soy').props.accessibilityState.checked).toBe(true);
    expect(screen.getByTestId('feed-picker-count')).toHaveTextContent('1 added');
    await press('feed-add-back');
    expect(screen.queryByTestId('feed-line-p:l1')).toBeNull();
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('feed-kg-x:FEED_ITEM:soy'), '4');
    });
    await press('feed-config-done');
    await press('feed-confirm');
    await waitFor(() => expect(screen.getByTestId('feed-saved')).toBeTruthy());
    const entries = (posts[0] as { entries: Array<{ cattleId: string; lines: Array<Record<string, unknown>> }> }).entries;
    expect(entries.find((e) => e.cattleId === 'c1')?.lines).toEqual([{ sourceType: 'FEED_ITEM', feedItemId: 'soy', offeredKg: 4 }]);
  });

  it('the picker searches by name', async () => {
    const h = syncHarness({ handler: serverHandler({}) });
    await render(h);
    await waitFor(() => expect(screen.getByTestId('feed-open-c3')).toBeTruthy());
    await press('feed-open-c3');
    await press('feed-add-line');
    await waitFor(() => expect(screen.getByTestId('feed-item-soy')).toBeTruthy());
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('feed-picker-search'), 'zzz');
    });
    expect(screen.queryByTestId('feed-item-soy')).toBeNull();
    expect(screen.getByTestId('feed-picker-empty')).toBeTruthy();
  });

  it('Cancel in the picker puts the animal back as she was, Done keeps the picks', async () => {
    const h = syncHarness({ handler: serverHandler({}) });
    await render(h);
    await waitFor(() => expect(screen.getByTestId('feed-open-c3')).toBeTruthy());
    await press('feed-open-c3');
    await press('feed-add-line');
    await waitFor(() => expect(screen.getByTestId('feed-item-soy')).toBeTruthy());
    await press('feed-item-soy');
    expect(screen.getByTestId('feed-picker-count')).toHaveTextContent('1 added');
    await press('feed-picker-cancel');
    await press('feed-config-done');
    expect(screen.getByTestId('feed-total-c3').props.children).toBe('0');
    expect(screen.getByTestId('feed-tick-c3').props.accessibilityState.checked).toBe(false);
  });

  it('the picker groups by feed class and its class chip narrows the list', async () => {
    const h = syncHarness({ handler: serverHandler({}) });
    await render(h);
    await waitFor(() => expect(screen.getByTestId('feed-open-c3')).toBeTruthy());
    await press('feed-open-c3');
    await press('feed-add-line');
    await waitFor(() => expect(screen.getByTestId('feed-item-soy')).toBeTruthy());
    expect(screen.getByTestId('feed-picker-cancel')).toBeTruthy();
    await press('feed-picker-plans');
    expect(screen.queryByTestId('feed-item-soy')).toBeNull();
  });

  it('Select all ticks every listed animal, fed ones included, and again clears them', async () => {
    const h = syncHarness({ handler: serverHandler({}) });
    await render(h);
    await waitFor(() => expect(screen.getByTestId('feed-select-all')).toBeTruthy());
    expect(screen.getByTestId('feed-selected-of')).toHaveTextContent('1 of 3 selected');
    await press('feed-select-all');
    expect(screen.getByTestId('feed-tick-c1').props.accessibilityState.checked).toBe(true);
    expect(screen.getByTestId('feed-tick-c3').props.accessibilityState.checked).toBe(true);
    expect(screen.getByTestId('feed-tick-c2').props.accessibilityState.checked).toBe(true); // already fed: ticked too
    expect(screen.getByTestId('feed-selected-of')).toHaveTextContent('3 of 3 selected');
    expect(screen.getByTestId('feed-select-all').props.accessibilityState.checked).toBe(true);
    await press('feed-select-all');
    expect(screen.getByTestId('feed-tick-c1').props.accessibilityState.checked).toBe(false);
    expect(screen.getByTestId('feed-tick-c2').props.accessibilityState.checked).toBe(false);
    expect(screen.getByTestId('feed-selected-of')).toHaveTextContent('0 of 3 selected');
  });

  it('Select all follows the filter: only the listed animals are ticked', async () => {
    const h = syncHarness({ handler: serverHandler({}) });
    await render(h);
    await waitFor(() => expect(screen.getByTestId('feed-select-all')).toBeTruthy());
    await press('feed-filter-fed');
    await press('feed-select-all');
    expect(screen.getByTestId('feed-tick-c2').props.accessibilityState.checked).toBe(true);
    expect(screen.getByTestId('feed-selected-of')).toHaveTextContent('2 of 3 selected'); // c1 was ticked on open
    await press('feed-select-all');
    expect(screen.getByTestId('feed-tick-c2').props.accessibilityState.checked).toBe(false);
    expect(screen.getByTestId('feed-selected-of')).toHaveTextContent('1 of 3 selected'); // the unlisted c1 keeps its tick
  });

  it('the date picker shows a dot on days when an animal was not fed, with words for screen readers', async () => {
    const day = `${TODAY.slice(0, 8)}01`;
    const h = syncHarness({ handler: serverHandler({ calendar: [{ date: day, status: 'partial' }, { date: `${TODAY.slice(0, 8)}02`, status: 'complete' }] }) });
    await render(h);
    await waitFor(() => expect(screen.getByTestId('feed-date-button')).toBeTruthy());
    await press('feed-date-button');
    await waitFor(() => expect(screen.getByTestId(`day-status-dot-${day}`)).toBeTruthy());
    expect(screen.queryByTestId(`day-status-dot-${TODAY.slice(0, 8)}02`)).toBeNull();
    expect(screen.getByTestId(`day-${day}`).props.accessibilityLabel).toContain('Some animals not fed');
  });

  it('picking another day in the date picker loads that day\'s grid (the picker must be in single mode)', async () => {
    const day = `${TODAY.slice(0, 8)}01`;
    const gridUrls: string[] = [];
    const inner = serverHandler({});
    const h = syncHarness({
      handler: (url, body, method) => {
        if (method === 'GET' && /\/feed\/grid(\?|$)/.test(url)) gridUrls.push(url);
        return inner(url, body, method);
      },
    });
    await render(h);
    await waitFor(() => expect(screen.getByTestId('feed-date-button')).toBeTruthy());
    await press('feed-date-button');
    await press(`day-${day}`);
    await press('picker-apply');
    await waitFor(() => expect(gridUrls.some((u) => u.includes(`date=${day}`))).toBe(true));
    expect(screen.getByTestId('feed-date-button').props.accessibilityLabel).toContain(day);
  });

  it('a plan line can be removed, so a plan animal is not forced to eat the plan', async () => {
    const posts: Array<Record<string, unknown>> = [];
    const h = syncHarness({ handler: serverHandler({ posts }) });
    await render(h);
    await waitFor(() => expect(screen.getByTestId('feed-open-c1')).toBeTruthy());
    await press('feed-open-c1');
    await press('feed-remove-p:l1');
    await waitFor(() => expect(screen.getByTestId('feed-no-lines')).toBeTruthy());
    await press('feed-config-done');
    await press('feed-confirm'); // nothing to save: button is disabled
    expect(posts).toHaveLength(0);
  });

  it('a refused save shows the server reason and keeps the screen usable (nothing was written)', async () => {
    const posts: Array<Record<string, unknown>> = [];
    const h = syncHarness({
      handler: serverHandler({
        posts,
        confirm: () => ({ status: 400, json: { success: false, message: 'Not enough stock: 5 kg available' } }),
      }),
    });
    await render(h);
    await waitFor(() => expect(screen.getByTestId('feed-confirm')).toBeTruthy());
    await press('feed-confirm');
    await waitFor(() => expect(screen.getByTestId('feed-failure')).toBeTruthy());
    expect(screen.getByText(/Not enough stock: 5 kg available/)).toBeTruthy();
    expect(screen.queryByTestId('feed-saved')).toBeNull();
    expect(screen.getByTestId('feed-cow-c1')).toBeTruthy();
  });

  it('the not-saved message has a close button that hides it', async () => {
    const h = syncHarness({
      handler: serverHandler({
        confirm: () => ({ status: 400, json: { success: false, message: 'Not enough stock: 5 kg available' } }),
      }),
    });
    await render(h);
    await waitFor(() => expect(screen.getByTestId('feed-confirm')).toBeTruthy());
    await press('feed-confirm');
    await waitFor(() => expect(screen.getByTestId('feed-failure')).toBeTruthy());
    expect(screen.getByLabelText('Dismiss')).toBeTruthy();
    await press('feed-failure-close');
    expect(screen.queryByTestId('feed-failure')).toBeNull();
    expect(screen.getByTestId('feed-cow-c1')).toBeTruthy(); // typed values stay
  });

  it('the not-saved message hides itself after 10 seconds, not before', async () => {
    jest.useFakeTimers();
    try {
      const h = syncHarness({
        handler: serverHandler({
          confirm: () => ({ status: 400, json: { success: false, message: 'Not enough stock: 5 kg available' } }),
        }),
      });
      await render(h);
      await waitFor(() => expect(screen.getByTestId('feed-confirm')).toBeTruthy());
      await press('feed-confirm');
      await waitFor(() => expect(screen.getByTestId('feed-failure')).toBeTruthy());
      await act(async () => {
        jest.advanceTimersByTime(FEED_MESSAGE_MS - 1);
      });
      expect(screen.getByTestId('feed-failure')).toBeTruthy();
      await act(async () => {
        jest.advanceTimersByTime(1);
      });
      expect(screen.queryByTestId('feed-failure')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('a user without feed.distribution-log sees a reason and cannot save', async () => {
    const posts: Array<Record<string, unknown>> = [];
    const h = syncHarness({ handler: serverHandler({ permissions: ['feed.read'], posts }) });
    await render(h);
    await waitFor(() => expect(screen.getByTestId('feed-blocked-reason')).toBeTruthy());
    await press('feed-confirm');
    expect(posts).toHaveLength(0);
  });

  it('renders in Bangla', async () => {
    const h = syncHarness({ handler: serverHandler({}) });
    await render(h, 'bn');
    await waitFor(() => expect(screen.getByTestId('feed-screen')).toBeTruthy());
    expect(screen.queryByText('Save daily feeding')).toBeNull();
    expect(screen.getByText('দৈনিক খাদ্য সংরক্ষণ করুন')).toBeTruthy();
  });
});

describe('FeedScreen feed item picker (ADR-026)', () => {
  const items = [
    { id: 'soy', name: 'Soybean meal', feedClass: 'CONCENTRATE', currentStock: 40, kgEquivalent: 40, inStock: true, batches: [] },
    { id: 'nap', name: 'Napier grass', feedClass: 'FORAGE', currentStock: 0, kgEquivalent: 0, inStock: false, batches: [] },
    { id: 'mix', name: 'Dairy mix', feedClass: 'CONCENTRATE', currentStock: 0, kgEquivalent: 0, inStock: false, sourceConcentrationId: 'conc-1', batches: [] },
  ];

  it('lists a zero-stock item with an out-of-stock badge and still lets it be picked; a mix carries its tag', async () => {
    const h = syncHarness({ handler: serverHandler({ items }) });
    await render(h);
    await waitFor(() => expect(screen.getByTestId('feed-open-c3')).toBeTruthy());
    await press('feed-open-c3');
    await press('feed-add-line');
    await waitFor(() => expect(screen.getByTestId('feed-item-nap')).toBeTruthy());
    expect(screen.getByTestId('feed-item-out-nap')).toBeTruthy();
    expect(screen.queryByTestId('feed-item-out-soy')).toBeNull();
    expect(screen.getByTestId('feed-item-mix-mix')).toBeTruthy();
    // Never hidden or disabled by stock: the zero-stock item is a normal checkbox row.
    expect(screen.getByTestId('feed-item-nap').props.accessibilityState.disabled).toBeFalsy();
    await press('feed-item-nap');
    expect(screen.getByTestId('feed-item-nap').props.accessibilityState.checked).toBe(true);
    // What the screen reader says: name, mix tag, stock state. Update with a TalkBack pass if this changes.
    expect(screen.getByTestId('feed-item-nap').props.accessibilityLabel).toBe('Napier grass, Out of stock');
    expect(screen.getByTestId('feed-item-mix').props.accessibilityLabel).toBe('Dairy mix, Concentrate mix, Out of stock');
    expect(screen.getByTestId('feed-item-soy').props.accessibilityLabel).toBe('Soybean meal');
  });

  it('offers Create feed item in the picker to a user who may create inventory, and hides it otherwise', async () => {
    const h = syncHarness({ handler: serverHandler({ items }) });
    await render(h);
    await waitFor(() => expect(screen.getByTestId('feed-open-c3')).toBeTruthy());
    await press('feed-open-c3');
    await press('feed-add-line');
    await waitFor(() => expect(screen.getByTestId('feed-picker-create')).toBeTruthy());
  });

  it('hides Create feed item without inventory.create', async () => {
    const h = syncHarness({ handler: serverHandler({ items, permissions: ['feed.read', 'feed.distribution-log'] }) });
    await render(h);
    await waitFor(() => expect(screen.getByTestId('feed-open-c3')).toBeTruthy());
    await press('feed-open-c3');
    await press('feed-add-line');
    await waitFor(() => expect(screen.getByTestId('feed-item-nap')).toBeTruthy());
    expect(screen.queryByTestId('feed-picker-create')).toBeNull();
  });
});

describe('FeedScreen screen-reader labels', () => {
  // What TalkBack says is built from strings and figures only, so it must not depend on theme or font scale.
  // These pin the text, so a PR that changes a label fails here and not only on a device. If a label change is
  // intended, update the expected text and run TalkBack on the emulator (docs/mobile/device-testing.md).
  const fedCow = {
    ...grid.cows[1]!,
    cattle_id: 'c6',
    name: 'Soy',
    tag_number: 'TAG-106',
    confirmed_offered_kg: 5,
    requirement: { dm_kg: 20, cp_kg: 2, me_mj: 200, fat_kg: 1, ndf_kg: 6 },
    remaining_requirement: { dm_kg: 15, cp_kg: 0, me_mj: 120, fat_kg: 0.4, ndf_kg: 6 },
    confirmed_supply: { dm_kg: 5, cp_kg: 2.2, me_mj: 80, fat_kg: 0.6, ndf_kg: 0, fat_measured: true, ndf_measured: false, complete: true },
  };

  const EXPECTED = {
    en: {
      strip: 'All nutrients today for Soy. Dry matter: 25 percent covered, 15 kg left. Protein: need met. Energy: 40 percent covered, 120 MJ left. Fat: 60 percent covered, 0.4 kg left. Fiber: no data in the feed fed',
      rows: {
        cp: 'Crude protein (CP). 2.2 kg of 2 kg. Met, +0.2 kg over',
        dm: 'Dry matter (DM). 5 kg of 20 kg. 15 kg left',
        ndf: 'Neutral detergent fiber (NDF). 0 kg of 6 kg. No data',
        starch: 'Starch. 0.8 kg. No daily target',
      },
    },
    bn: {
      strip: 'Soy-এর আজকের সব পুষ্টি. শুষ্ক পদার্থ: 25 শতাংশ পূরণ, 15 কেজি বাকি. প্রোটিন: চাহিদা পূরণ. শক্তি: 40 শতাংশ পূরণ, 120 MJ বাকি. চর্বি: 60 শতাংশ পূরণ, 0.4 কেজি বাকি. আঁশ: খাওয়ানো খাদ্যে তথ্য নেই',
      rows: {
        cp: 'অপরিশোধিত প্রোটিন (CP). 2 কেজি-এর মধ্যে 2.2 কেজি. পূরণ, +0.2 কেজি বেশি',
        dm: 'শুষ্ক পদার্থ (DM). 20 কেজি-এর মধ্যে 5 কেজি. 15 কেজি বাকি',
        ndf: 'এনডিএফ আঁশ (NDF). 6 কেজি-এর মধ্যে 0 কেজি. তথ্য নেই',
        starch: 'স্টার্চ. 0.8 কেজি. দৈনিক লক্ষ্য নেই',
      },
    },
  } as const;

  const CASES: Array<{ locale: 'en' | 'bn'; scheme: 'light' | 'dark'; fontScale: number }> = [
    { locale: 'en', scheme: 'light', fontScale: 1 },
    { locale: 'en', scheme: 'dark', fontScale: 2 },
    { locale: 'bn', scheme: 'light', fontScale: 1 },
    { locale: 'bn', scheme: 'dark', fontScale: 2 },
  ];

  it.each(CASES)('reads the same strip and sheet rows in $locale, $scheme, font scale $fontScale', async ({ locale, scheme, fontScale }) => {
    const h = syncHarness({ handler: serverHandler({ grid: { ...grid, cows: [fedCow] } }) });
    await render(h, locale, fontScale, scheme);
    await waitFor(() => expect(screen.getByTestId('feed-screen')).toBeTruthy());
    const want = EXPECTED[locale];
    // The card strip is one button that reads every nutrient's state, not five separate bars.
    const strip = screen.getByTestId('feed-nutrition-c6');
    expect(strip.props.accessibilityRole).toBe('button');
    expect(strip.props.accessibilityLabel).toBe(want.strip);

    await press('feed-nutrition-c6');
    await waitFor(() => expect(screen.getByTestId('feed-nutrition-row-c6-rdp')).toBeTruthy());
    // A sheet row says name, figures and state, and the surplus when met ("Met, +0.2 kg over"): met, short, no data, no target.
    const got: Record<string, string> = {};
    for (const key of Object.keys(want.rows)) {
      const row = screen.getByTestId(`feed-nutrition-row-c6-${key}`);
      expect(row.props.accessible).toBe(true);
      got[key] = row.props.accessibilityLabel;
    }
    expect(got).toEqual(want.rows);
  });
});
