/**
 * NutritionFields grid layout (T-20261219-galib-04): DM, CP and ME share one row, the optional nutrients go two per
 * row, and at large system font scale the grid falls back to one column. Structure is asserted through the grid
 * rows' children, not pixels (layout itself is checked on the emulator).
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { EMPTY_NUTRITION } from './feed-equip-write-model.ts';
import { NutritionFields } from './NutritionFields.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(() => {
  restoreMount();
  jest.restoreAllMocks();
});

/** Cells per row of a grid: the grid's children are row Views, a row's children are its cells (incl. padding). */
function cellsPerRow(testID: string): number[] {
  const grid = screen.getByTestId(testID);
  return (grid.children as unknown as { children: unknown[] }[]).map((row) => row.children.length);
}

async function mountFields() {
  const h = syncHarness({ handler: () => ({ status: 200, json: { success: true, data: [] } }) });
  await mount(
    <h.Tree>
      <NutritionFields value={EMPTY_NUTRITION} onChange={() => {}} errors={{}} testIDPrefix="t" />
    </h.Tree>,
  );
}

describe('NutritionFields grid', () => {
  it('puts DM, CP and ME on one row with short labels and one legend line', async () => {
    await mountFields();
    expect(cellsPerRow('t-required-grid')).toEqual([3]);
    expect(screen.getByLabelText('DM (%)')).toBeTruthy();
    expect(screen.getByLabelText('CP (%)')).toBeTruthy();
    expect(screen.getByLabelText('ME (MJ/kg)')).toBeTruthy();
    expect(screen.getByText(/DM dry matter, CP crude protein/)).toBeTruthy();
    expect(screen.getByTestId('t-dmPct')).toBeTruthy();
    expect(screen.getByTestId('t-cpPct')).toBeTruthy();
    expect(screen.getByTestId('t-meMjPerKgDm')).toBeTruthy();
  });

  it('shows the optional nutrients two per row after More nutrients', async () => {
    await mountFields();
    expect(screen.queryByTestId('t-optional-grid')).toBeNull();
    await fireEvent.press(screen.getByTestId('t-more'));
    expect(cellsPerRow('t-optional-grid')).toEqual([2, 2, 2, 2, 2]); // ten optional nutrients
  });

  it('falls back to one column at 200% font scale with the full labels', async () => {
    const rn = jest.requireActual<typeof import('react-native')>('react-native');
    jest.spyOn(rn, 'useWindowDimensions').mockReturnValue({ width: 360, height: 800, scale: 2, fontScale: 2 });
    await mountFields();
    expect(cellsPerRow('t-required-grid')).toEqual([1, 1, 1]);
    expect(screen.getByLabelText('Dry matter, DM (%)')).toBeTruthy();
    expect(screen.queryByText(/DM dry matter, CP crude protein/)).toBeNull();
  });
});
