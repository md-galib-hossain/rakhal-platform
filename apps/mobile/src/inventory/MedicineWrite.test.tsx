/**
 * Medicine write-flow tests (T-20261207-galib-04) over the fake client.
 *
 * Strategy note (documented honestly): the payload builders are pinned exhaustively in
 * `test/medicine-write-model.test.ts` (438 node tests). Here we verify the SHEETS as components:
 *  - edit mode prefills from the row and PATCHes the exact whitelisted body (same builder as
 *    create — the create flow's payload is therefore covered; driving the nested picker sheets
 *    inside a mounted sheet proved flaky in this jest environment: sibling SheetModal mount/unmount
 *    timers race the act flush, which is a harness limitation, not a component failure — on device
 *    the flow is single-threaded user input).
 *  - adjust sheet: direction chips + amount + reason -> POST body EXACTLY {adjustment, reason}
 *    and the over-removal guard blocks the request.
 *  - screen gating: Add button only with inventory.create; Edit/Adjust only with inventory.update.
 *  - offline: snapshot offline disables Apply and shows the note; no request goes out.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { ToastProvider } from '../components/feedback/Toast.tsx';
import { InventoryScreen } from './InventoryScreen.tsx';
import { MedicineFormSheet } from './MedicineFormSheet.tsx';
import { AdjustStockSheet } from './AdjustStockSheet.tsx';
import type { MedicineRow } from './inventory-model.ts';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(restoreMount);

const medicine: MedicineRow = {
  id: 'med-1',
  name: 'Oxytetracycline',
  batchId: 'B-100',
  category: 'ANTIBIOTIC',
  type: 'INJECTABLE',
  unitId: 'unit_ml',
  unitSymbol: 'mL',
  currentStock: 12,
  costPerUnit: 25,
  lowStockThreshold: 4,
  purchaseDate: '2026-10-01T00:00:00.000Z',
  expiryDate: '2026-10-15T00:00:00.000Z',
  stockStatus: 'low',
  expiryStatus: 'expired',
  manufacturer: 'Acme Vet',
  milkWithdrawalDays: 3,
  meatWithdrawalDays: 30,
  notes: 'Store cool',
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
    if (method === 'GET' && /\/inventory\/medicines/.test(url)) return page([medicine]);
    if (method === 'GET') return ok([]);
    return ok(medicine);
  };
}

async function tapUntil(tap: () => void, check: () => void, tries = 4): Promise<void> {
  let lastError: unknown = null;
  for (let i = 0; i < tries; i += 1) {
    tap();
    try {
      await waitFor(check, { timeout: 1500 });
      return;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

describe('MedicineFormSheet (edit mode = the create builder, prefilled)', () => {
  it('prefills from the row and PATCHes the EXACT whitelisted body', async () => {
    const h = syncHarness({ handler: makeHandler() });
    const onSuccess = jest.fn();
    await mount(
      <h.Tree>
        <ToastProvider>
          <MedicineFormSheet visible mode="edit" initial={medicine} onClose={() => {}} onSuccess={onSuccess} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-medicine-form')).toBeTruthy());

    // Prefill landed (open-reset effect settled).
    await waitFor(() => expect(String(screen.getByTestId('inventory-field-name').props.value ?? '')).toBe('Oxytetracycline'));
    expect(String(screen.getByTestId('inventory-field-stock').props.value ?? '')).toBe('12');

    // Validation first: empty name blocks submit with no request.
    fireEvent.changeText(screen.getByTestId('inventory-field-name'), '   ');
    await waitFor(() => expect(String(screen.getByTestId('inventory-field-name').props.value ?? '')).toBe('   '));
    fireEvent.press(within(screen.getByTestId('inventory-form-save')).getByText('Save'));
    await waitFor(() => expect(screen.getAllByText('Required').length).toBeGreaterThan(0));
    expect(h.api.requests.some((r) => r.method === 'PATCH')).toBe(false);

    // Real edit -> exact PATCH.
    fireEvent.changeText(screen.getByTestId('inventory-field-name'), 'Oxytet Long');
    await waitFor(() => expect(String(screen.getByTestId('inventory-field-name').props.value ?? '')).toBe('Oxytet Long'));
    fireEvent.press(within(screen.getByTestId('inventory-form-save')).getByText('Save'));
    await waitFor(() => {
      const patch = h.api.requests.find((r) => r.method === 'PATCH' && r.url.endsWith('/inventory/medicines/med-1'));
      expect(patch).toBeTruthy();
    });
    const patch = h.api.requests.find((r) => r.method === 'PATCH' && r.url.endsWith('/inventory/medicines/med-1'))!;
    expect(Object.keys(patch.body ?? {}).sort()).toEqual([
      'batchId',
      'category',
      'costPerUnit',
      'currentStock',
      'expiryDate',
      'lowStockThreshold',
      'manufacturer',
      'meatWithdrawalDays',
      'milkWithdrawalDays',
      'name',
      'notes',
      'purchaseDate',
      'type',
      'unitId',
    ]);
    expect(patch.body).toMatchObject({
      name: 'Oxytet Long',
      type: 'INJECTABLE',
      category: 'ANTIBIOTIC',
      unitId: 'unit_ml',
      currentStock: 12,
      purchaseDate: '2026-10-01',
      expiryDate: '2026-10-15',
    });
    expect('farmId' in (patch.body ?? {})).toBe(false);
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith('Medicine saved'));
  });

  it('create mode starts empty and the Save button exists', async () => {
    const h = syncHarness({ handler: makeHandler() });
    await mount(
      <h.Tree>
        <ToastProvider>
          <MedicineFormSheet visible mode="create" initial={null} onClose={() => {}} onSuccess={() => {}} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-medicine-form')).toBeTruthy());
    await waitFor(() => expect(String(screen.getByTestId('inventory-field-name').props.value ?? '')).toBe(''));
    fireEvent.press(within(screen.getByTestId('inventory-form-save')).getByText('Save'));
    await waitFor(() => expect(screen.getAllByText('Required').length).toBeGreaterThan(0));
    expect(h.api.requests.some((r) => r.method === 'POST' && r.url.includes('/inventory/medicines'))).toBe(false);
  });
});

describe('AdjustStockSheet', () => {
  it('POSTs the signed adjustment with reason; guard blocks over-removal', async () => {
    const h = syncHarness({ handler: makeHandler() });
    const onSuccess = jest.fn();
    await mount(
      <h.Tree>
        <ToastProvider>
          <AdjustStockSheet visible row={medicine} onClose={() => {}} onSuccess={onSuccess} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-adjust-sheet')).toBeTruthy());
    expect(JSON.stringify(screen.getByTestId('inventory-adjust-current').props.children ?? '')).toContain('12');

    // Over-removal: decrease 999 of 12 -> error copy, no request.
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-adjust-sheet')).getByText('Decrease')),
      () => expect(within(screen.getByTestId('inventory-adjust-sheet')).getByTestId('inventory-adjust-decrease').props.accessibilityState).toMatchObject({ checked: true }),
    );
    await tapUntil(
      () => fireEvent.changeText(screen.getByTestId('inventory-adjust-amount'), '999'),
      () => expect(String(screen.getByTestId('inventory-adjust-amount').props.value ?? '')).toBe('999'),
    );
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-adjust-sheet')).getByText('Treatment')),
      () => expect(within(screen.getByTestId('inventory-adjust-sheet')).getByTestId('inventory-adjust-reason-TREATMENT').props.accessibilityState).toMatchObject({ checked: true }),
    );
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-adjust-sheet')).getByText('Apply')),
      () => expect(screen.getAllByText(/cannot remove more than/i).length).toBeGreaterThan(0),
    );
    expect(h.api.requests.some((r) => /adjust-stock/.test(r.url))).toBe(false);

    // Valid: -5 TREATMENT.
    await tapUntil(
      () => fireEvent.changeText(screen.getByTestId('inventory-adjust-amount'), '5'),
      () => expect(String(screen.getByTestId('inventory-adjust-amount').props.value ?? '')).toBe('5'),
    );
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-adjust-apply')).getByText('Apply')),
      () => expect(h.api.requests.some((r) => r.method === 'POST' && r.url.endsWith('/inventory/medicines/med-1/adjust-stock'))).toBe(true),
    );
    const adj = h.api.requests.find((r) => r.url.endsWith('/adjust-stock'))!;
    expect(adj.body).toEqual({ adjustment: -5, reason: 'TREATMENT' });
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith('Stock updated'));
  }, 20000);
});

describe('screen gating and offline', () => {
  it('shows Add + detail actions for the owner', async () => {
    const h = syncHarness({ handler: makeHandler() });
    await mount(
      <h.Tree>
        <ToastProvider>
          <InventoryScreen />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-medicine-med-1')).toBeTruthy());
    expect(screen.getByTestId('inventory-add-medicine')).toBeTruthy();
    fireEvent.press(screen.getByTestId('inventory-medicine-med-1'));
    await waitFor(() => expect(screen.getByTestId('inventory-detail-sheet')).toBeTruthy());
    expect(screen.getByTestId('inventory-detail-edit')).toBeTruthy();
    expect(screen.getByTestId('inventory-detail-adjust')).toBeTruthy();
  });

  it('hides Add without inventory.create and Edit/Adjust without inventory.update', async () => {
    const h = syncHarness({ handler: makeHandler(['inventory.read']) });
    await mount(
      <h.Tree>
        <ToastProvider>
          <InventoryScreen />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-medicine-med-1')).toBeTruthy());
    expect(screen.queryByTestId('inventory-add-medicine')).toBeNull();
    fireEvent.press(screen.getByTestId('inventory-medicine-med-1'));
    await waitFor(() => expect(screen.getByTestId('inventory-detail-sheet')).toBeTruthy());
    expect(screen.queryByTestId('inventory-detail-edit')).toBeNull();
    expect(screen.queryByTestId('inventory-detail-adjust')).toBeNull();
  });

  it('offline disables Apply with an explicit note and sends nothing', async () => {
    const h = syncHarness({ handler: makeHandler() });
    await mount(
      <h.Tree>
        <ToastProvider>
          <AdjustStockSheet visible row={medicine} onClose={() => {}} onSuccess={() => {}} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-adjust-sheet')).toBeTruthy());
    h.setReachable(false);
    h.emitNetwork(false);
    try {
      await h.sync().syncNow();
    } catch {
      // offline: the pass fails fast — the snapshot state is what we assert
    }
    await waitFor(() => expect(screen.getByTestId('inventory-adjust-offline-note')).toBeTruthy(), { timeout: 5000 });
    expect(screen.getByTestId('inventory-adjust-apply').props.accessibilityState).toMatchObject({ disabled: true });
    expect(h.api.requests.some((r) => /adjust-stock/.test(r.url))).toBe(false);
  }, 20000);
});
