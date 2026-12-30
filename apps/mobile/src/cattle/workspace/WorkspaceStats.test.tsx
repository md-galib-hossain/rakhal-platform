import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, screen, within } from '@testing-library/react-native';
import { mount, restoreMount } from '../../test-utils/mount.tsx';
import { syncHarness } from '../../test-utils/sync-harness.tsx';
import { addDaysIso, todayIso, type CattleDetail } from '../cattle-detail-model.ts';
import { WorkspaceStats } from './WorkspaceStats.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(() => {
  cleanup();
  restoreMount();
});

function makeDetail(overrides: Partial<CattleDetail> = {}): CattleDetail {
  return {
    id: 'c-1',
    tagNumber: 'BD-101',
    name: 'Lakshmi',
    breedName: 'Sahiwal',
    gender: 'FEMALE',
    animalCategory: 'COW',
    dateOfBirth: '2021-05-10',
    age: { years: 5, months: 6 },
    shedName: 'Shed A',
    herdStatus: 'ACTIVE',
    productionStatus: 'MILKING',
    healthStatus: 'HEALTHY',
    reproductiveStatus: 'INSEMINATED',
    motherLabel: null,
    fatherLabel: null,
    childrenCount: 2,
    avgDailyYield7d: 6.9,
    lastWeightKg: 420,
    aqrScore: 85,
    updatedAt: null,
    dim: 80,
    ...overrides,
  };
}

describe('WorkspaceStats LAST MILK KPI', () => {
  it('displays the latest milk record total_l instead of avgDailyYield7d', async () => {
    const today = todayIso();
    const h = syncHarness();
    const detail = makeDetail({
      avgDailyYield7d: 6.9,
      overview: {
        aqr_score: 85,
        avg_daily_yield_7d: 6.9,
        last_weight_kg: 420,
        recent_milk_records: [
          { date: addDaysIso(today, -1), morning_l: 5, noon_l: 0, evening_l: 4, night_l: 0, total_l: 9 },
          { date: today, morning_l: 7.5, noon_l: 0, evening_l: 5, night_l: 0, total_l: 12.5 },
        ],
        weight_history: [],
        bcs_records: [],
      },
    });

    await mount(
      <h.Tree>
        <WorkspaceStats detail={detail} />
      </h.Tree>,
    );

    const milkCell = screen.getByTestId('stat-cell-milk');
    expect(within(milkCell).getByText('12.5 L')).toBeTruthy();
    expect(within(milkCell).queryByText('6.9 L')).toBeNull();
  });

  it('picks the record with the latest date even when recent_milk_records is unsorted', async () => {
    const today = todayIso();
    const h = syncHarness();
    const detail = makeDetail({
      avgDailyYield7d: 6.9,
      overview: {
        aqr_score: 85,
        avg_daily_yield_7d: 6.9,
        last_weight_kg: 420,
        recent_milk_records: [
          { date: today, morning_l: 7.5, noon_l: 0, evening_l: 5, night_l: 0, total_l: 12.5 },
          { date: addDaysIso(today, -2), morning_l: 4, noon_l: 0, evening_l: 4, night_l: 0, total_l: 8 },
        ],
        weight_history: [],
        bcs_records: [],
      },
    });

    await mount(
      <h.Tree>
        <WorkspaceStats detail={detail} />
      </h.Tree>,
    );

    const milkCell = screen.getByTestId('stat-cell-milk');
    expect(within(milkCell).getByText('12.5 L')).toBeTruthy();
  });

  it('falls back to avgDailyYield7d when recent_milk_records is empty', async () => {
    const h = syncHarness();
    const detail = makeDetail({
      avgDailyYield7d: 6.9,
      overview: {
        aqr_score: 85,
        avg_daily_yield_7d: 6.9,
        last_weight_kg: 420,
        recent_milk_records: [],
        weight_history: [],
        bcs_records: [],
      },
    });

    await mount(
      <h.Tree>
        <WorkspaceStats detail={detail} />
      </h.Tree>,
    );

    const milkCell = screen.getByTestId('stat-cell-milk');
    expect(within(milkCell).getByText('6.9 L')).toBeTruthy();
    expect(within(milkCell).getByText('7-day average')).toBeTruthy();
    // 420 kg has no dated history: no "Not recorded" under a number.
    expect(within(screen.getByTestId('stat-cell-weight')).queryByText('Not recorded')).toBeNull();
  });

  it('treats a zero average with no records as not recorded', async () => {
    const h = syncHarness();

    await mount(
      <h.Tree>
        <WorkspaceStats detail={makeDetail({ avgDailyYield7d: 0 })} />
      </h.Tree>,
    );

    const milkCell = screen.getByTestId('stat-cell-milk');
    expect(within(milkCell).getByText('—')).toBeTruthy();
    expect(within(milkCell).getByText('Not recorded')).toBeTruthy();
  });

  it('displays em-dash when neither recent_milk_records nor avgDailyYield7d is present', async () => {
    const h = syncHarness();
    const detail = makeDetail({
      avgDailyYield7d: null,
      overview: {
        aqr_score: 85,
        avg_daily_yield_7d: null,
        last_weight_kg: 420,
        recent_milk_records: [],
        weight_history: [],
        bcs_records: [],
      },
    });

    await mount(
      <h.Tree>
        <WorkspaceStats detail={detail} />
      </h.Tree>,
    );

    const milkCell = screen.getByTestId('stat-cell-milk');
    expect(within(milkCell).getByText('—')).toBeTruthy();
  });
});

describe('WorkspaceStats age', () => {
  it('shows months only for an animal under a year', async () => {
    const h = syncHarness();
    const detail = makeDetail({ animalCategory: 'CALF', productionStatus: null, age: { years: 0, months: 4 }, dim: null });

    await mount(
      <h.Tree>
        <WorkspaceStats detail={detail} />
      </h.Tree>,
    );

    const ageCell = screen.getByTestId('stat-cell-age');
    expect(within(ageCell).getByText('4 mo')).toBeTruthy();
  });
});
