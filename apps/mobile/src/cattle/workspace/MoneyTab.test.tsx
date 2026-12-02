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
    expect(screen.queryByTestId('card-income-vs-expense')).toBeNull();
    expect(screen.getByTestId('card-net-profit-chart')).toBeTruthy();
    expect(screen.getByTestId('money-net-profit-chart-empty')).toBeTruthy();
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
    expect(screen.getAllByText('Oct').length).toBe(2);
    expect(screen.getAllByText('Nov').length).toBe(2);
    expect(screen.getAllByText('Dec').length).toBe(2);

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

  it('renders DivergingProfitChart with header pills, positive/negative/break-even states, and tap-to-inspect pill', async () => {
    const detailWithMixedMonths: CattleDetail = {
      ...mockDetail,
      finance: {
        ...mockDetail.finance!,
        monthly_chart: [
          { month: '2026-09', income: 18500, cost: 9200 }, // +9300 (50% margin)
          { month: '2026-10', income: 5000, cost: 7200 }, // -2200 (-44% margin)
          { month: '2026-11', income: 4000, cost: 4000 }, // 0 break-even (0% margin)
          { month: '2026-12', income: 0, cost: 3000 }, // -3000 (— margin)
        ],
      },
    };
    await open(detailWithMixedMonths);

    expect(screen.getByTestId('money-net-profit-chart')).toBeTruthy();
    expect(screen.queryByTestId('money-net-profit-chart-empty')).toBeNull();
    expect(screen.getByTestId('net-profit-profitable-pill')).toHaveTextContent('1/4 mo profitable');
    expect(screen.getByTestId('net-profit-total-pill')).toHaveTextContent('6m Net: +৳4,100');

    expect(screen.queryByTestId('money-net-profit-chart-selected-pill')).toBeNull();

    // Tap positive month (Sep)
    await act(async () => {
      fireEvent.press(screen.getByTestId('money-net-profit-chart-bar-0'));
    });
    const posPill = screen.getByTestId('money-net-profit-chart-selected-pill');
    expect(posPill).toHaveTextContent(/Sep · Net \+৳9,300 · Margin 50%/);
    expect(posPill).toHaveTextContent(/Income ৳18,500 · Cost ৳9,200/);

    // Tap negative month (Oct)
    await act(async () => {
      fireEvent.press(screen.getByTestId('money-net-profit-chart-bar-1'));
    });
    const negPill = screen.getByTestId('money-net-profit-chart-selected-pill');
    expect(negPill).toHaveTextContent(/Oct · Net -৳2,200 · Margin -44%/);
    expect(negPill).toHaveTextContent(/Income ৳5,000 · Cost ৳7,200/);

    // Tap break-even month (Nov)
    await act(async () => {
      fireEvent.press(screen.getByTestId('money-net-profit-chart-bar-2'));
    });
    const evenPill = screen.getByTestId('money-net-profit-chart-selected-pill');
    expect(evenPill).toHaveTextContent(/Nov · Net ৳0 · Margin 0%/);
    expect(evenPill).toHaveTextContent(/Income ৳4,000 · Cost ৳4,000/);

    // Tap zero-income month (Dec) -> Margin —
    await act(async () => {
      fireEvent.press(screen.getByTestId('money-net-profit-chart-bar-3'));
    });
    const zeroIncomePill = screen.getByTestId('money-net-profit-chart-selected-pill');
    expect(zeroIncomePill).toHaveTextContent(/Dec · Net -৳3,000 · Margin —/);
    expect(zeroIncomePill).toHaveTextContent(/Income ৳0 · Cost ৳3,000/);

    // Tapping same bar again clears selection
    await act(async () => {
      fireEvent.press(screen.getByTestId('money-net-profit-chart-bar-3'));
    });
    expect(screen.queryByTestId('money-net-profit-chart-selected-pill')).toBeNull();
  });

  it('renders DivergingProfitChart empty state when all monthly points have zero income and cost', async () => {
    const detailWithAllZeroMonths: CattleDetail = {
      ...mockDetail,
      finance: {
        ...mockDetail.finance!,
        monthly_chart: [
          { month: '2026-10', income: 0, cost: 0 },
          { month: '2026-11', income: 0, cost: 0 },
        ],
      },
    };
    await open(detailWithAllZeroMonths);

    expect(screen.getByTestId('money-net-profit-chart-empty')).toBeTruthy();
    expect(screen.getByTestId('net-profit-profitable-pill')).toHaveTextContent('0/2 mo profitable');
    expect(screen.getByTestId('net-profit-total-pill')).toHaveTextContent('6m Net: ৳0');
  });

  it('shows negative 6m Net header pill when total 6-month net is negative', async () => {
    const detailWithNetLoss: CattleDetail = {
      ...mockDetail,
      finance: {
        ...mockDetail.finance!,
        monthly_chart: [
          { month: '2026-10', income: 2000, cost: 5000 },
          { month: '2026-11', income: 1000, cost: 3000 },
        ],
      },
    };
    await open(detailWithNetLoss);

    expect(screen.getByTestId('net-profit-profitable-pill')).toHaveTextContent('0/2 mo profitable');
    expect(screen.getByTestId('net-profit-total-pill')).toHaveTextContent('6m Net: -৳5,000');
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
