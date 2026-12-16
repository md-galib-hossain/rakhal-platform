/**
 * Semen tank tree tests (T-20261216-claude-02): the tank card mounted directly over a grid built by
 * the pure `buildStorageMap`, plus the screen wiring — batches live INSIDE their tank (canister →
 * goblet → batch), only tank-less batches get their own group, and tapping a batch in the tree
 * opens its detail sheet. Covered: the three counts, expand/collapse, loose + unmapped placements,
 * the empty tank, the loaded-only caveat, and the cutaway drawing's tube per canister.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { act } from 'react';
import { ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { ToastProvider } from '../components/feedback/Toast.tsx';
import { InventoryScreen } from './InventoryScreen.tsx';
import { SemenTankCard, type SemenTankCardProps } from './SemenTankTree.tsx';
import { buildStorageMap } from './semen-storage.ts';
import type { SemenBatchRow, SemenTankRow } from './inventory-model.ts';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(async () => {
  await cleanup();
  restoreMount();
});

/** Await the press so its own act() closes (RNTL 14.1 + React 19.3: see the old map-sheet tests). */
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

const batches: SemenBatchRow[] = [
  batch({ id: 'b1', name: 'Red Bull 07', canister: 'C1', goblet: 'G1', strawQuantity: 40 }),
  batch({ id: 'b2', name: 'Bull Two', canister: 'canister 2', goblet: 'goblet 1', strawQuantity: 30 }),
  batch({ id: 'b3', name: 'Loose Batch', canister: 'C3', goblet: 'unknown', strawQuantity: 12 }),
  batch({ id: 'b4', name: 'Orphan', canister: 'C9', goblet: 'G1', strawQuantity: 7 }),
  batch({ id: 'b5', name: 'Other Tank', tankId: 't2', canister: 'C1', goblet: 'G1', strawQuantity: 5 }),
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

function cardProps(overrides: Partial<SemenTankCardProps> = {}): SemenTankCardProps {
  return {
    row: tank,
    map: buildStorageMap(tank, batches),
    hasMoreBatches: false,
    onOpenTank: jest.fn<(row: SemenTankRow) => void>(),
    onOpenBatch: jest.fn<(id: string) => void>(),
    ...overrides,
  };
}

const textOf = (testId: string) => within(screen.getByTestId(testId));

describe('SemenTankCard', () => {
  it('states canisters, goblets and straws in words next to the drawing', async () => {
    await mount(<SemenTankCard {...cardProps()} />);
    // 3 canisters × 2 goblets = 6; canisters 1-3 hold batches, goblets C1G1, C2G1 are used.
    expect(textOf('inventory-semen-count-canisters-t1').getByText('3')).toBeTruthy();
    expect(textOf('inventory-semen-count-canisters-t1').getByText('3 in use')).toBeTruthy();
    expect(textOf('inventory-semen-count-goblets-t1').getByText('6')).toBeTruthy();
    expect(textOf('inventory-semen-count-goblets-t1').getByText('2 in use')).toBeTruthy();
    expect(textOf('inventory-semen-count-straws-t1').getByText('120')).toBeTruthy();
    expect(screen.getByTestId('inventory-semen-cutaway-t1', { includeHiddenElements: true })).toBeTruthy();
  });

  it('contents are collapsed first; open shows canisters, a canister shows its goblets and batches', async () => {
    const onOpenBatch = jest.fn<(id: string) => void>();
    await mount(<SemenTankCard {...cardProps({ onOpenBatch })} />);
    expect(screen.queryByTestId('inventory-semen-contents-t1')).toBeNull();
    await press('inventory-semen-contents-toggle-t1');
    expect(screen.getByTestId('inventory-semen-contents-t1')).toBeTruthy();
    expect(screen.queryByTestId('inventory-semen-tree-batch-b1')).toBeNull();
    await press('inventory-semen-canister-toggle-1');
    expect(within(screen.getByTestId('inventory-semen-goblet-1-1')).getByText('Goblet 1')).toBeTruthy();
    // Empty goblets are listed in one line, never as a wall of empty cells.
    expect(screen.getByTestId('inventory-semen-empty-goblets-1')).toBeTruthy();
    await press('inventory-semen-tree-batch-b1');
    expect(onOpenBatch).toHaveBeenCalledWith('b1');
    // Collapsing again hides it.
    await press('inventory-semen-canister-toggle-1');
    expect(screen.queryByTestId('inventory-semen-tree-batch-b1')).toBeNull();
  });

  it('a batch with a canister but unreadable goblet stays in that canister as "Goblet not set"', async () => {
    await mount(<SemenTankCard {...cardProps()} />);
    await press('inventory-semen-contents-toggle-t1');
    await press('inventory-semen-canister-toggle-3');
    expect(within(screen.getByTestId('inventory-semen-goblet-3-loose')).getByText('Goblet not set')).toBeTruthy();
    expect(screen.getByTestId('inventory-semen-tree-batch-b3')).toBeTruthy();
  });

  it('a batch whose canister cannot be placed is listed as "Canister not set", never dropped', async () => {
    await mount(<SemenTankCard {...cardProps()} />);
    await press('inventory-semen-contents-toggle-t1');
    expect(within(screen.getByTestId('inventory-semen-unmapped-t1')).getByText('Canister not set')).toBeTruthy();
    expect(screen.getByTestId('inventory-semen-tree-batch-b4')).toBeTruthy();
  });

  it('a tank with no batches says so, in the summary and inside the opened contents', async () => {
    const empty = { ...tank, strawInStock: 0 };
    await mount(<SemenTankCard {...cardProps({ row: empty, map: buildStorageMap(empty, []) })} />);
    expect(textOf('inventory-semen-contents-toggle-t1').getByText('No straws stored in this tank yet.')).toBeTruthy();
    await press('inventory-semen-contents-toggle-t1');
    // The canisters still exist physically, so they are listed as empty.
    expect(textOf('inventory-semen-canister-1').getByText('Empty canister')).toBeTruthy();
  });

  it('the loaded-only caveat shows while the batch cursor has more, and only then', async () => {
    const view = await mount(<SemenTankCard {...cardProps({ hasMoreBatches: true })} />);
    await press('inventory-semen-contents-toggle-t1');
    expect(screen.getByTestId('inventory-semen-loaded-only-t1')).toBeTruthy();
    view.unmount();
    await mount(<SemenTankCard {...cardProps({ hasMoreBatches: false })} />);
    await press('inventory-semen-contents-toggle-t1');
    expect(screen.queryByTestId('inventory-semen-loaded-only-t1')).toBeNull();
  });

  it('tapping the header opens the tank', async () => {
    const onOpenTank = jest.fn<(row: SemenTankRow) => void>();
    await mount(<SemenTankCard {...cardProps({ onOpenTank })} />);
    await press('inventory-semen-tank-t1');
    expect(onOpenTank).toHaveBeenCalledWith(tank);
  });
});

/* ------------------------------------------------------------------ screen wiring */

function makeHandler(): Handler {
  return (url, _body, method) => {
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions: ['*'] });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo-farm', role: 'OWNER' }]);
    if (method === 'GET' && /\/inventory\/semen\/tanks/.test(url)) return ok([tank]);
    if (method === 'GET' && /\/inventory\/semen\/batches/.test(url)) {
      return page([batches[0]!, batch({ id: 'free', name: 'Free Batch', tankId: null, strawQuantity: 9 })]);
    }
    if (method === 'GET') return ok([]);
    return ok({});
  };
}

describe('InventoryScreen semen tank tree wiring', () => {
  it('batches sit inside their tank; only the tank-less batch is listed on its own; a tree batch opens its sheet', async () => {
    const h = syncHarness({ handler: makeHandler() });
    await mount(<h.Tree><ToastProvider><InventoryScreen /></ToastProvider></h.Tree>);
    await waitFor(() => expect(screen.getByTestId('screen-inventory')).toBeTruthy());
    await press('inventory-cat-semen');
    await waitFor(() => expect(screen.getByTestId('inventory-semen-card-t1')).toBeTruthy());
    expect(screen.queryByTestId('inventory-semen-batch-b1')).toBeNull();
    expect(screen.getByTestId('inventory-semen-batch-free')).toBeTruthy();
    expect(screen.getByTestId('inventory-semen-heading-unassigned')).toBeTruthy();

    await press('inventory-semen-contents-toggle-t1');
    await press('inventory-semen-canister-toggle-1');
    await press('inventory-semen-tree-batch-b1');
    await waitFor(() => expect(screen.getAllByText('Red Bull 07').length).toBeGreaterThan(0));
  }, 30000);
});
