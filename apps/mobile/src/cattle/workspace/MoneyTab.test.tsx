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
    expect(screen.getByTestId('profitability-ratio-badge')).toBeTruthy();
    expect(screen.getByTestId('money-scope-footnote')).toBeTruthy();
    expect(screen.getByTestId('card-income-vs-expense')).toBeTruthy();
    expect(screen.getByTestId('paired-bar-income')).toBeTruthy();
    expect(screen.getByTestId('paired-bar-expense')).toBeTruthy();
    expect(screen.getByTestId('paired-bar-legend')).toBeTruthy();
    expect(screen.getByTestId('card-monthly-chart')).toBeTruthy();
    expect(screen.getByTestId('money-monthly-chart-empty')).toBeTruthy();
    expect(screen.getByTestId('card-expense-breakdown')).toBeTruthy();
    expect(screen.getByTestId('money-expense-donut')).toBeTruthy();
    expect(screen.getByTestId('card-income-breakdown')).toBeTruthy();
    expect(screen.getByTestId('money-income-donut')).toBeTruthy();
    expect(screen.getByTestId('money-date-picker-trigger')).toBeTruthy();
    expect(screen.getByText('This week')).toBeTruthy();
    expect(screen.getByText('This month')).toBeTruthy();
    expect(screen.getByText('This year')).toBeTruthy();
    expect(screen.getByText('All time')).toBeTruthy();
  });

  it('renders AreaLineChart with monthly data and supports interactive month selection', async () => {
    const detailWithChart: CattleDetail = {
      ...mockDetail,
      finance: {
        ...mockDetail.finance!,
        monthly_chart: [
          { month: '2026-10', income: 12000, cost: 8000 },
          { month: '2026-11', income: 18500, cost: 9200 },
          { month: '2026-12', income: 15000, cost: 7500 },
        ],
      },
    };
    await open(detailWithChart);

    expect(screen.getByTestId('money-monthly-chart')).toBeTruthy();
    expect(screen.queryByTestId('money-monthly-chart-empty')).toBeNull();
    expect(screen.getByText('Oct')).toBeTruthy();
    expect(screen.getByText('Nov')).toBeTruthy();
    expect(screen.getByText('Dec')).toBeTruthy();

    expect(screen.queryByTestId('money-monthly-chart-selected-pill')).toBeNull();

    await act(async () => {
      fireEvent.press(screen.getByTestId('money-monthly-chart-point-1'));
    });
    const pill = screen.getByTestId('money-monthly-chart-selected-pill');
    expect(pill).toHaveTextContent('Nov: Income ৳18,500 · Cost ৳9,200 · Net: +৳9,300');

    // Tapping the same point again clears selection
    await act(async () => {
      fireEvent.press(screen.getByTestId('money-monthly-chart-point-1'));
    });
    expect(screen.queryByTestId('money-monthly-chart-selected-pill')).toBeNull();
  });

  it('shows negative Net profit in AreaLineChart selected-pill when cost exceeds income', async () => {
    const detailWithLoss: CattleDetail = {
      ...mockDetail,
      finance: {
        ...mockDetail.finance!,
        monthly_chart: [{ month: '2026-10', income: 5000, cost: 7200 }],
      },
    };
    await open(detailWithLoss);

    await act(async () => {
      fireEvent.press(screen.getByTestId('money-monthly-chart-point-0'));
    });
    expect(screen.getByTestId('money-monthly-chart-selected-pill')).toHaveTextContent(
      'Oct: Income ৳5,000 · Cost ৳7,200 · Net: -৳2,200',
    );
  });

  it('computes Cost-Recovery Ratio safely (1.5x when both > 0, — when income or cost is 0)', async () => {
    const ratioDetail: CattleDetail = {
      ...mockDetail,
      finance: {
        ...mockDetail.finance!,
        total_income: 15000,
        total_cost: 10000,
        net_profit: 5000,
      },
    };
    await open(ratioDetail);
    expect(screen.getByTestId('profitability-ratio-badge')).toHaveTextContent(/1\.5x/);

    const zeroCostDetail: CattleDetail = {
      ...mockDetail,
      finance: {
        ...mockDetail.finance!,
        total_income: 15000,
        total_cost: 0,
        net_profit: 15000,
      },
    };
    await open(zeroCostDetail);
    expect(screen.getByTestId('profitability-ratio-badge')).toHaveTextContent(/—/);

    const zeroIncomeDetail: CattleDetail = {
      ...mockDetail,
      finance: {
        ...mockDetail.finance!,
        total_income: 0,
        total_cost: 8000,
        net_profit: -8000,
      },
    };
    await open(zeroIncomeDetail);
    expect(screen.getByTestId('profitability-ratio-badge')).toHaveTextContent(/—/);
  });

  it('renders shared-scale paired comparison bar with Income and Cost categories', async () => {
    await open();

    const legend = screen.getByTestId('paired-bar-legend');
    expect(legend).toHaveTextContent(/Milk Sales: ৳18,500/);
    expect(legend).toHaveTextContent(/Calf Sales: ৳0/);
    expect(legend).toHaveTextContent(/Feed: ৳6,000/);
    expect(legend).toHaveTextContent(/Health & Vet: ৳1,200/);
    expect(legend).toHaveTextContent(/Breeding \/ AI: ৳1,000/);
    expect(legend).toHaveTextContent(/Other expenses: ৳1,000/);
  });

  it('renders DonutChart breakdown legends and handles zero totals gracefully', async () => {
    await open();

    expect(screen.getByText('Feed')).toBeTruthy();
    expect(screen.getByText('Health & Vet')).toBeTruthy();
    expect(screen.getByText('Milk Sales')).toBeTruthy();
    expect(screen.getByText('65%')).toBeTruthy();
    expect(screen.getByText('100%')).toBeTruthy();

    const emptyDetail: CattleDetail = {
      ...mockDetail,
      finance: {
        period: '2026-11',
        total_income: 0,
        total_cost: 0,
        net_profit: 0,
        expense_breakdown: { feed: 0, health: 0, breeding: 0, others: 0 },
        income_breakdown: { milk_sales: 0, calf_sales: 0 },
        monthly_chart: [],
      },
    };
    await open(emptyDetail);

    expect(screen.getByTestId('money-expense-donut-empty')).toBeTruthy();
    expect(screen.getByTestId('money-income-donut-empty')).toBeTruthy();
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
