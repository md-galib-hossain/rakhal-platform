/**
 * Milk write-flow tests (T-20261207-galib-07), mirroring SemenWrite/MedicineWrite style:
 * sheets mounted directly over the fake client; EXACT whitelisted request bodies; the create-only
 * seed field and its absence on PATCH; the SALE-free four-chip adjust sheet with the live "after"
 * preview and the client-side negative/overflow guards; server 400/409 copy surfaced; set-primary
 * single POST with reload; screen gating (worker sees no write entries); offline disabled
 * Save/Apply; the galib-05 pinned "Check the highlighted fields" summary.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { ok, sessionReply, fail, type Handler, type Reply } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { ToastProvider } from '../components/feedback/Toast.tsx';
import { InventoryScreen } from './InventoryScreen.tsx';
import { MilkAdjustSheet } from './MilkAdjustSheet.tsx';
import { MilkFormSheet } from './MilkFormSheet.tsx';
import type { MilkTankRow } from './inventory-model.ts';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(restoreMount);

const primaryTank: MilkTankRow = {
  id: 'm1',
  name: 'Cooler 1',
  tankType: 'SELLABLE',
  totalCapacityL: 2000,
  currentVolumeL: 650,
  fillPct: 32.5,
  fatPct: 4.1,
  proteinPct: null,
  snfPct: null,
  targetTempC: 3.5,
  agitationIntervalMin: 15,
  smartSensorId: 'SN-9',
  isPrimary: true,
  isActive: true,
};

const spareTank: MilkTankRow = {
  ...primaryTank,
  id: 'm2',
  name: 'Hold Tank',
  tankType: 'WITHHOLDING',
  totalCapacityL: 500,
  currentVolumeL: 100,
  fillPct: 20,
  fatPct: null,
  proteinPct: null,
  snfPct: null,
  targetTempC: null,
  agitationIntervalMin: null,
  smartSensorId: null,
  isPrimary: false,
};

function makeHandler(permissions: string[] = ['*'], milk: MilkTankRow[] = [primaryTank, spareTank]): Handler {
  return (url, _body, method) => {
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo-farm', role: 'OWNER' }]);
    if (method === 'GET' && /\/inventory\/milk-tanks/.test(url)) return ok(milk);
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

/** Wait for a StepperField draft to commit into state before pressing Save. */
async function typeStep(testID: string, value: string): Promise<void> {
  fireEvent.changeText(screen.getByTestId(testID), value);
  await waitFor(() => expect(String(screen.getByTestId(testID).props.value ?? '')).toBe(value));
}

describe('MilkFormSheet', () => {
  it('create: empty submit shows the pinned summary; valid submit POSTs the exact body', async () => {
    const h = syncHarness({ handler: makeHandler() });
    const onSuccess = jest.fn();
    await mount(
      <h.Tree>
        <ToastProvider>
          <MilkFormSheet visible mode="create" initial={null} onClose={() => {}} onSuccess={onSuccess} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-milk-form')).toBeTruthy());
    // Sellable is the pre-selected default chip (dairy-farm majority case).
    expect(screen.getByTestId('inventory-milk-field-type-SELLABLE').props.accessibilityState).toMatchObject({ checked: true });
    // The create-only seed field exists here.
    expect(screen.getByTestId('inventory-milk-field-volume')).toBeTruthy();
    // Empty submit must respond visibly (pinned summary), not silently, and send nothing.
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-milk-form-save')).getByText('Save')),
      () => expect(screen.getByText('Check the highlighted fields')).toBeTruthy(),
    );
    // (the auth bootstrap refresh is a POST — scope the assertion to the write route)
    expect(h.api.requests.some((r) => r.method === 'POST' && r.url.includes('/inventory/milk-tanks'))).toBe(false);

    fireEvent.changeText(screen.getByTestId('inventory-milk-field-name'), ' Fresh Cooler ');
    await waitFor(() => expect(String(screen.getByTestId('inventory-milk-field-name').props.value ?? '')).toBe(' Fresh Cooler '));
    await typeStep('inventory-milk-field-capacity', '1200');
    await typeStep('inventory-milk-field-volume', '300');
    await typeStep('inventory-milk-field-fat', '4.2');
    // Switch the type chip: WITHHOLDING.
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-milk-field-type-WITHHOLDING')),
      () => expect(screen.getByTestId('inventory-milk-field-type-WITHHOLDING').props.accessibilityState).toMatchObject({ checked: true }),
    );
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-milk-form-save')).getByText('Save')),
      () => expect(h.api.requests.some((r) => r.method === 'POST' && r.url.endsWith('/inventory/milk-tanks'))).toBe(true),
      6,
    );
    const post = h.api.requests.find((r) => r.method === 'POST' && r.url.endsWith('/inventory/milk-tanks'))!;
    expect(post.body).toEqual({
      name: 'Fresh Cooler',
      tankType: 'WITHHOLDING',
      totalCapacityL: 1200,
      currentVolumeL: 300,
      fatPct: 4.2,
    });
    expect('farmId' in (post.body ?? {})).toBe(false);
    expect('saleLineId' in (post.body ?? {})).toBe(false);
    expect('assignedShedId' in (post.body ?? {})).toBe(false);
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith('Milk tank saved'));
  }, 20000);

  it('edit: prefills echoes (incl. equipment), hides the seed, PATCHes WITHOUT currentVolumeL', async () => {
    const h = syncHarness({ handler: makeHandler() });
    await mount(
      <h.Tree>
        <ToastProvider>
          <MilkFormSheet visible mode="edit" initial={primaryTank} onClose={() => {}} onSuccess={() => {}} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-milk-form')).toBeTruthy());
    await waitFor(() => expect(String(screen.getByTestId('inventory-milk-field-name').props.value ?? '')).toBe('Cooler 1'));
    expect(String(screen.getByTestId('inventory-milk-field-capacity').props.value ?? '')).toBe('2000');
    expect(String(screen.getByTestId('inventory-milk-field-temp').props.value ?? '')).toBe('3.5');
    expect(String(screen.getByTestId('inventory-milk-field-agitation').props.value ?? '')).toBe('15');
    expect(String(screen.getByTestId('inventory-milk-field-sensor').props.value ?? '')).toBe('SN-9');
    // Volume is adjust-only: the seed field is not part of the edit form.
    expect(screen.queryByTestId('inventory-milk-field-volume')).toBeNull();

    // Server rule mirrored client-side: capacity below the stored 650 L is blocked with its own copy.
    await typeStep('inventory-milk-field-capacity', '300');
    fireEvent.press(within(screen.getByTestId('inventory-milk-form-save')).getByText('Save'));
    await waitFor(() => expect(screen.getAllByText(/below the current/i).length).toBeGreaterThan(0));
    expect(h.api.requests.some((r) => r.method === 'PATCH')).toBe(false);

    fireEvent.changeText(screen.getByTestId('inventory-milk-field-name'), 'Cooler A');
    await waitFor(() => expect(String(screen.getByTestId('inventory-milk-field-name').props.value ?? '')).toBe('Cooler A'));
    await typeStep('inventory-milk-field-capacity', '2000');
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-milk-form-save')).getByText('Save')),
      () => expect(h.api.requests.some((r) => r.method === 'PATCH' && r.url.endsWith('/inventory/milk-tanks/m1'))).toBe(true),
      6,
    );
    const patch = h.api.requests.find((r) => r.method === 'PATCH' && r.url.endsWith('/inventory/milk-tanks/m1'))!;
    expect(patch.body).toEqual({
      name: 'Cooler A',
      tankType: 'SELLABLE',
      totalCapacityL: 2000,
      fatPct: 4.1,
      targetTempC: 3.5,
      agitationIntervalMin: 15,
      smartSensorId: 'SN-9',
    });
    expect('currentVolumeL' in (patch.body ?? {})).toBe(false);
    expect('farmId' in (patch.body ?? {})).toBe(false);
  }, 20000);

  it('offline disables Save with the amber note', async () => {
    const h = syncHarness({ handler: makeHandler() });
    await mount(
      <h.Tree>
        <ToastProvider>
          <MilkFormSheet visible mode="create" initial={null} onClose={() => {}} onSuccess={() => {}} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-milk-form')).toBeTruthy());
    h.setReachable(false);
    h.emitNetwork(false);
    try {
      await h.sync().syncNow();
    } catch {
      // offline fast-fail; the snapshot state is what we assert
    }
    await waitFor(() => expect(screen.getByTestId('inventory-milk-form-offline-note')).toBeTruthy(), { timeout: 5000 });
    expect(screen.getByTestId('inventory-milk-form-save').props.accessibilityState).toMatchObject({ disabled: true });
    expect(h.api.requests.some((r) => r.method === 'POST' && r.url.includes('/milk-tanks'))).toBe(false);
  }, 20000);
});

describe('MilkAdjustSheet', () => {
  it('offers the four manual reasons only (no SALE chip), previews the after-volume, POSTs the exact body', async () => {
    const h = syncHarness({ handler: makeHandler() });
    const onSuccess = jest.fn();
    await mount(
      <h.Tree>
        <ToastProvider>
          <MilkAdjustSheet visible row={primaryTank} onClose={() => {}} onSuccess={onSuccess} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-milk-adjust-sheet')).toBeTruthy());
    const sheet = screen.getByTestId('inventory-milk-adjust-sheet');
    expect(JSON.stringify(screen.getByTestId('inventory-milk-adjust-current').props.children ?? '')).toContain('650');
    for (const activity of ['COLLECTION', 'ADJUSTMENT', 'TRANSFER', 'CALF_ALLOCATION']) {
      expect(within(sheet).getByTestId(`inventory-milk-adjust-reason-${activity}`)).toBeTruthy();
    }
    // SALE is system-written: neither a chip nor its label may exist here.
    expect(within(sheet).queryByTestId('inventory-milk-adjust-reason-SALE')).toBeNull();
    expect(within(sheet).queryByText('Sale')).toBeNull();

    await typeStep('inventory-milk-adjust-amount', '250');
    // Live "after" preview: 650 + 250 = 900 L.
    await waitFor(() => expect(screen.getByTestId('inventory-milk-adjust-after')).toBeTruthy());
    expect(JSON.stringify(screen.getByTestId('inventory-milk-adjust-after').props.children ?? '')).toContain('900');
    await tapUntil(
      () => fireEvent.press(within(sheet).getByTestId('inventory-milk-adjust-reason-COLLECTION')),
      () => expect(screen.getByTestId('inventory-milk-adjust-reason-COLLECTION').props.accessibilityState).toMatchObject({ checked: true }),
    );
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-milk-adjust-apply')).getByText('Apply')),
      () => expect(h.api.requests.some((r) => r.method === 'POST' && r.url.endsWith('/inventory/milk-tanks/m1/adjust-volume'))).toBe(true),
      6,
    );
    const adj = h.api.requests.find((r) => r.url.endsWith('/adjust-volume'))!;
    expect(adj.body).toEqual({ delta: 250, activityType: 'COLLECTION' });
    expect('saleLineId' in (adj.body ?? {})).toBe(false);
    expect('farmId' in (adj.body ?? {})).toBe(false);
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith('Tank volume updated'));
  }, 20000);

  it('signed decrease with source/notes; over-removal and over-capacity are blocked client-side', async () => {
    const h = syncHarness({ handler: makeHandler() });
    await mount(
      <h.Tree>
        <ToastProvider>
          <MilkAdjustSheet visible row={spareTank} onClose={() => {}} onSuccess={() => {}} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-milk-adjust-sheet')).toBeTruthy());
    const sheet = screen.getByTestId('inventory-milk-adjust-sheet');

    // Over-removal: 100 L stored, removing 150 -> dedicated copy, no request, no success.
    await tapUntil(
      () => fireEvent.press(within(sheet).getByText('Decrease')),
      () => expect(screen.getByTestId('inventory-milk-adjust-decrease').props.accessibilityState).toMatchObject({ checked: true }),
    );
    await typeStep('inventory-milk-adjust-amount', '150');
    await tapUntil(
      () => fireEvent.press(within(sheet).getByTestId('inventory-milk-adjust-reason-ADJUSTMENT')),
      () => expect(screen.getByTestId('inventory-milk-adjust-reason-ADJUSTMENT').props.accessibilityState).toMatchObject({ checked: true }),
    );
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-milk-adjust-apply')).getByText('Apply')),
      () => expect(screen.getAllByText(/cannot remove more than/i).length).toBeGreaterThan(0),
    );
    expect(screen.getByText('Check the highlighted fields')).toBeTruthy();
    expect(h.api.requests.some((r) => /adjust-volume/.test(r.url))).toBe(false);

    // Over-capacity: increase 450 onto 100/500 -> free-space copy, still no request.
    await tapUntil(
      () => fireEvent.press(within(sheet).getByText('Increase')),
      () => expect(screen.getByTestId('inventory-milk-adjust-increase').props.accessibilityState).toMatchObject({ checked: true }),
    );
    await typeStep('inventory-milk-adjust-amount', '450');
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-milk-adjust-apply')).getByText('Apply')),
      () => expect(screen.getAllByText(/free space is left/i).length).toBeGreaterThan(0),
    );
    expect(h.api.requests.some((r) => /adjust-volume/.test(r.url))).toBe(false);

    // Valid decrease -40 with optional source + notes -> exact signed body.
    await tapUntil(
      () => fireEvent.press(within(sheet).getByText('Decrease')),
      () => expect(screen.getByTestId('inventory-milk-adjust-decrease').props.accessibilityState).toMatchObject({ checked: true }),
    );
    await typeStep('inventory-milk-adjust-amount', '40');
    fireEvent.changeText(screen.getByTestId('inventory-milk-adjust-source'), ' Calf shed ');
    await waitFor(() => expect(String(screen.getByTestId('inventory-milk-adjust-source').props.value ?? '')).toBe(' Calf shed '));
    fireEvent.changeText(screen.getByTestId('inventory-milk-adjust-notes'), ' calf drum fill ');
    await waitFor(() => expect(String(screen.getByTestId('inventory-milk-adjust-notes').props.value ?? '')).toBe(' calf drum fill '));
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-milk-adjust-apply')).getByText('Apply')),
      () => expect(h.api.requests.some((r) => r.method === 'POST' && r.url.endsWith('/inventory/milk-tanks/m2/adjust-volume'))).toBe(true),
      6,
    );
    const adj = h.api.requests.find((r) => r.url.endsWith('/adjust-volume'))!;
    expect(adj.body).toEqual({ delta: -40, activityType: 'ADJUSTMENT', source: 'Calf shed', notes: 'calf drum fill' });
  }, 20000);

  it('surfaces the server 400 message and maps 409 to the tank conflict copy', async () => {
    let adjustReply: Reply = fail(400, 'Tank volume cannot exceed capacity');
    const h = syncHarness({
      handler: (url, body, method) => {
        if (url.endsWith('/auth/refresh')) return sessionReply(1);
        if (url.endsWith('/auth/me')) return ok({ permissions: ['*'] });
        if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo-farm', role: 'OWNER' }]);
        if (method === 'POST' && /adjust-volume/.test(url)) return adjustReply;
        if (method === 'GET') return ok([primaryTank]);
        return ok({});
      },
    });
    const onSuccess = jest.fn();
    await mount(
      <h.Tree>
        <ToastProvider>
          <MilkAdjustSheet visible row={primaryTank} onClose={() => {}} onSuccess={onSuccess} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-milk-adjust-sheet')).toBeTruthy());
    const sheet = screen.getByTestId('inventory-milk-adjust-sheet');
    await typeStep('inventory-milk-adjust-amount', '100');
    await tapUntil(
      () => fireEvent.press(within(sheet).getByTestId('inventory-milk-adjust-reason-TRANSFER')),
      () => expect(screen.getByTestId('inventory-milk-adjust-reason-TRANSFER').props.accessibilityState).toMatchObject({ checked: true }),
    );
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-milk-adjust-apply')).getByText('Apply')),
      () => expect(screen.getByTestId('inventory-milk-adjust-error').props.children).toBe('Tank volume cannot exceed capacity'),
      6,
    );
    expect(onSuccess).not.toHaveBeenCalled();

    // 409 -> the dedicated conflict copy (client mapping, not the raw server line).
    adjustReply = fail(409, 'conflict');
    await tapUntil(
      () => fireEvent.press(within(screen.getByTestId('inventory-milk-adjust-apply')).getByText('Apply')),
      () => expect(screen.getByTestId('inventory-milk-adjust-error').props.children).toBe('This tank changed elsewhere. Refresh and try again.'),
      6,
    );
    expect(onSuccess).not.toHaveBeenCalled();
  }, 30000);

  it('offline disables Apply with the amber note and sends nothing', async () => {
    const h = syncHarness({ handler: makeHandler() });
    await mount(
      <h.Tree>
        <ToastProvider>
          <MilkAdjustSheet visible row={primaryTank} onClose={() => {}} onSuccess={() => {}} />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-milk-adjust-sheet')).toBeTruthy());
    h.setReachable(false);
    h.emitNetwork(false);
    try {
      await h.sync().syncNow();
    } catch {
      // offline fast-fail; the snapshot state is what we assert
    }
    await waitFor(() => expect(screen.getByTestId('inventory-milk-adjust-offline-note')).toBeTruthy(), { timeout: 5000 });
    expect(screen.getByTestId('inventory-milk-adjust-apply').props.accessibilityState).toMatchObject({ disabled: true });
    expect(h.api.requests.some((r) => /adjust-volume/.test(r.url))).toBe(false);
  }, 20000);
});

describe('milk screen wiring', () => {
  it('empty milk tab: gated primary Add-tank opens the create form', async () => {
    const h = syncHarness({ handler: makeHandler(['*'], []) });
    await mount(
      <h.Tree>
        <ToastProvider>
          <InventoryScreen />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-cat-milk')).toBeTruthy());
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-cat-milk')),
      // Wait on the MILK-specific action, not the generic empty state: `inventory-empty` is
      // already true on the Medicine tab, so it would let the switch race and the next lookup fail.
      () => expect(screen.getByTestId('inventory-milk-add-tank')).toBeTruthy(),
      6,
    );
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-milk-add-tank')),
      () => expect(screen.getByTestId('inventory-milk-form')).toBeTruthy(),
    );
  }, 20000);

  it('worker (inventory.read only): no Add-tank, no detail actions', async () => {
    const h = syncHarness({ handler: makeHandler(['inventory.read']) });
    await mount(
      <h.Tree>
        <ToastProvider>
          <InventoryScreen />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-cat-milk')).toBeTruthy());
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-cat-milk')),
      () => expect(screen.getByTestId('inventory-milk-m2')).toBeTruthy(),
      6,
    );
    expect(screen.queryByTestId('inventory-milk-add-tank')).toBeNull();
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-milk-m2')),
      () => expect(screen.getByTestId('inventory-detail-sheet')).toBeTruthy(),
    );
    expect(screen.queryByTestId('inventory-detail-edit')).toBeNull();
    expect(screen.queryByTestId('inventory-detail-adjust')).toBeNull();
    expect(screen.queryByTestId('inventory-detail-set-primary')).toBeNull();
  }, 20000);

  // LAST in the file by design: the success toast's exit animation + the reload GET leak past
  // test end and slow the next mount()'s fixed 1s provider wait (measured in this harness — the
  // existing galib suites likewise end with their toast/offline test). No explicit unmount():
  // double-unmount (manual + RTL auto-cleanup) breaks the NEXT mount entirely.
  it('owner: sticky Add-tank opens the form; detail has Edit/Adjust and Set primary only off-primary rows', async () => {
    const h = syncHarness({ handler: makeHandler() });
    await mount(
      <h.Tree>
        <ToastProvider>
          <InventoryScreen />
        </ToastProvider>
      </h.Tree>,
    );
    await waitFor(() => expect(screen.getByTestId('inventory-cat-milk')).toBeTruthy());
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-cat-milk')),
      () => expect(screen.getByTestId('inventory-milk-m1')).toBeTruthy(),
      6,
    );
    // The gated Add-tank button sits in the sticky controls row; pressing it opens the create sheet.
    expect(screen.getByTestId('inventory-milk-add-tank')).toBeTruthy();
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-milk-add-tank')),
      () => expect(screen.getByTestId('inventory-milk-form')).toBeTruthy(),
    );
    fireEvent.press(within(screen.getByTestId('inventory-milk-form')).getByTestId('inventory-milk-form-cancel'));
    await waitFor(() => expect(screen.queryByTestId('inventory-milk-form')).toBeNull());

    // Primary row: no Set primary (it is already primary).
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-milk-m1')),
      () => expect(screen.getByTestId('inventory-detail-sheet')).toBeTruthy(),
    );
    expect(screen.getByTestId('inventory-detail-edit')).toBeTruthy();
    expect(screen.getByTestId('inventory-detail-adjust')).toBeTruthy();
    expect(screen.queryByTestId('inventory-detail-set-primary')).toBeNull();
    fireEvent.press(screen.getByTestId('inventory-detail-close'));
    await waitFor(() => expect(screen.queryByTestId('inventory-detail-sheet')).toBeNull());

    // Off-primary row: Set primary POSTs exactly once (double-tap blocked), then the list reloads.
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('inventory-milk-m2')),
      () => expect(screen.getByTestId('inventory-detail-set-primary')).toBeTruthy(),
    );
    const before = h.api.requests.filter((r) => r.url.endsWith('/inventory/milk-tanks/m2/set-primary')).length;
    fireEvent.press(screen.getByTestId('inventory-detail-set-primary'));
    fireEvent.press(screen.getByTestId('inventory-detail-set-primary'));
    await waitFor(() => {
      expect(h.api.requests.filter((r) => r.method === 'POST' && r.url.endsWith('/inventory/milk-tanks/m2/set-primary')).length).toBe(
        before + 1,
      );
    });
    // Detail closed + a milk-tanks GET followed the successful POST (reload), and the success
    // toast surfaced.
    await waitFor(() => expect(screen.queryByTestId('inventory-detail-sheet')).toBeNull());
    await waitFor(() => expect(screen.getByText('Primary tank updated')).toBeTruthy());
    await waitFor(() => {
      const gets = h.api.requests.filter((r) => r.method === 'GET' && /\/inventory\/milk-tanks/.test(r.url));
      expect(gets.length).toBeGreaterThanOrEqual(2);
    });
  }, 30000);
});
