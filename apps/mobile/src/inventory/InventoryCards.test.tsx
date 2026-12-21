/**
 * Stock-card anatomy tests (T-20261208-galib-04, owner sample): the redesigned medicine/feed/
 * equipment list cards — tint tile + wrapping name + chip row + top-right stock badge (glyph +
 * word per status) + bottom meta row (amount, secondary fact, chevron) — and the rules that come
 * with them: no Received date on the LIST card, colour never alone, stable `inventory-*` testIDs,
 * whole card pressable via onOpen. Mounted directly (no fetch): rows are the PARSED shapes from
 * `inventory-model.ts`.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, within } from '@testing-library/react-native';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { EquipmentCard, FeedCard, MedicineCard } from './InventoryCards.tsx';
import type { EquipmentRow, FeedRow, MedicineRow } from './inventory-model.ts';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(restoreMount);

const HIDDEN = { hidden: true };

function medicineRow(overrides: Partial<MedicineRow> = {}): MedicineRow {
  return {
    id: 'med-1',
    name: 'Oxytetracycline',
    batchId: 'B-100',
    category: 'ANTIBIOTIC',
    type: 'INJECTABLE',
    unitId: 'unit_ml',
    unitSymbol: 'mL',
    currentStock: 12,
    costPerUnit: 25,
    lowStockThreshold: 20,
    purchaseDate: '2026-10-01T00:00:00.000Z',
    expiryDate: '2026-12-05T00:00:00.000Z',
    stockStatus: 'adequate',
    expiryStatus: 'ok',
    manufacturer: 'Acme Vet',
    milkWithdrawalDays: 3,
    meatWithdrawalDays: 30,
    notes: null,
    ...overrides,
  };
}

function feedRow(overrides: Partial<FeedRow> = {}): FeedRow {
  return {
    id: 'feed-1',
    name: 'Maize Grain',
    feedClass: 'CONCENTRATE',
    feedSubType: 'GRAIN',
    nutritionProfileId: 'np1',
    nutrition: null,
    defaultCostPerUnit: null,
    effectiveCostPerUnit: null,
    effectivePricePerKg: null,
    sourceConcentrationId: null,
    inStock: true,
    unitId: 'unit_kg',
    unitSymbol: 'kg',
    kgPerUnit: 1,
    currentStock: 400,
    costPerUnit: 32,
    lowStockThreshold: 100,
    moisturePct: null,
    purchaseDate: '2026-11-20T00:00:00.000Z',
    stockStatus: 'adequate',
    kgEquivalent: 400,
    supplier: 'Local hat',
    notes: null,
    batches: [{ id: 'lot-1', batchCode: null, currentStock: 400, costPerUnit: 32, purchaseDate: null }],
    ...overrides,
  };
}

function equipmentRow(overrides: Partial<EquipmentRow> = {}): EquipmentRow {
  return {
    id: 'eq-1',
    name: 'Chaff Cutter',
    assetId: 'AST-9',
    type: 'MACHINERY',
    unitId: null,
    unitSymbol: null,
    currentStock: 0,
    costPerUnit: 15000,
    lowStockThreshold: null,
    purchaseDate: '2026-01-10T00:00:00.000Z',
    stockStatus: 'out',
    notes: null,
    ...overrides,
  };
}

describe('MedicineCard (redesigned anatomy)', () => {
  it('tint + name + type/category chips + badge right + meta row with amount and expiry; tappable', async () => {
    const onOpen = jest.fn<(row: MedicineRow) => void>();
    await mount(<MedicineCard row={medicineRow()} onOpen={onOpen} />);
    const card = screen.getByTestId('inventory-medicine-med-1');
    expect(card.props.accessibilityRole).toBe('button');
    expect(within(card).getByText('Oxytetracycline')).toBeTruthy();
    expect(within(card).getByText('Injectable')).toBeTruthy(); // type chip
    expect(within(card).getByText('Antibiotic')).toBeTruthy(); // category chip
    expect(within(card).getByText('B-100')).toBeTruthy(); // batch chip (real data kept)
    expect(within(card).getByTestId('inventory-tint', HIDDEN)).toBeTruthy();
    // Badge top-right: word + glyph (colour never alone).
    expect(within(card).getByTestId('inventory-medicine-badge-med-1')).toBeTruthy();
    expect(within(card).getByText('In stock')).toBeTruthy();
    expect(within(card).getByTestId('glyph-check', HIDDEN)).toBeTruthy();
    // Meta row: amount (with unit) + "Exp: <date>" + chevron affordance.
    expect(within(card).getByTestId('inventory-medicine-stock-med-1')).toBeTruthy();
    expect(within(screen.getByTestId('inventory-medicine-stock-med-1')).getByText('12 mL')).toBeTruthy();
    expect(within(card).getByText('Exp: 5 Dec, 2026')).toBeTruthy();
    expect(within(card).getByTestId('glyph-chevronRight', HIDDEN)).toBeTruthy();
    // Owner rule: the Received date left the LIST card (detail sheet keeps it).
    expect(within(card).queryByText('Received')).toBeNull();
    expect(within(card).queryByText(/1 Oct, 2026/)).toBeNull();
    // a11y label carries name + amount + status word (colour-free redundancy).
    expect(card.props.accessibilityLabel).toBe('Oxytetracycline, 12 mL, In stock');
    fireEvent.press(card);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen.mock.calls[0]?.[0].id).toBe('med-1');
  });

  it('low stock: amber word + alert glyph; expiry status chip stays when expired', async () => {
    await mount(
      <MedicineCard row={medicineRow({ stockStatus: 'low', expiryStatus: 'expired', expiryDate: null })} onOpen={() => {}} />,
    );
    const card = screen.getByTestId('inventory-medicine-med-1');
    expect(within(card).getByText('Low stock')).toBeTruthy();
    expect(within(card).getByTestId('glyph-exclamation', HIDDEN)).toBeTruthy();
    expect(within(card).getByText('Expired')).toBeTruthy();
    // No expiry date → no "Exp:" note, only the amount in the meta row.
    expect(within(card).queryByText(/^Exp: /)).toBeNull();
  });

  it('out of stock: red word + x glyph; unit-less stock reads with no trailing separator', async () => {
    await mount(<MedicineCard row={medicineRow({ stockStatus: 'out', unitSymbol: '' })} onOpen={() => {}} />);
    const card = screen.getByTestId('inventory-medicine-med-1');
    expect(within(card).getByText('Out of stock')).toBeTruthy();
    expect(within(card).getByTestId('glyph-close', HIDDEN)).toBeTruthy();
    expect(within(screen.getByTestId('inventory-medicine-stock-med-1')).getByText('12')).toBeTruthy();
  });

  it('name never truncates: no numberOfLines on the title text', async () => {
    const long = 'অক্সিটেট্রাসাইক্লিন ইনজেকশন ২০০ মি.লি. বড় নামের ঔষধ';
    await mount(<MedicineCard row={medicineRow({ id: 'med-2', name: long })} onOpen={() => {}} />);
    const name = screen.getByText(long);
    expect((name.props as { numberOfLines?: number }).numberOfLines).toBeUndefined();
  });
});

describe('FeedCard (redesigned anatomy)', () => {
  it('class + sub-type + lots chips, badge, amount + supplier meta, press opens', async () => {
    const onOpen = jest.fn<(row: FeedRow) => void>();
    await mount(<FeedCard row={feedRow()} onOpen={onOpen} />);
    const card = screen.getByTestId('inventory-feed-feed-1');
    expect(within(card).getByText('Concentrate')).toBeTruthy(); // class chip
    expect(within(card).getByText('Grain')).toBeTruthy(); // sub-type chip
    expect(within(card).getByText('Lots: 1')).toBeTruthy(); // lot count kept
    expect(within(card).getByText('In stock')).toBeTruthy();
    expect(within(card).getByTestId('glyph-check', HIDDEN)).toBeTruthy();
    expect(within(screen.getByTestId('inventory-feed-stock-feed-1')).getByText('400 kg')).toBeTruthy();
    expect(within(card).getByText('Local hat')).toBeTruthy(); // supplier meta
    expect(within(card).queryByText('Received')).toBeNull();
    expect(card.props.accessibilityLabel).toBe('Maize Grain, 400 kg, In stock');
    fireEvent.press(card);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('no sub-type / no lots / no supplier: only what the data has is rendered', async () => {
    await mount(
      <FeedCard row={feedRow({ feedSubType: null, supplier: null, batches: [], stockStatus: 'low' })} onOpen={() => {}} />,
    );
    const card = screen.getByTestId('inventory-feed-feed-1');
    expect(within(card).getByText('Concentrate')).toBeTruthy();
    expect(within(card).queryByText(/^Lots: /)).toBeNull();
    expect(within(card).queryByText('Local hat')).toBeNull();
    expect(within(card).getByText('Low stock')).toBeTruthy();
    expect(within(card).getByTestId('glyph-exclamation', HIDDEN)).toBeTruthy();
  });

  it('unknown stock status renders no badge (never a neutral guess)', async () => {
    await mount(<FeedCard row={feedRow({ stockStatus: null })} onOpen={() => {}} />);
    const card = screen.getByTestId('inventory-feed-feed-1');
    expect(within(card).queryByTestId('inventory-feed-badge-feed-1')).toBeNull();
    expect(within(card).queryByText('In stock')).toBeNull();
  });
});

describe('EquipmentCard (redesigned anatomy)', () => {
  it('asset-id chip, out-of-stock badge with x glyph, amount + type meta, press opens', async () => {
    const onOpen = jest.fn<(row: EquipmentRow) => void>();
    await mount(<EquipmentCard row={equipmentRow()} onOpen={onOpen} />);
    const card = screen.getByTestId('inventory-equipment-eq-1');
    expect(within(card).getByText('AST-9')).toBeTruthy(); // asset chip
    expect(within(card).getByText('Out of stock')).toBeTruthy();
    expect(within(card).getByTestId('glyph-close', HIDDEN)).toBeTruthy();
    // No unit → "pcs" fallback stays.
    expect(within(screen.getByTestId('inventory-equipment-stock-eq-1')).getByText('0 pcs')).toBeTruthy();
    expect(within(card).getByText('Machinery')).toBeTruthy(); // type meta
    expect(within(card).queryByText('Received')).toBeNull();
    expect(card.props.accessibilityLabel).toBe('Chaff Cutter, 0 pcs, Out of stock');
    fireEvent.press(card);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('no asset id: chip row carries nothing fake; adequate badge uses the check glyph', async () => {
    await mount(<EquipmentCard row={equipmentRow({ id: 'eq-2', assetId: null, stockStatus: 'adequate', unitSymbol: 'টি' })} onOpen={() => {}} />);
    const card = screen.getByTestId('inventory-equipment-eq-2');
    expect(within(card).getByText('In stock')).toBeTruthy();
    expect(within(card).getByTestId('glyph-check', HIDDEN)).toBeTruthy();
    expect(within(screen.getByTestId('inventory-equipment-stock-eq-2')).getByText('0 টি')).toBeTruthy();
  });
});
