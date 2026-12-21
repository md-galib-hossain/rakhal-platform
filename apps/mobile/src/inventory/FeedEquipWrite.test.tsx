/**
 * Feed + Equipment write-flow tests (T-20261207-galib-05), mirroring MedicineWrite.test.tsx:
 * sheets mounted directly over the fake client; payload assertions pin the EXACT whitelisted
 * DTO bodies (the service rejects undeclared fields AND nutrition-less feed creates); plus
 * permission gating and offline-disabled submits. Retry-tap helpers for the same harness reason
 * documented there (modal attach timing).
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { ToastProvider } from '../components/feedback/Toast.tsx';
import { InventoryScreen } from './InventoryScreen.tsx';
import { AdjustStockSheet } from './AdjustStockSheet.tsx';
import { FeedNutritionSheet } from './FeedNutritionSheet.tsx';
import { EquipmentFormSheet, FeedFormSheet } from './FeedEquipFormSheets.tsx';
import { EMPTY_NUTRITION, type AdjustStockTarget } from './feed-equip-write-model.ts';
import type { EquipmentRow, FeedRow } from './inventory-model.ts';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(restoreMount);

const feedRow: FeedRow = {
  id: 'f1',
  name: 'Maize Grain',
  feedClass: 'CONCENTRATE',
  feedSubType: 'GRAIN',
  nutritionProfileId: 'np1',
  nutrition: { ...EMPTY_NUTRITION, dmPct: 88, cpPct: 9, meMjPerKgDm: 12.5 },
  defaultCostPerUnit: 30,
  effectiveCostPerUnit: 32,
  effectivePricePerKg: 0.64,
  sourceConcentrationId: null,
  inStock: true,
  unitId: 'unit_kg',
  unitSymbol: 'kg',
  kgPerUnit: 50,
  currentStock: 400,
  costPerUnit: 32,
  lowStockThreshold: 20,
  moisturePct: 12,
  purchaseDate: '2026-12-01T00:00:00.000Z',
  stockStatus: 'adequate',
  kgEquivalent: 20000,
  supplier: 'Local hat',
  notes: 'dry store',
  batches: [],
};

const equipRow: EquipmentRow = {
  id: 'e1',
  name: 'Chaff Cutter',
  assetId: 'A-9',
  type: 'MACHINERY',
  unitId: 'unit_kg',
  unitSymbol: 'kg',
  currentStock: 2,
  costPerUnit: 15000,
  lowStockThreshold: 1,
  purchaseDate: '2026-01-10T00:00:00.000Z',
  stockStatus: 'adequate',
  notes: 'shed',
};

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

function makeHandler(permissions: string[] = ['*']): Handler {
  return (url, _body, method) => {
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo-farm', role: 'OWNER' }]);
    if (method === 'GET' && /\/inventory\/feed-items/.test(url)) return page([feedRow]);
    if (method === 'GET' && /\/inventory\/equipment/.test(url)) return page([equipRow]);
    if (method === 'GET') return ok([]);
    return ok({});
  };
}

async function tapUntil(tap: () => void, check: () => void, tries = 4): Promise<void> {
  let lastError: unknown = null;
  for (let i = 0; i < tries; i += 1) {
    tap();
    try {
      await waitFor(check, { timeout: 1200 });
      return;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

describe('FeedFormSheet', () => {
  it('create mode: missing nutrition blocks submit with its own copy, no POST; opening stock is off by default', async () => {
    const h = syncHarness({ handler: makeHandler() });
    await mount(
      <h.Tree>
        <ToastProvider>
          <FeedFormSheet visible mode="create" initial={null} onClose={() => {}} onSuccess={() => {}} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-feed-form')).toBeTruthy());
    // Zero-stock default: the opening stock fields are not on screen until the switch is turned on.
    expect(screen.queryByTestId('inventory-feed-field-stock')).toBeNull();
    // The required basics sit right under the name, ahead of the nutrition group.
    expect(screen.getByTestId('inventory-feed-field-class')).toBeTruthy();
    expect(screen.getByTestId('inventory-feed-field-unit')).toBeTruthy();
    expect(screen.getByTestId('inventory-feed-field-opening-toggle').props.accessibilityState.checked).toBe(false);
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-feed-form-save')).getByText('Create')),
      () => expect(screen.getAllByText('Required').length).toBeGreaterThan(0),
    );
    // Regression (device report: "Save ignores touches"): a failed validation MUST produce
    // feedback in the PINNED header zone, not only on fields that may sit below the scroll fold.
    await waitFor(() => expect(screen.getByText('Check the highlighted fields')).toBeTruthy());
    expect(h.api.requests.some((r) => r.method === 'POST' && r.url.includes('/inventory/feed-items'))).toBe(false);
    // The ONE nutrition group: three required fields; the other ten sit behind "More nutrients".
    expect(screen.getByTestId('inventory-feed-field-dmPct')).toBeTruthy();
    expect(screen.queryByTestId('inventory-feed-field-fatPct')).toBeNull();
    await fireEvent.press(within(screen.getByTestId('inventory-feed-field-more')).getByText('More nutrients'));
    await waitFor(() => expect(screen.getByTestId('inventory-feed-field-fatPct')).toBeTruthy());
  }, 20000);

  it('create mode: turning opening stock on reveals quantity, cost, date and batch code', async () => {
    const h = syncHarness({ handler: makeHandler() });
    await mount(
      <h.Tree>
        <ToastProvider>
          <FeedFormSheet visible mode="create" initial={null} onClose={() => {}} onSuccess={() => {}} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-feed-form')).toBeTruthy());
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-feed-field-opening-toggle')),
      () => expect(screen.getByTestId('inventory-feed-field-stock')).toBeTruthy(),
    );
    expect(screen.getByTestId('inventory-feed-field-cost')).toBeTruthy();
    expect(screen.getByTestId('inventory-feed-field-date')).toBeTruthy();
    expect(screen.getByTestId('inventory-feed-field-batch')).toBeTruthy();
  }, 20000);

  it('edit mode prefills and PATCHes the details body (no nutrition, no stock, no lot)', async () => {
    const h = syncHarness({ handler: makeHandler() });
    const onSuccess = jest.fn();
    await mount(
      <h.Tree>
        <ToastProvider>
          <FeedFormSheet visible mode="edit" initial={feedRow} onClose={() => {}} onSuccess={onSuccess} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-feed-form')).toBeTruthy());
    await waitFor(() => expect(String(screen.getByTestId('inventory-feed-field-name').props.value ?? '')).toBe('Maize Grain'));
    fireEvent.changeText(screen.getByTestId('inventory-feed-field-name'), 'Maize Fine');
    await waitFor(() => expect(String(screen.getByTestId('inventory-feed-field-name').props.value ?? '')).toBe('Maize Fine'));
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-feed-form-save')).getByText('Save')),
      () => expect(h.api.requests.some((r) => r.method === 'PATCH' && r.url.endsWith('/inventory/feed-items/f1'))).toBe(true),
      6,
    );
    const patch = h.api.requests.find((r) => r.method === 'PATCH' && r.url.endsWith('/inventory/feed-items/f1'))!;
    expect(Object.keys(patch.body ?? {}).sort()).toEqual([
      'defaultCostPerUnit',
      'feedClass',
      'feedSubType',
      'kgPerUnit',
      'lowStockThreshold',
      'moisturePct',
      'name',
      'notes',
      'supplier',
      'unitId',
    ]);
    expect(patch.body).toMatchObject({ name: 'Maize Fine', defaultCostPerUnit: 30 });
    expect('farmId' in (patch.body ?? {})).toBe(false);
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith('Feed item saved'));
  }, 20000);
});

describe('FeedNutritionSheet', () => {
  it('prefills the profile and PATCHes the complete nutrition body (optional nulls are not sent)', async () => {
    const h = syncHarness({ handler: makeHandler() });
    const onSuccess = jest.fn();
    await mount(
      <h.Tree>
        <ToastProvider>
          <FeedNutritionSheet visible row={feedRow} onClose={() => {}} onSuccess={onSuccess} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(String(screen.getByTestId('inventory-nutrition-dmPct').props.value ?? '')).toBe('88'));
    await fireEvent.changeText(screen.getByTestId('inventory-nutrition-cpPct'), '10.5');
    await waitFor(() => expect(String(screen.getByTestId('inventory-nutrition-cpPct').props.value ?? '')).toBe('10.5'));
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-nutrition-form-save')).getByText('Save')),
      () => expect(h.api.requests.some((r) => r.method === 'PATCH' && r.url.endsWith('/inventory/feed-items/f1'))).toBe(true),
      6,
    );
    const patch = h.api.requests.find((r) => r.method === 'PATCH' && r.url.endsWith('/inventory/feed-items/f1'))!;
    expect(patch.body).toEqual({ nutrition: { dmPct: 88, cpPct: 10.5, meMjPerKgDm: 12.5 } });
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith('Nutrition updated'));
  }, 20000);
});

describe('EquipmentFormSheet', () => {
  it('edit mode prefills and PATCHes the exact equipment body', async () => {
    const h = syncHarness({ handler: makeHandler() });
    const onSuccess = jest.fn();
    await mount(
      <h.Tree>
        <ToastProvider>
          <EquipmentFormSheet visible mode="edit" initial={equipRow} onClose={() => {}} onSuccess={onSuccess} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-equipment-form')).toBeTruthy());
    await waitFor(() => expect(String(screen.getByTestId('inventory-equipment-field-name').props.value ?? '')).toBe('Chaff Cutter'));
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-equipment-form-save')).getByText('Save')),
      () => expect(h.api.requests.some((r) => r.method === 'PATCH' && r.url.endsWith('/inventory/equipment/e1'))).toBe(true),
      6,
    );
    const patch = h.api.requests.find((r) => r.method === 'PATCH' && r.url.endsWith('/inventory/equipment/e1'))!;
    expect(Object.keys(patch.body ?? {}).sort()).toEqual([
      'assetId',
      'costPerUnit',
      'currentStock',
      'lowStockThreshold',
      'name',
      'notes',
      'purchaseDate',
      'type',
      'unitId',
    ]);
    expect(patch.body).toMatchObject({ purchaseDate: '2026-01-10', type: 'MACHINERY' });
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith('Equipment saved'));
  }, 20000);
});

describe('AdjustStockSheet (feed + equipment categories, T-20261208-galib-02)', () => {
  const feedTarget: AdjustStockTarget = { id: 'f1', currentStock: 400, unitSymbol: 'kg' };
  const equipTarget: AdjustStockTarget = { id: 'e1', currentStock: 2, unitSymbol: 'kg' };

  it('feed: decrease 50 DISTRIBUTION POSTs the signed body to the feed-item endpoint', async () => {
    const h = syncHarness({ handler: makeHandler() });
    const onSuccess = jest.fn();
    await mount(
      <h.Tree>
        <ToastProvider>
          <AdjustStockSheet visible category="feed" row={feedTarget} onClose={() => {}} onSuccess={onSuccess} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-adjust-sheet')).toBeTruthy());
    expect(JSON.stringify(screen.getByTestId('inventory-adjust-current').props.children ?? '')).toContain('400');
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-adjust-sheet')).getByText('Decrease')),
      () => expect(screen.getByTestId('inventory-adjust-decrease').props.accessibilityState).toMatchObject({ checked: true }),
    );
    await tapUntil(
      () => fireEvent.changeText(screen.getByTestId('inventory-adjust-amount'), '50'),
      () => expect(String(screen.getByTestId('inventory-adjust-amount').props.value ?? '')).toBe('50'),
    );
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-adjust-sheet')).getByTestId('inventory-adjust-reason-DISTRIBUTION')),
      () => expect(screen.getByTestId('inventory-adjust-reason-DISTRIBUTION').props.accessibilityState).toMatchObject({ checked: true }),
    );
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-adjust-apply')).getByText('Apply')),
      () => expect(h.api.requests.some((r) => r.method === 'POST' && r.url.endsWith('/inventory/feed-items/f1/adjust-stock'))).toBe(true),
      6,
    );
    const adj = h.api.requests.find((r) => r.url.endsWith('/inventory/feed-items/f1/adjust-stock'))!;
    expect(adj.body).toEqual({ adjustment: -50, reason: 'DISTRIBUTION' });
    expect('farmId' in (adj.body ?? {})).toBe(false);
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith('Stock updated'));
  }, 20000);

  it('equipment: decrease 1 DISPOSED POSTs the signed body to the equipment endpoint; notes included when typed', async () => {
    const h = syncHarness({ handler: makeHandler() });
    await mount(
      <h.Tree>
        <ToastProvider>
          <AdjustStockSheet visible category="equipment" row={equipTarget} onClose={() => {}} onSuccess={() => {}} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-adjust-sheet')).toBeTruthy());
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-adjust-sheet')).getByText('Decrease')),
      () => expect(screen.getByTestId('inventory-adjust-decrease').props.accessibilityState).toMatchObject({ checked: true }),
    );
    await tapUntil(
      () => fireEvent.changeText(screen.getByTestId('inventory-adjust-amount'), '1'),
      () => expect(String(screen.getByTestId('inventory-adjust-amount').props.value ?? '')).toBe('1'),
    );
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-adjust-sheet')).getByTestId('inventory-adjust-reason-DISPOSED')),
      () => expect(screen.getByTestId('inventory-adjust-reason-DISPOSED').props.accessibilityState).toMatchObject({ checked: true }),
    );
    fireEvent.changeText(screen.getByTestId('inventory-adjust-notes'), 'broken blade');
    await waitFor(() => expect(String(screen.getByTestId('inventory-adjust-notes').props.value ?? '')).toBe('broken blade'));
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-adjust-apply')).getByText('Apply')),
      () => expect(h.api.requests.some((r) => r.method === 'POST' && r.url.endsWith('/inventory/equipment/e1/adjust-stock'))).toBe(true),
      6,
    );
    const adj = h.api.requests.find((r) => r.url.endsWith('/inventory/equipment/e1/adjust-stock'))!;
    expect(adj.body).toEqual({ adjustment: -1, reason: 'DISPOSED', notes: 'broken blade' });
  }, 20000);

  it('feed: over-removal guard blocks the request with the shared copy', async () => {
    const h = syncHarness({ handler: makeHandler() });
    await mount(
      <h.Tree>
        <ToastProvider>
          <AdjustStockSheet visible category="feed" row={feedTarget} onClose={() => {}} onSuccess={() => {}} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-adjust-sheet')).toBeTruthy());
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-adjust-sheet')).getByText('Decrease')),
      () => expect(screen.getByTestId('inventory-adjust-decrease').props.accessibilityState).toMatchObject({ checked: true }),
    );
    await tapUntil(
      () => fireEvent.changeText(screen.getByTestId('inventory-adjust-amount'), '999'),
      () => expect(String(screen.getByTestId('inventory-adjust-amount').props.value ?? '')).toBe('999'),
    );
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-adjust-sheet')).getByTestId('inventory-adjust-reason-CORRECTION')),
      () => expect(screen.getByTestId('inventory-adjust-reason-CORRECTION').props.accessibilityState).toMatchObject({ checked: true }),
    );
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-adjust-apply')).getByText('Apply')),
      () => expect(screen.getAllByText(/cannot remove more than/i).length).toBeGreaterThan(0),
    );
    expect(h.api.requests.some((r) => /adjust-stock/.test(r.url))).toBe(false);
  }, 20000);
});

describe('screen wiring for feed + equipment', () => {
  async function openTab(category: 'feed' | 'equipment', permissions?: string[]) {
    const h = syncHarness({ handler: makeHandler(permissions) });
    await mount(
      <h.Tree>
        <ToastProvider>
          <InventoryScreen />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-cat-medicine')).toBeTruthy());
    fireEvent.press(screen.getByTestId(`inventory-cat-${category}`));
    return h;
  }

  it('feed: Add + detail Edit/Adjust show; Adjust opens the sheet with the MANUAL reason chips', async () => {
    await openTab('feed');
    await waitFor(() => expect(screen.getByTestId('inventory-feed-f1')).toBeTruthy());
    expect(screen.getByTestId('inventory-add-feed')).toBeTruthy();
    fireEvent.press(screen.getByTestId('inventory-feed-f1'));
    await waitFor(() => expect(screen.getByTestId('inventory-detail-sheet')).toBeTruthy());
    expect(screen.getByTestId('inventory-detail-edit')).toBeTruthy();
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-detail-adjust')),
      () => expect(screen.getByTestId('inventory-adjust-sheet')).toBeTruthy(),
    );
    // Feed's MANUAL reasons only — PURCHASE/SALE are rejected over HTTP by the DTO @IsIn.
    const sheet = screen.getByTestId('inventory-adjust-sheet');
    for (const reason of ['DISTRIBUTION', 'ADJUSTMENT', 'CORRECTION']) {
      expect(within(sheet).getByTestId(`inventory-adjust-reason-${reason}`)).toBeTruthy();
    }
    expect(within(sheet).queryByTestId('inventory-adjust-reason-PURCHASE')).toBeNull();
    expect(within(sheet).queryByTestId('inventory-adjust-reason-SALE')).toBeNull();
  }, 20000);

  it('equipment: Add + detail Edit/Adjust show; Adjust offers ADJUSTMENT/DISPOSED/CORRECTION only', async () => {
    await openTab('equipment');
    await waitFor(() => expect(screen.getByTestId('inventory-equipment-e1')).toBeTruthy());
    expect(screen.getByTestId('inventory-add-equipment')).toBeTruthy();
    fireEvent.press(screen.getByTestId('inventory-equipment-e1'));
    await waitFor(() => expect(screen.getByTestId('inventory-detail-sheet')).toBeTruthy());
    expect(screen.getByTestId('inventory-detail-edit')).toBeTruthy();
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-detail-adjust')),
      () => expect(screen.getByTestId('inventory-adjust-sheet')).toBeTruthy(),
    );
    const sheet = screen.getByTestId('inventory-adjust-sheet');
    for (const reason of ['ADJUSTMENT', 'DISPOSED', 'CORRECTION']) {
      expect(within(sheet).getByTestId(`inventory-adjust-reason-${reason}`)).toBeTruthy();
    }
    expect(within(sheet).queryByTestId('inventory-adjust-reason-PURCHASE')).toBeNull();
    expect(within(sheet).queryByTestId('inventory-adjust-reason-SALE')).toBeNull();
  }, 20000);

  it('read-only role sees no Add on feed/equipment and no detail Edit/Adjust', async () => {
    await openTab('feed', ['inventory.read']);
    await waitFor(() => expect(screen.getByTestId('inventory-feed-f1')).toBeTruthy());
    expect(screen.queryByTestId('inventory-add-feed')).toBeNull();
    fireEvent.press(screen.getByTestId('inventory-feed-f1'));
    await waitFor(() => expect(screen.getByTestId('inventory-detail-sheet')).toBeTruthy());
    expect(screen.queryByTestId('inventory-detail-edit')).toBeNull();
    expect(screen.queryByTestId('inventory-detail-adjust')).toBeNull();
  });

  it('offline disables Save on the feed form with the note', async () => {
    const h = syncHarness({ handler: makeHandler() });
    await mount(
      <h.Tree>
        <ToastProvider>
          <FeedFormSheet visible mode="create" initial={null} onClose={() => {}} onSuccess={() => {}} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-feed-form')).toBeTruthy());
    h.setReachable(false);
    h.emitNetwork(false);
    try {
      await h.sync().syncNow();
    } catch {
      // fast-fail offline pass; the snapshot state is what we assert
    }
    await waitFor(() => expect(screen.getByTestId('inventory-feed-form-offline-note')).toBeTruthy(), { timeout: 5000 });
    expect(screen.getByTestId('inventory-feed-form-save').props.accessibilityState).toMatchObject({ disabled: true });
  }, 20000);
});
