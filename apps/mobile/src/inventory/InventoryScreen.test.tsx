/**
 * InventoryScreen component tests (T-20261206-galib-05): mounted over the real auth + sync
 * harnesses with a scripted fetch, in the EventsScreen.test.tsx style — envelope mocks use the
 * REAL shape (flat `data`, sibling `meta`), verified against the live API on 2026-12-06.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { ToastProvider } from '../components/feedback/Toast.tsx';
import { InventoryScreen } from './InventoryScreen.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(restoreMount);

const medicines = [
  {
    id: 'med-1',
    name: 'Oxytetracycline',
    type: 'INJECTABLE',
    category: 'ANTIBIOTIC',
    batchId: 'B-100',
    currentStock: 12,
    costPerUnit: 25,
    purchaseDate: '2026-10-01T00:00:00.000Z',
    expiryDate: '2026-10-15T00:00:00.000Z',
    milkWithdrawalDays: 3,
    meatWithdrawalDays: 30,
    manufacturer: 'Acme Vet',
    notes: 'Store cool',
    unit: { id: 'unit_ml', name: 'Millilitre', symbol: 'mL' },
    stockStatus: 'low',
    expiryStatus: 'expired',
  },
];

const feedItems = [
  {
    id: 'feed-1',
    name: 'Maize Grain',
    feedClass: 'CONCENTRATE',
    feedSubType: 'GRAIN',
    currentStock: 400,
    costPerUnit: 32,
    purchaseDate: '2026-11-20T00:00:00.000Z',
    stockStatus: 'adequate',
    kgEquivalent: 400,
    supplier: 'Local hat',
    unit: { id: 'unit_kg', name: 'Kilogram', symbol: 'kg' },
    batches: [{ id: 'lot-1', batchCode: null, currentStock: 400, costPerUnit: 32, purchaseDate: '2026-11-20T00:00:00.000Z' }],
  },
];

const equipment = [
  {
    id: 'eq-1',
    name: 'Chaff Cutter',
    assetId: 'AST-9',
    type: 'MACHINERY',
    unit: null,
    currentStock: 0,
    costPerUnit: 15000,
    purchaseDate: '2026-01-10T00:00:00.000Z',
    stockStatus: 'out',
  },
];

const semenTanks = [
  { id: 'tank-1', name: 'Dewar A', strawCapacity: 100, strawInStock: 10, availableCapacity: 90, storageLocation: 'Breeding shed', currentTempC: -196 },
];

const semenBatches = [
  { id: 'sb-1', name: 'Red Bull 07', batchCode: 'RB07', breed: 'Sahiwal', strawQuantity: 4, lowStrawThreshold: 5, lowStraw: true, tankId: 'tank-1', canister: 'C2', goblet: 'G5', costPerUnit: 450 },
  { id: 'sb-2', name: 'Free Batch', batchCode: null, breed: null, strawQuantity: 40, lowStrawThreshold: 5, lowStraw: false, tankId: null },
];

const milkTanks = [
  { id: 'mt-1', name: 'Tank A', tankType: 'SELLABLE', totalCapacityL: 5000, currentVolumeL: 1250, fillPct: 25, fatPct: 4.1, proteinPct: 3.4, snfPct: 8.6, isPrimary: true, isActive: true },
  { id: 'mt-2', name: 'Hold Tank', tankType: 'WITHHOLDING', totalCapacityL: 1000, currentVolumeL: 900, fillPct: 90, isPrimary: false, isActive: true },
];

function page(list: unknown[]) {
  return {
    status: 200,
    json: {
      success: true,
      data: list,
      meta: { count: list.length, limit: 50, hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null },
    },
  };
}

function makeHandler(opts: { permissions?: string[]; fail?: RegExp } = {}): { handler: Handler; urls: string[] } {
  const perms = opts.permissions ?? ['*'];
  const urls: string[] = [];
  const handler: Handler = (url, _body, method) => {
    urls.push(url);
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions: perms });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo-farm', role: 'OWNER' }]);
    if (opts.fail && opts.fail.test(url)) return 'network';
    if (method === 'GET' && /\/inventory\/medicines/.test(url)) return page(medicines);
    if (method === 'GET' && /\/inventory\/feed-items/.test(url)) return page(feedItems);
    if (method === 'GET' && /\/inventory\/equipment/.test(url)) return page(equipment);
    if (method === 'GET' && /\/inventory\/semen\/tanks/.test(url)) return ok(semenTanks);
    if (method === 'GET' && /\/inventory\/semen\/batches/.test(url)) return page(semenBatches);
    if (method === 'GET' && /\/inventory\/milk-tanks/.test(url)) return ok(milkTanks);
    if (method === 'GET') return ok([]);
    return ok({ ok: true });
  };
  return { handler, urls };
}

async function open(opts: Parameters<typeof makeHandler>[0] = {}, locale: 'en' | 'bn' = 'en') {
  const { handler, urls } = makeHandler(opts);
  const h = syncHarness({ handler });
  await mount(<h.Tree><ToastProvider><InventoryScreen /></ToastProvider></h.Tree>, { locale });
  await waitFor(() => expect(screen.getByTestId('screen-inventory')).toBeTruthy());
  return { h, urls };
}

describe('InventoryScreen', () => {
  it('shows the five web categories, medicine first, with the verified list', async () => {
    await open();
    for (const key of ['medicine', 'semen', 'milk', 'feed', 'equipment']) {
      expect(screen.getByTestId(`inventory-cat-${key}`)).toBeTruthy();
    }
    expect(screen.getByTestId('inventory-cat-medicine').props.accessibilityState).toMatchObject({ selected: true });
    await waitFor(() => expect(screen.getByTestId('inventory-list-medicine')).toBeTruthy());
    expect(screen.getByTestId('inventory-medicine-med-1')).toBeTruthy();
    expect(screen.getByText('Oxytetracycline')).toBeTruthy();
    // Colour never alone: the stock number AND a badge word are both rendered.
    expect(within(screen.getByTestId('inventory-medicine-med-1')).getAllByText(/stock/i).length).toBeGreaterThan(0);
    // Expiry marker + the bottom stock strip (web nested-"Stock" pill equivalent).
    expect(within(screen.getByTestId('inventory-medicine-med-1')).getByText('Expired')).toBeTruthy();
    expect(screen.getByTestId('inventory-medicine-stock-med-1')).toBeTruthy();
  });

  it('switching category fetches that route and renders cards', async () => {
    const { urls } = await open();
    fireEvent.press(screen.getByTestId('inventory-cat-milk'));
    await waitFor(() => expect(urls.some((u) => /\/inventory\/milk-tanks/.test(u))).toBe(true));
    await waitFor(() => expect(screen.getByTestId('inventory-milk-mt-1')).toBeTruthy());
    // Web parity: statistics container + can-fill hero + primary corner BADGE (T-20261207-galib-01
    // replaced the rotated ribbon; it is a11y-hidden and the card label carries "Primary").
    expect(screen.getByTestId('inventory-milk-stats')).toBeTruthy();
    expect(within(screen.getByTestId('inventory-milk-stat-total')).getByText(/2,150/)).toBeTruthy();
    expect(within(screen.getByTestId('inventory-milk-mt-1')).getByText('Sellable')).toBeTruthy();
    // Decorative visuals (a11y-hidden by design): query with { hidden: true }.
    expect(screen.getByTestId('inventory-milk-can-mt-1', { hidden: true })).toBeTruthy();
    expect(screen.getByTestId('inventory-milk-primary-mt-1', { hidden: true })).toBeTruthy();
    expect(screen.getByTestId('inventory-milk-mt-1').props.accessibilityLabel).toContain('Primary');
    // Theme alignment: the page renders NO inline offline/last-updated text (header pill only).
    expect(screen.queryByTestId('inventory-offline-note')).toBeNull();

    fireEvent.press(screen.getByTestId('inventory-cat-semen'));
    await waitFor(() => expect(screen.getByTestId('inventory-semen-tank-tank-1')).toBeTruthy());
    expect(screen.getByTestId('inventory-semen-heading-tanks')).toBeTruthy();
    expect(within(screen.getByTestId('inventory-semen-status-tank-1')).getByText('Needs refill')).toBeTruthy();
    expect(screen.getByTestId('inventory-semen-batch-sb-1')).toBeTruthy();
    // A batch with no tank renders the "No tank" chip, never a raw id.
    expect(within(screen.getByTestId('inventory-semen-batch-sb-2')).getByText('No tank')).toBeTruthy();
  });

  it('search hits the server search param after the debounce', async () => {
    const { urls } = await open();
    await waitFor(() => expect(screen.getByTestId('inventory-medicine-med-1')).toBeTruthy());
    fireEvent.changeText(screen.getByTestId('inventory-search'), 'oxy');
    await waitFor(() =>
      expect(urls.some((u) => /\/inventory\/medicines\?.*limit=50/.test(u) && /search=oxy/.test(u))).toBe(true),
      { timeout: 3000 },
    );
  });

  it('milk tab requests /inventory/milk-tanks WITHOUT limit/search/cursor (whitelist DTO would 400)', async () => {
    const { urls } = await open();
    fireEvent.press(screen.getByTestId('inventory-cat-milk'));
    await waitFor(() => expect(screen.getByTestId('inventory-milk-mt-1')).toBeTruthy());
    const call = urls.filter((u) => /\/inventory\/milk-tanks/.test(u)).pop();
    expect(call).toBeTruthy();
    expect(call).not.toMatch(/[?&]limit=/);
    expect(call).not.toMatch(/[?&]search=/);
    expect(call).not.toMatch(/[?&]cursor=/);
  });

  it('milk filter sends only the whitelisted tankType param', async () => {
    const { urls } = await open();
    fireEvent.press(screen.getByTestId('inventory-cat-milk'));
    await waitFor(() => expect(screen.getByTestId('inventory-milk-mt-1')).toBeTruthy());
    fireEvent.press(screen.getByTestId('inventory-filters-button'));
    await waitFor(() => expect(screen.getByTestId('inventory-filter-sheet')).toBeTruthy());
    fireEvent.press(within(screen.getByTestId('inventory-filter-sheet')).getByText('Withholding'));
    await waitFor(() =>
      expect(
        urls.some(
          (u) => /\/inventory\/milk-tanks\??.*tankType=WITHHOLDING/.test(u) && !/limit=/.test(u),
        ),
      ).toBe(true),
    );
  });

  it('semen: an empty tanks section never shows a bare header — it shows an inline hint instead', async () => {
    const handler: Handler = (url, _b, method) => {
      if (url.endsWith('/auth/refresh')) return sessionReply(1);
      if (url.endsWith('/auth/me')) return ok({ permissions: ['*'] });
      if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo-farm', role: 'OWNER' }]);
      if (method === 'GET' && /\/inventory\/semen\/tanks/.test(url)) return ok([]);
      if (method === 'GET' && /\/inventory\/semen\/batches/.test(url)) return page([semenBatches[1]]);
      if (method === 'GET') return ok([]);
      return ok({});
    };
    const h = syncHarness({ handler });
    await mount(<h.Tree><ToastProvider><InventoryScreen /></ToastProvider></h.Tree>);
    fireEvent.press(screen.getByTestId('inventory-cat-semen'));
    await waitFor(() => expect(screen.getByTestId('inventory-semen-batch-sb-2')).toBeTruthy());
    expect(screen.queryByTestId('inventory-semen-heading-tanks')).toBeNull();
    expect(screen.getByTestId('inventory-semen-tanks-empty')).toBeTruthy();
  });

  it('switching category clears the search term (no leaked search param in the next list)', async () => {
    const { urls } = await open();
    await waitFor(() => expect(screen.getByTestId('inventory-medicine-med-1')).toBeTruthy());
    fireEvent.changeText(screen.getByTestId('inventory-search'), 'oxy');
    await waitFor(
      () => expect(urls.some((u) => /\/inventory\/medicines\?.*search=oxy/.test(u))).toBe(true),
      { timeout: 3000 },
    );
    fireEvent.press(screen.getByTestId('inventory-cat-feed'));
    await waitFor(() => expect(screen.getByTestId('inventory-feed-feed-1')).toBeTruthy());
    const feedCall = urls.filter((u) => /\/inventory\/feed-items/.test(u)).pop();
    expect(feedCall).toBeTruthy();
    expect(feedCall).not.toMatch(/search=/);
    // And the search input itself is empty on the new category (nothing hidden to clear on Milk).
    expect(screen.getByTestId('inventory-search').props.value ?? '').toBe('');
  });

  it('icon-only filter button opens the sheet; picking a status re-queries with it', async () => {
    const { urls } = await open();
    await waitFor(() => expect(screen.getByTestId('inventory-medicine-med-1')).toBeTruthy());
    const button = screen.getByTestId('inventory-filters-button');
    // Owner rule: icon-only, so the only accessible name is the label, no text child.
    expect(within(button).queryByText(/Filter/i)).toBeNull();
    fireEvent.press(button);
    await waitFor(() => expect(screen.getByTestId('inventory-filter-sheet')).toBeTruthy());
    const sheet = screen.getByTestId('inventory-filter-sheet');
    fireEvent.press(within(sheet).getByText('Expired'));
    await waitFor(() =>
      expect(urls.some((u) => /\/inventory\/medicines\?.*status=expired/.test(u))).toBe(true),
    );
    expect(screen.getByTestId('inventory-filter-count')).toBeTruthy();
  });

  it('feed and equipment render; equipment falls back to "pcs" without a unit', async () => {
    await open();
    fireEvent.press(screen.getByTestId('inventory-cat-feed'));
    await waitFor(() => expect(screen.getByTestId('inventory-feed-feed-1')).toBeTruthy());
    expect(within(screen.getByTestId('inventory-feed-feed-1')).getByText('In stock')).toBeTruthy();
    // Plural reword (owner feedback): no "1 lots" — the chip is "Lots: {n}".
    expect(within(screen.getByTestId('inventory-feed-feed-1')).getByText('Lots: 1')).toBeTruthy();

    fireEvent.press(screen.getByTestId('inventory-cat-equipment'));
    await waitFor(() => expect(screen.getByTestId('inventory-equipment-eq-1')).toBeTruthy());
    expect(within(screen.getByTestId('inventory-equipment-eq-1')).getByText('Out of stock')).toBeTruthy();
    expect(within(screen.getByTestId('inventory-equipment-eq-1')).getByText(/pcs/)).toBeTruthy();
  });

  it('a failed first load is the error state; retry recovers when the route is configured reachable again', async () => {
    let failing = true;
    const perms = ['*'];
    const handler: Handler = (url, _b, method) => {
      if (url.endsWith('/auth/refresh')) return { status: 200, json: { success: true, data: { accessToken: 'a', refreshToken: 'r', sessionId: 's', user: { id: 'u1', email: 'o@f.test', name: 'Owner', isEmailVerified: true }, farmId: 'farm-1' } } };
      if (url.endsWith('/auth/me')) return ok({ permissions: perms });
      if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo-farm', role: 'OWNER' }]);
      if (method === 'GET' && /\/inventory\/medicines/.test(url)) return failing ? 'network' : page(medicines);
      if (method === 'GET') return ok([]);
      return ok({});
    };
    const h = syncHarness({ handler });
    await mount(<h.Tree><ToastProvider><InventoryScreen /></ToastProvider></h.Tree>);
    await waitFor(() => expect(screen.getByTestId('inventory-error')).toBeTruthy());
    failing = false;
    fireEvent.press(screen.getByTestId('state-action'));
    await waitFor(() => expect(screen.getByTestId('inventory-medicine-med-1')).toBeTruthy(), { timeout: 5000 });
  });

  it('empty list renders the empty state for the active category', async () => {
    const handler: Handler = (url) => {
      if (url.endsWith('/auth/refresh')) return { status: 200, json: { success: true, data: { accessToken: 'a', refreshToken: 'r', sessionId: 's', user: { id: 'u1', email: 'o@f.test', name: 'Owner', isEmailVerified: true }, farmId: 'farm-1' } } };
      if (url.endsWith('/auth/me')) return ok({ permissions: ['*'] });
      if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo-farm', role: 'OWNER' }]);
      if (/\/inventory\//.test(url)) return page([]);
      return ok([]);
    };
    const h = syncHarness({ handler });
    await mount(<h.Tree><ToastProvider><InventoryScreen /></ToastProvider></h.Tree>);
    await waitFor(() => expect(screen.getByTestId('inventory-empty')).toBeTruthy());
    expect(screen.getByText('This farm has no Medicine records yet.')).toBeTruthy();
  });

  it('a worker without inventory.read never reaches the screen (deep link gate)', async () => {
    const h = syncHarness({
      handler: (url) => {
        if (url.endsWith('/auth/refresh')) return { status: 200, json: { success: true, data: { accessToken: 'a', refreshToken: 'r', sessionId: 's', user: { id: 'u1', email: 'w@f.test', name: 'Worker', isEmailVerified: true }, farmId: 'farm-1' } } };
        if (url.endsWith('/auth/me')) return ok({ permissions: ['milk.read'] });
        if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo-farm', role: 'WORKER' }]);
        return ok([]);
      },
    });
    await mount(<h.Tree><ToastProvider><InventoryScreen /></ToastProvider></h.Tree>);
    await waitFor(() => expect(screen.getByTestId('permission-denied')).toBeTruthy());
    expect(screen.queryByTestId('inventory-category-switcher')).toBeNull();
  });

  it('Bangla renders the tab labels and the stock badge word', async () => {
    await open({}, 'bn');
    expect(screen.getByTestId('inventory-cat-milk').props.accessibilityLabel).toBe('দুধ');
    await waitFor(() => expect(screen.getByTestId('inventory-list-medicine')).toBeTruthy());
    expect(within(screen.getByTestId('inventory-medicine-med-1')).getByText('স্টক কম')).toBeTruthy();
  });

  it('search/filter render as the STICKY section header with the fog vignette (CattleList parity)', async () => {
    await open();
    await waitFor(() => expect(screen.getByTestId('inventory-medicine-med-1')).toBeTruthy());
    // Sticky block + fog (the ADR-007-safe SVG gradient under the header, CattleList.tsx:644-665).
    // The pin itself is native (RecyclerView sticky header) and not observable in jest; the
    // structural contract is: exactly ONE controls header with fog, in the same rendered list.
    expect(screen.getAllByTestId('inventory-sticky-controls')).toHaveLength(1);
    expect(screen.getByTestId('inventory-sticky-fog', { hidden: true })).toBeTruthy();
    expect(screen.getByTestId('inventory-list-medicine')).toBeTruthy();
  });

  it('pull-to-refresh is wired (RefreshControl present on the list)', async () => {
    await open();
    await waitFor(() => expect(screen.getByTestId('inventory-medicine-med-1')).toBeTruthy());
    const list = screen.getByTestId('inventory-list-medicine');
    const control = (list.props as { refreshControl?: { props?: { onRefresh?: unknown } } }).refreshControl;
    expect(typeof control?.props?.onRefresh).toBe('function');
  });

  it('cursor pagination: "Load more" appends the next page', async () => {
    const page1 = {
      status: 200,
      json: {
        success: true,
        data: [medicines[0]],
        meta: { count: 1, limit: 50, hasNextPage: true, hasPreviousPage: false, startCursor: null, endCursor: 'CUR-1' },
      },
    };
    const page2 = {
      status: 200,
      json: {
        success: true,
        data: [{ ...medicines[0], id: 'med-2', name: 'Ivermectin', stockStatus: 'adequate', expiryStatus: 'ok' }],
        meta: { count: 1, limit: 50, hasNextPage: false, hasPreviousPage: true, startCursor: 'CUR-1', endCursor: null },
      },
    };
    const handler: Handler = (url, _b, method) => {
      if (url.endsWith('/auth/refresh')) return sessionReply(1);
      if (url.endsWith('/auth/me')) return ok({ permissions: ['*'] });
      if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo-farm', role: 'OWNER' }]);
      if (method === 'GET' && /\/inventory\/medicines/.test(url)) return url.includes('cursor=CUR-1') ? page2 : page1;
      if (method === 'GET') return ok([]);
      return ok({});
    };
    const h = syncHarness({ handler });
    await mount(<h.Tree><ToastProvider><InventoryScreen /></ToastProvider></h.Tree>);
    await waitFor(() => expect(screen.getByTestId('inventory-load-more')).toBeTruthy());
    fireEvent.press(screen.getByTestId('inventory-load-more'));
    await waitFor(() => expect(screen.getByTestId('inventory-medicine-med-2')).toBeTruthy());
    expect(screen.getByTestId('inventory-medicine-med-1')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('inventory-load-more')).toBeNull());
  });
});
