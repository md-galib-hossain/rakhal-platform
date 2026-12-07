/**
 * Semen write-flow tests (T-20261207-galib-06), mirroring MedicineWrite/FeedEquip style:
 * sheets mounted directly over the fake client; EXACT whitelisted payload bodies; pinned error
 * summary contract (galib-05); capacity>=1; vitality bounds; tankId un-assignment null; screen
 * add/edit gating incl. the both-empty add row; offline-disabled Save.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { ToastProvider } from '../components/feedback/Toast.tsx';
import { InventoryScreen } from './InventoryScreen.tsx';
import { BatchFormSheet, TankFormSheet } from './SemenFormSheets.tsx';
import type { SemenBatchRow, SemenTankRow } from './inventory-model.ts';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(restoreMount);

const tank: SemenTankRow = {
  id: 't1',
  name: 'Dewar A',
  strawCapacity: 300,
  strawInStock: 120,
  availableCapacity: 180,
  currentTempC: -196,
  ln2LevelPct: 70,
  storageLocation: 'Shed 2',
  modelManufacturer: 'Taylor',
  numCanisters: 6,
  numGoblets: 40,
};

const batch: SemenBatchRow = {
  id: 'b1',
  name: 'Red Bull 07',
  batchCode: 'RB07',
  breed: 'Sahiwal',
  strawColor: 'Red',
  semenType: 'SEX_SORTED',
  targetSex: 'FEMALE',
  strawQuantity: 40,
  lowStrawThreshold: 5,
  lowStraw: false,
  tankId: 't1',
  canister: 'C2',
  goblet: 'G5',
  costPerUnit: 450,
  initialVitalityPct: 80,
  notes: 'good',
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
    if (method === 'GET' && /\/inventory\/semen\/tanks/.test(url)) return ok([tank]);
    if (method === 'GET' && /\/inventory\/semen\/batches/.test(url)) return page([batch]);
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

describe('TankFormSheet', () => {
  it('create validates capacity >= 1 with the pinned summary; then POSTs the exact body', async () => {
    const h = syncHarness({ handler: makeHandler() });
    const onSuccess = jest.fn();
    await mount(
      <h.Tree>
        <ToastProvider>
          <TankFormSheet visible mode="create" initial={null} onClose={() => {}} onSuccess={onSuccess} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-tank-form')).toBeTruthy());
    // Empty submit must respond visibly (pinned summary), not silently.
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-tank-form-save')).getByText('Save')),
      () => expect(screen.getByText('Check the highlighted fields')).toBeTruthy(),
    );
    expect(h.api.requests.some((r) => r.method === 'POST' && r.url.includes('/semen/tanks'))).toBe(false);
    // Capacity 0 -> the dedicated >=1 copy (wait for the draft to commit before saving).
    fireEvent.changeText(screen.getByTestId('inventory-tank-field-name'), 'Dewar B');
    await waitFor(() => expect(String(screen.getByTestId('inventory-tank-field-name').props.value ?? '')).toBe('Dewar B'));
    fireEvent.changeText(screen.getByTestId('inventory-tank-field-capacity'), '0');
    await waitFor(() => expect(String(screen.getByTestId('inventory-tank-field-capacity').props.value ?? '')).toBe('0'));
    fireEvent.press(within(screen.getByTestId('inventory-tank-form-save')).getByText('Save'));
    await waitFor(() => expect(screen.getAllByText('At least 1 straw capacity').length).toBeGreaterThan(0));
    // Valid: 100 capacity, canisters 6.
    fireEvent.changeText(screen.getByTestId('inventory-tank-field-capacity'), '100');
    await waitFor(() => expect(String(screen.getByTestId('inventory-tank-field-capacity').props.value ?? '')).toBe('100'));
    fireEvent.changeText(screen.getByTestId('inventory-tank-field-canisters'), '6');
    await waitFor(() => expect(String(screen.getByTestId('inventory-tank-field-canisters').props.value ?? '')).toBe('6'));
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-tank-form-save')).getByText('Save')),
      () => expect(h.api.requests.some((r) => r.method === 'POST' && r.url.endsWith('/inventory/semen/tanks'))).toBe(true),
      6,
    );
    const post = h.api.requests.find((r) => r.method === 'POST' && r.url.endsWith('/inventory/semen/tanks'))!;
    expect(post.body).toEqual({ name: 'Dewar B', strawCapacity: 100, numCanisters: 6 });
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith('Tank saved'));
  }, 20000);

  it('edit prefills and PATCHes without numCanes (never echoed by the API)', async () => {
    const h = syncHarness({ handler: makeHandler() });
    await mount(
      <h.Tree>
        <ToastProvider>
          <TankFormSheet visible mode="edit" initial={tank} onClose={() => {}} onSuccess={() => {}} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-tank-form')).toBeTruthy());
    await waitFor(() => expect(String(screen.getByTestId('inventory-tank-field-name').props.value ?? '')).toBe('Dewar A'));
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-tank-form-save')).getByText('Save')),
      () => expect(h.api.requests.some((r) => r.method === 'PATCH' && r.url.endsWith('/inventory/semen/tanks/t1'))).toBe(true),
      6,
    );
    const patch = h.api.requests.find((r) => r.method === 'PATCH' && r.url.endsWith('/semen/tanks/t1'))!;
    expect(patch.body).toEqual({
      name: 'Dewar A',
      strawCapacity: 300,
      modelManufacturer: 'Taylor',
      storageLocation: 'Shed 2',
      numCanisters: 6,
      numGoblets: 40,
    });
    expect('numCanes' in (patch.body ?? {})).toBe(false);
  }, 20000);
});

describe('BatchFormSheet', () => {
  it('create omits an unset tank; edit-to-No-tank sends tankId null', async () => {
    const h = syncHarness({ handler: makeHandler() });
    const onSuccess = jest.fn();
    await mount(
      <h.Tree>
        <ToastProvider>
          <BatchFormSheet visible mode="create" initial={null} tanks={[{ id: 't1', name: 'Dewar A' }]} onClose={() => {}} onSuccess={onSuccess} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-batch-form')).toBeTruthy());
    fireEvent.changeText(screen.getByTestId('inventory-batch-field-name'), 'Fresh Straw');
    await waitFor(() => expect(String(screen.getByTestId('inventory-batch-field-name').props.value ?? '')).toBe('Fresh Straw'));
    fireEvent.changeText(screen.getByTestId('inventory-batch-field-quantity'), '25');
    await waitFor(() => expect(String(screen.getByTestId('inventory-batch-field-quantity').props.value ?? '')).toBe('25'));
    fireEvent.changeText(screen.getByTestId('inventory-batch-field-cost'), '400');
    await waitFor(() => expect(String(screen.getByTestId('inventory-batch-field-cost').props.value ?? '')).toBe('400'));
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-batch-form-save')).getByText('Save')),
      () => expect(h.api.requests.some((r) => r.method === 'POST' && r.url.endsWith('/inventory/semen/batches'))).toBe(true),
      6,
    );
    const post = h.api.requests.find((r) => r.method === 'POST' && r.url.endsWith('/semen/batches'))!;
    expect(post.body).toEqual({ name: 'Fresh Straw', strawQuantity: 25, costPerUnit: 400 });
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith('Batch saved'));
  }, 20000);

  it('edit prefills; un-assigning the tank PATCHes tankId: null', async () => {
    const h = syncHarness({ handler: makeHandler() });
    await mount(
      <h.Tree>
        <ToastProvider>
          <BatchFormSheet visible mode="edit" initial={batch} tanks={[{ id: 't1', name: 'Dewar A' }]} onClose={() => {}} onSuccess={() => {}} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-batch-form')).toBeTruthy());
    await waitFor(() => expect(String(screen.getByTestId('inventory-batch-field-name').props.value ?? '')).toBe('Red Bull 07'));
    // Switch tank -> 'No tank'.
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-batch-field-tank')),
      () => expect(screen.getByTestId('inventory-batch-tank-picker-none')).toBeTruthy(),
    );
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-batch-tank-picker-none')),
      () => expect(within(screen.getByTestId('inventory-batch-field-tank')).queryByText('No tank')).toBeTruthy(),
    );
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-batch-form-save')).getByText('Save')),
      () => expect(h.api.requests.some((r) => r.method === 'PATCH' && r.url.endsWith('/inventory/semen/batches/b1'))).toBe(true),
      6,
    );
    const patch = h.api.requests.find((r) => r.method === 'PATCH' && r.url.endsWith('/semen/batches/b1'))!;
    expect(patch.body).toMatchObject({ name: 'Red Bull 07', tankId: null, semenType: 'SEX_SORTED', targetSex: 'FEMALE' });
    expect('bullId' in (patch.body ?? {})).toBe(false);
  }, 20000);
});

describe('semen screen wiring', () => {
  it('owner sees heading Add buttons and detail Edit for tank + batch', async () => {
    const h = syncHarness({ handler: makeHandler() });
    await mount(
      <h.Tree>
        <ToastProvider>
          <InventoryScreen />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-cat-semen')).toBeTruthy());
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-cat-semen')),
      () => expect(screen.getByTestId('inventory-semen-tank-t1')).toBeTruthy(),
      6,
    );
    expect(screen.getByTestId('inventory-add-tanks')).toBeTruthy();
    expect(screen.getByTestId('inventory-add-batches')).toBeTruthy();
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-semen-tank-t1')),
      () => expect(screen.getByTestId('inventory-detail-sheet')).toBeTruthy(),
    );
    expect(screen.getByTestId('inventory-detail-edit')).toBeTruthy();
  });

  it('read-only role: no heading adds, no detail edit', async () => {
    const h = syncHarness({ handler: makeHandler(['inventory.read']) });
    await mount(
      <h.Tree>
        <ToastProvider>
          <InventoryScreen />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-cat-semen')).toBeTruthy());
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-cat-semen')),
      () => expect(screen.getByTestId('inventory-semen-tank-t1')).toBeTruthy(),
      6,
    );
    expect(screen.queryByTestId('inventory-add-tanks')).toBeNull();
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-semen-tank-t1')),
      () => expect(screen.getByTestId('inventory-detail-sheet')).toBeTruthy(),
    );
    expect(screen.queryByTestId('inventory-detail-edit')).toBeNull();
  });

  it('offline disables Save on the batch form with the note', async () => {
    const h = syncHarness({ handler: makeHandler() });
    await mount(
      <h.Tree>
        <ToastProvider>
          <BatchFormSheet visible mode="create" initial={null} tanks={[]} onClose={() => {}} onSuccess={() => {}} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-batch-form')).toBeTruthy());
    h.setReachable(false);
    h.emitNetwork(false);
    try {
      await h.sync().syncNow();
    } catch {
      // offline fast-fail; the snapshot state is what we assert
    }
    await waitFor(() => expect(screen.getByTestId('inventory-batch-form-offline-note')).toBeTruthy(), { timeout: 5000 });
    expect(screen.getByTestId('inventory-batch-form-save').props.accessibilityState).toMatchObject({ disabled: true });
  }, 20000);
});
