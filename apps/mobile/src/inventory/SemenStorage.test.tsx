/**
 * Semen storage map tests (T-20261208-galib-05): the map sheet mounted directly over a grid built
 * by the pure `buildStorageMap`, plus the screen wiring — the tank-card affordance opens the sheet
 * and its Close button (and backdrop/back) dismiss it. Covered here:
 * canister select, goblet cells occupied/empty, a goblet-less batch staying loose in its canister,
 * the unmapped section, and Load-more riding the batch-list cursor.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { act } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { ToastProvider } from '../components/feedback/Toast.tsx';
import { InventoryScreen } from './InventoryScreen.tsx';
import { SemenStorageMapSheet, type SemenStorageMapSheetProps } from './SemenStorageMap.tsx';
import { buildStorageMap } from './semen-storage.ts';
import type { SemenBatchRow, SemenTankRow } from './inventory-model.ts';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(async () => {
  // cleanup() is ASYNC (it awaits each queued unmount); awaiting it lets SheetModal's
  // effect cleanups run — otherwise the deferred focus timer leaks past teardown and the
  // pending act() scope poisons the next mount (toJSON() stays null).
  await cleanup();
  restoreMount();
});

const HIDDEN = { includeHiddenElements: true } as const;

/**
 * In RNTL 14.1 + React 19.3 every fireEvent opens an ASYNC act() whose scope pop is deferred to a
 * microtask; an unawaited press therefore still holds the act scope open, and a later act's pop
 * interleaves, leaves the scope permanently elevated ("overlapping act() calls"), wedges all later
 * mounts (toJSON() stays null) and lets SheetModal's 100ms focus timer outlive teardown. Await the
 * press so its own act closes, then flush an empty act() so unmount/cleanup sees a settled tree.
 */
async function press(testId: string) {
  await fireEvent.press(screen.getByTestId(testId));
  await act(async () => {});
}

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
  numCanisters: 3,
  numGoblets: 2,
};

function batch(overrides: Partial<SemenBatchRow>): SemenBatchRow {
  return {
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
    canister: null,
    goblet: null,
    costPerUnit: 450,
    initialVitalityPct: 80,
    notes: null,
    ...overrides,
  };
}

// One batch per mapping outcome: a goblet slot, a differently-spelled slot ("canister 2"), a
// canister with an unresolvable goblet (loose), an out-of-range canister (unmapped), and another
// tank's batch (never placed here).
const batches: SemenBatchRow[] = [
  batch({ id: 'b1', name: 'Red Bull 07', canister: 'C1', goblet: 'G1', strawQuantity: 40 }),
  batch({ id: 'b2', name: 'Bull Two', canister: 'canister 2', goblet: 'goblet 1', strawQuantity: 30 }),
  batch({ id: 'b3', name: 'Loose Batch', canister: 'C3', goblet: 'unknown', strawQuantity: 12 }),
  batch({ id: 'b4', name: 'Orphan', canister: 'C9', goblet: 'G1', strawQuantity: 7 }),
  batch({ id: 'b5', name: 'Other Tank', tankId: 't2', canister: 'C1', goblet: 'G1', strawQuantity: 5 }),
];

const map = buildStorageMap(tank, batches);

// SheetModal reads useSafeAreaInsets(); mount() only wraps Theme+Locale, so give it metrics.
const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 360, height: 800 },
  insets: { top: 24, left: 0, right: 0, bottom: 0 },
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

function sheetProps(overrides: Partial<SemenStorageMapSheetProps> = {}): SemenStorageMapSheetProps {
  return {
    visible: true,
    tank,
    map,
    hasMoreBatches: false,
    loadingMoreBatches: false,
    onLoadMoreBatches: jest.fn<() => void>(),
    onClose: jest.fn<() => void>(),
    ...overrides,
  };
}

const sheet = () => screen.getByTestId('inventory-semen-storage-sheet');
const canisterChip = (index: number) => screen.getByTestId(`inventory-semen-canister-${index}`);

/** mount() + the SafeAreaProvider SheetModal needs (same shape as TimelineEventDetailSheet.test). */
function mountSheet(props: SemenStorageMapSheetProps) {
  return mount(
    <SafeAreaProvider initialMetrics={safeAreaMetrics}>
      <SemenStorageMapSheet {...props} />
    </SafeAreaProvider>,
  );
}

describe('SemenStorageMapSheet', () => {
  it('canister strip: first USED canister is preselected; tapping another switches the grid + batches', async () => {
    await mountSheet(sheetProps());
    expect(sheet()).toBeTruthy();
    // Title + subtitle state the tank and its counts.
    expect(screen.getByText('Storage map')).toBeTruthy();
    expect(screen.getByText('Tank Dewar A · 3 canisters · 82 straws')).toBeTruthy();
    for (const index of [1, 2, 3]) expect(canisterChip(index)).toBeTruthy();
    // Preselection: canister 1 (the first used), not the empty canister 2.
    expect(canisterChip(1).props.accessibilityState).toMatchObject({ selected: true });
    expect(canisterChip(2).props.accessibilityState).toMatchObject({ selected: false });
    // Canister 1's batches are visible from the start.
    expect(screen.getByTestId('inventory-semen-map-batch-b1')).toBeTruthy();
    expect(screen.queryByTestId('inventory-semen-map-batch-b2')).toBeNull();

    await press('inventory-semen-canister-2');
    await waitFor(() => expect(canisterChip(2).props.accessibilityState).toMatchObject({ selected: true }));
    expect(screen.getByTestId('inventory-semen-map-batch-b2')).toBeTruthy();
    expect(screen.queryByTestId('inventory-semen-map-batch-b1')).toBeNull();
  });

  it('goblet cells: occupied states count straws in words; empty states say Empty (never colour alone)', async () => {
    await mountSheet(sheetProps());
    const used = screen.getByTestId('inventory-semen-goblet-1-1');
    expect(used.props.accessibilityLabel).toBe('Goblet 1: 40 straws');
    expect(within(used).getByText('40')).toBeTruthy();
    const empty = screen.getByTestId('inventory-semen-goblet-1-2');
    expect(empty.props.accessibilityLabel).toBe('Goblet 2: Empty');
    expect(within(empty).getByText('Empty')).toBeTruthy();
  });

  it('a batch whose goblet text is unresolvable stays LOOSE in its canister, not dropped', async () => {
    await mountSheet(sheetProps());
    await press('inventory-semen-canister-3');
    await waitFor(() => expect(canisterChip(3).props.accessibilityState).toMatchObject({ selected: true }));
    const row = screen.getByTestId('inventory-semen-map-batch-b3');
    expect(within(row).getByText('Loose Batch')).toBeTruthy();
    expect(within(row).getByText('In this canister — goblet "unknown" not recognised')).toBeTruthy();
  });

  it('unmapped section: out-of-range canisters are listed, never silently dropped', async () => {
    await mountSheet(sheetProps());
    const unmapped = screen.getByTestId('inventory-semen-map-unmapped');
    expect(within(unmapped).getByText('Not mapped (1)')).toBeTruthy();
    expect(within(unmapped).getByText('Orphan')).toBeTruthy();
    // Another tank's batch (b5) is NOT in this tank's map.
    expect(within(unmapped).queryByText('Other Tank')).toBeNull();
    expect(screen.queryByTestId('inventory-semen-map-batch-b5')).toBeNull();
  });

  it('loaded-batches caveat is always stated; Load-more appears only while the cursor has more and is wired', async () => {
    const onLoadMore = jest.fn<() => void>();
    const first = await mountSheet(sheetProps());
    // 4 batches belong to this tank (b5 is another tank's).
    expect(within(screen.getByTestId('inventory-semen-map-caveat')).getByText('Showing 4 loaded batches — load more to map the rest.')).toBeTruthy();
    expect(screen.queryByTestId('inventory-semen-map-load-more')).toBeNull();
    await first.unmount();

    const second = await mountSheet(sheetProps({ hasMoreBatches: true, onLoadMoreBatches: onLoadMore }));
    await press('inventory-semen-map-load-more');
    expect(onLoadMore).toHaveBeenCalledTimes(1);
    await second.unmount();

    await mountSheet(sheetProps({ hasMoreBatches: true, loadingMoreBatches: true, onLoadMoreBatches: onLoadMore }));
    const loading = screen.getByTestId('inventory-semen-map-load-more');
    expect(loading.props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('close: the Close button, the backdrop and Android back all call onClose', async () => {
    const onClose = jest.fn<() => void>();
    await mountSheet(sheetProps({ onClose }));
    await press('inventory-semen-map-close');
    expect(onClose).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId('sheet-backdrop', HIDDEN));
    await act(async () => {});
    expect(onClose).toHaveBeenCalledTimes(2);
    await fireEvent(sheet(), 'requestClose');
    await act(async () => {});
    expect(onClose).toHaveBeenCalledTimes(3);
  });
});

/* ------------------------------------------------------------------ screen wiring */

function makeHandler(): Handler {
  return (url, _body, method) => {
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions: ['*'] });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo-farm', role: 'OWNER' }]);
    if (method === 'GET' && /\/inventory\/semen\/tanks/.test(url)) return ok([tank]);
    if (method === 'GET' && /\/inventory\/semen\/batches/.test(url)) return page([batches[0]!]);
    if (method === 'GET') return ok([]);
    return ok({});
  };
}

describe('InventoryScreen semen storage map wiring', () => {
  it('the tank-card map affordance opens the sheet; Close (and only it) dismisses it', async () => {
    const h = syncHarness({ handler: makeHandler() });
    await mount(<h.Tree><ToastProvider><InventoryScreen /></ToastProvider></h.Tree>);
    await waitFor(() => expect(screen.getByTestId('screen-inventory')).toBeTruthy());
    await press('inventory-cat-semen');
    await waitFor(() => expect(screen.getByTestId('inventory-semen-tank-t1')).toBeTruthy());
    // The affordance is a separate sibling tap target from the card body (detail sheet).
    expect(screen.queryByTestId('inventory-semen-storage-sheet')).toBeNull();
    await press('inventory-semen-map-t1');
    await waitFor(() => expect(sheet()).toBeTruthy());
    expect(within(sheet()).getByText('Storage map')).toBeTruthy();
    // One declared canister used → chip 1 selected; the empty second canister says so in words.
    expect(canisterChip(1).props.accessibilityState).toMatchObject({ selected: true });
    expect(within(canisterChip(2)).getByText('Empty')).toBeTruthy();

    await press('inventory-semen-map-close');
    await waitFor(() => expect(screen.queryByTestId('inventory-semen-storage-sheet')).toBeNull());
  }, 30000);
});
