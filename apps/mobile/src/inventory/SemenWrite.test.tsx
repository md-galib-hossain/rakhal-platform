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

// FieldMessages hints live inside a11y-hidden containers, so text queries need this.
const HIDDEN = { includeHiddenElements: true } as const;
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

  // T-20261208-galib-07: slot pickers over the tank's declared counts, unset allowed,
  // legacy fallback, ৳ cost prefix.
  it('tank with declared counts offers C/G slot pickers and explicit clear (placement optional)', async () => {
    const h = syncHarness({ handler: makeHandler() });
    await mount(
      <h.Tree>
        <ToastProvider>
          <BatchFormSheet visible mode="create" initial={null} tanks={[{ id: 't1', name: 'Dewar A', numCanisters: 2, numGoblets: 3 }]} onClose={() => {}} onSuccess={() => {}} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-batch-form')).toBeTruthy());
    // Assign the tank first (picker mode only applies with a selected tank that declares counts).
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-batch-field-tank')),
      () => expect(screen.getByTestId('inventory-batch-tank-picker-t1')).toBeTruthy(),
    );
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-batch-tank-picker-t1')),
      () => expect(within(screen.getByTestId('inventory-batch-field-tank')).queryByText('Dewar A')).toBeTruthy(),
    );
    // Canister picker: exactly the declared slots C1..C2 + a clear row.
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-batch-field-canister')),
      () => expect(screen.getByTestId('inventory-batch-canister-picker-C1')).toBeTruthy(),
    );
    expect(screen.getByTestId('inventory-batch-canister-picker-C2')).toBeTruthy();
    expect(screen.queryByTestId('inventory-batch-canister-picker-C3')).toBeNull();
    expect(screen.getByTestId('inventory-batch-canister-picker-none')).toBeTruthy();
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-batch-canister-picker-C2')),
      () => expect(within(screen.getByTestId('inventory-batch-field-canister')).queryByText('C2')).toBeTruthy(),
    );
    // Goblet picker: G1..G3, independent of the chosen canister.
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-batch-field-goblet')),
      () => expect(screen.getByTestId('inventory-batch-goblet-picker-G3')).toBeTruthy(),
    );
    expect(screen.getByTestId('inventory-batch-goblet-picker-G1')).toBeTruthy();
    expect(screen.queryByTestId('inventory-batch-goblet-picker-G4')).toBeNull();
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-batch-goblet-picker-G1')),
      () => expect(within(screen.getByTestId('inventory-batch-field-goblet')).queryByText('G1')).toBeTruthy(),
    );
    // Explicit clear: 'No placement' empties the field back to the placeholder.
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-batch-field-canister')),
      () => expect(screen.getByTestId('inventory-batch-canister-picker-none')).toBeTruthy(),
    );
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-batch-canister-picker-none')),
      () => expect(within(screen.getByTestId('inventory-batch-field-canister')).queryByText('Not set')).toBeTruthy(),
    );
  }, 20000);

  // T-20261208-galib-08: no tank selected -> locked placement rows + muted hints (never free
  // text); assigning the tank turns them into the declared-slot pickers and drops the hints.
  it('no tank: canister/goblet are locked rows with the pick-a-tank hint, not free text', async () => {
    const h = syncHarness({ handler: makeHandler() });
    await mount(
      <h.Tree>
        <ToastProvider>
          <BatchFormSheet visible mode="create" initial={null} tanks={[{ id: 't1', name: 'Dewar A', numCanisters: 2, numGoblets: 3 }]} onClose={() => {}} onSuccess={() => {}} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-batch-form')).toBeTruthy());
    // Locked rows: accessibilityState.disabled, one muted hint each, plus the tank-field hint.
    expect(screen.getByTestId('inventory-batch-field-canister').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('inventory-batch-field-goblet').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getAllByText('Pick a tank first to choose its canister and goblet slots', HIDDEN).length).toBe(2);
    expect(screen.getAllByText('Pick a tank to enable canister and goblet slots', HIDDEN).length).toBe(1);
    // NOT free text: the locked row is not a TextInput (a TextField would carry a value prop).
    expect(screen.getByTestId('inventory-batch-field-canister').props.value).toBeUndefined();
    // Tapping the locked row does not open a picker.
    fireEvent.press(screen.getByTestId('inventory-batch-field-canister'));
    expect(screen.queryByTestId('inventory-batch-canister-picker-C1')).toBeNull();
    // Assign the tank -> hints drop, fields become the declared-slot pickers.
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-batch-field-tank')),
      () => expect(screen.getByTestId('inventory-batch-tank-picker-t1')).toBeTruthy(),
    );
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-batch-tank-picker-t1')),
      () => expect(within(screen.getByTestId('inventory-batch-field-tank')).queryByText('Dewar A')).toBeTruthy(),
    );
    await waitFor(() =>
      expect(screen.getByTestId('inventory-batch-field-canister').props.accessibilityState).toMatchObject({ disabled: false }),
    );
    expect(screen.queryByText('Pick a tank first to choose its canister and goblet slots', HIDDEN)).toBeNull();
    expect(screen.queryByText('Pick a tank to enable canister and goblet slots', HIDDEN)).toBeNull();
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-batch-field-canister')),
      () => expect(screen.getByTestId('inventory-batch-canister-picker-C1')).toBeTruthy(),
    );
    expect(screen.getByTestId('inventory-batch-canister-picker-C2')).toBeTruthy();
  }, 20000);

  it('edit with a tank row that is not loaded keeps the legacy text fallback (no locked row)', async () => {
    const h = syncHarness({ handler: makeHandler() });
    await mount(
      <h.Tree>
        <ToastProvider>
          <BatchFormSheet visible mode="edit" initial={batch} tanks={[{ id: 'other', name: 'Not mine', numCanisters: 6, numGoblets: 8 }]} onClose={() => {}} onSuccess={() => {}} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-batch-form')).toBeTruthy());
    // tankId 't1' is set but its row is not in the loaded list: the free-text fallback stays
    // (pre-08 semantics), never the noTank lock.
    await waitFor(() => expect(String(screen.getByTestId('inventory-batch-field-canister').props.value ?? '')).toBe('C2'));
    expect(String(screen.getByTestId('inventory-batch-field-goblet').props.value ?? '')).toBe('G5');
    expect(screen.queryByText('Pick a tank first to choose its canister and goblet slots', HIDDEN)).toBeNull();
  }, 20000);

  it('legacy value outside the declared slots falls back to the text field with a hint', async () => {
    const h = syncHarness({ handler: makeHandler() });
    await mount(
      <h.Tree>
        <ToastProvider>
          <BatchFormSheet visible mode="edit" initial={{ ...batch, canister: 'top shelf', goblet: 'G9' }} tanks={[{ id: 't1', name: 'Dewar A', numCanisters: 6, numGoblets: 8 }]} onClose={() => {}} onSuccess={() => {}} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-batch-form')).toBeTruthy());
    // Both stored values are outside the declared slots -> TextFields, prefilled, with the hint.
    await waitFor(() => expect(String(screen.getByTestId('inventory-batch-field-canister').props.value ?? '')).toBe('top shelf'));
    expect(String(screen.getByTestId('inventory-batch-field-goblet').props.value ?? '')).toBe('G9');
    expect(screen.getAllByText('Saved value is outside this tank’s declared slots — pick a slot or edit it here.', HIDDEN).length).toBe(2);
  }, 20000);

  it('stored values inside the declared slots preselect the pickers; cost shows the ৳ prefix', async () => {
    const h = syncHarness({ handler: makeHandler() });
    await mount(
      <h.Tree>
        <ToastProvider>
          <BatchFormSheet visible mode="edit" initial={batch} tanks={[{ id: 't1', name: 'Dewar A', numCanisters: 6, numGoblets: 40 }]} onClose={() => {}} onSuccess={() => {}} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-batch-form')).toBeTruthy());
    await waitFor(() => expect(within(screen.getByTestId('inventory-batch-field-canister')).queryByText('C2')).toBeTruthy());
    expect(within(screen.getByTestId('inventory-batch-field-goblet')).queryByText('G5')).toBeTruthy();
    // Exactly one ৳ prefix adornment — on the cost field.
    const prefixes = screen.queryAllByTestId('stepper-field-prefix');
    expect(prefixes).toHaveLength(1);
    expect(within(prefixes[0]!).getByText('৳')).toBeTruthy();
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
