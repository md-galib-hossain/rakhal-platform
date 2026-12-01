import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { farmDayKey } from '@rakhal/domain';
import { mount, restoreMount } from '../../test-utils/mount.tsx';
import { syncHarness } from '../../test-utils/sync-harness.tsx';
import type { CattleDetail } from '../cattle-detail-model.ts';
import type { FinanceQueryParams } from '../useCattleDetail.ts';
import { MoneyTab } from './MoneyTab.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(restoreMount);

const mockDetail: CattleDetail = {
  id: 'c-001',
  tagNumber: 'BD-001',
  name: 'Rupa',
  breedName: 'Holstein Friesian',
  gender: 'female',
  animalCategory: 'cow',
  dateOfBirth: '2022-01-01',
  age: { years: 2, months: 10 },
  shedName: 'Shed A',
  herdStatus: 'lactating',
  productionStatus: 'milking',
  healthStatus: 'healthy',
  reproductiveStatus: null,
  motherLabel: null,
  fatherLabel: null,
  childrenCount: 0,
  avgDailyYield7d: 22,
  lastWeightKg: 420,
  aqrScore: 80,
  updatedAt: null,
  finance: {
    period: '2026-11',
    total_income: 18500,
    total_cost: 9200,
    net_profit: 9300,
    expense_breakdown: {
      feed: 6000,
      health: 1200,
      breeding: 1000,
      others: 1000,
    },
    income_breakdown: {
      milk_sales: 18500,
      calf_sales: 0,
    },
    monthly_chart: [],
  },
};

async function open(
  detail: CattleDetail = mockDetail,
  onChangeFinanceRange?: (params: FinanceQueryParams) => Promise<void> | void,
) {
  const h = syncHarness();
  await mount(
    <h.Tree>
      <MoneyTab detail={detail} onChangeFinanceRange={onChangeFinanceRange} />
    </h.Tree>,
  );
  await waitFor(() => expect(h.sync().ready).toBe(true));
}

describe('MoneyTab', () => {
  it('renders financial KPIs, breakdown cards, shortcut chips, and range trigger', async () => {
    await open();

    expect(screen.getByTestId('tab-money')).toBeTruthy();
    expect(screen.getByTestId('card-expense-breakdown')).toBeTruthy();
    expect(screen.getByTestId('card-income-breakdown')).toBeTruthy();
    expect(screen.getByTestId('money-date-picker-trigger')).toBeTruthy();
    expect(screen.getByText('This week')).toBeTruthy();
    expect(screen.getByText('This month')).toBeTruthy();
    expect(screen.getByText('This year')).toBeTruthy();
    expect(screen.getByText('All time')).toBeTruthy();
  });

  it('calls onChangeFinanceRange when tapping This year and All time chips', async () => {
    const onChangeFinanceRange = jest.fn<(params: FinanceQueryParams) => Promise<void>>().mockResolvedValue(undefined);
    await open(mockDetail, onChangeFinanceRange);

    const today = farmDayKey(Date.now());
    const yearStart = `${today.slice(0, 4)}-01-01`;

    await act(async () => {
      fireEvent.press(screen.getByTestId('money-preset-this_year'));
    });
    expect(onChangeFinanceRange).toHaveBeenCalledWith({ from: yearStart, to: today });

    await act(async () => {
      fireEvent.press(screen.getByTestId('money-preset-all_time'));
    });
    expect(onChangeFinanceRange).toHaveBeenCalledWith({ allTime: true });
    expect(screen.getByTestId('money-date-picker-trigger')).toHaveTextContent('All time');
  });

  it('opens DatePickerSheet in range mode and confirms a custom range', async () => {
    const onChangeFinanceRange = jest.fn<(params: FinanceQueryParams) => Promise<void>>().mockResolvedValue(undefined);
    await open(mockDetail, onChangeFinanceRange);

    const today = farmDayKey(Date.now());
    const ym = today.slice(0, 7);
    const customFrom = `${ym}-05`;
    const customTo = `${ym}-10`;

    fireEvent.press(screen.getByTestId('money-date-picker-trigger'));
    await waitFor(() => expect(screen.getByTestId('money-date-picker-sheet')).toBeTruthy());

    await act(async () => {
      fireEvent.press(screen.getByTestId(`day-${customFrom}`));
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId(`day-${customTo}`));
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('picker-apply'));
    });

    expect(onChangeFinanceRange).toHaveBeenCalledWith({ from: customFrom, to: customTo });
  });
});
