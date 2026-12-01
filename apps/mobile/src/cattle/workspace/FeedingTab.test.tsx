import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { ok, sessionReply, type Handler } from '../../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../../test-utils/mount.tsx';
import { syncHarness } from '../../test-utils/sync-harness.tsx';
import type { CattleDetail, FeedRequirementProfile } from '../cattle-detail-model.ts';
import { FeedingTab } from './FeedingTab.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
});

afterEach(() => {
  cleanup();
  restoreMount();
});

const calculatedProfile: FeedRequirementProfile = {
  dm_kg: 15,
  me_mj: 150,
  ne_mcal: 24,
  energy_density_mj_per_kg_dm: 10,
  cp_kg: 2.25,
  cp_pct_of_dm: 15,
  rdp_pct: 64,
  rup_pct: 36,
  ndf_kg: 4.5,
  ndf_max_kg: 5.5,
  adf_kg: 3.1,
  fat_kg: 0.6,
  tdn_kg: 10.2,
  calcium_kg: 0.09,
  phosphorus_kg: 0.05,
  ca_p_ratio_target: 1.8,
  breakdown: {
    dm: { lactation: 12, pregnancy: 1, heiferGrowth: 0, bcsAdjustment: 2 },
    me: { maintenance: 50, milk: 90, pregnancy: 10, heiferGrowth: 0 },
    cp: { maintenance: 0.6, milk: 1.45, pregnancy: 0.2, heiferGrowth: 0 },
  },
};

function makeDetail(overrides: Partial<CattleDetail> = {}): CattleDetail {
  return {
    id: 'c-1',
    tagNumber: 'BD-101',
    name: 'Lakshmi',
    breedName: 'Holstein Friesian',
    gender: 'FEMALE',
    animalCategory: 'COW',
    dateOfBirth: '2022-01-01',
    age: { years: 4, months: 0 },
    shedName: 'Shed A',
    herdStatus: 'ACTIVE',
    productionStatus: 'MILKING',
    healthStatus: 'HEALTHY',
    reproductiveStatus: 'OPEN',
    motherLabel: null,
    fatherLabel: null,
    childrenCount: 1,
    avgDailyYield7d: 18,
    lastWeightKg: 480,
    aqrScore: 84,
    updatedAt: null,
    feedRequirement: calculatedProfile,
    feedRequirementDetail: {
      active: null,
      resolved: {
        cattle_id: 'c-1',
        source: 'CALCULATED',
        inputs: { weight_kg: 480 },
        requirements: calculatedProfile,
        dynamic_requirements: null,
        manual: null,
      },
      calculated: calculatedProfile,
      last: null,
    },
    feedProgram: {
      assignment_id: 'a-1',
      plan_id: 'p-1',
      plan_name: 'Early Lactation Plan',
      kind: 'CUSTOM',
      via: 'GROUP',
      group_id: 'g-1',
      conflict: true,
      lines: [
        { line_id: 'l-1', line_type: 'INGREDIENT', name: 'Napier Grass', kg_per_day: 25, stock_ok: true },
        { line_id: 'l-2', line_type: 'CONCENTRATE', name: 'Dairy Mix', kg_per_day: 6.5, stock_ok: false },
      ],
    },
    resolvedRation: {
      match_level: 'INDIVIDUAL',
      concentration: { id: 'conc-1', name: 'High Yield TMR', total_cost_tk: 420.5 },
    },
    dmiComparison: {
      expected_dmi_kg: 15.2,
      actual_dmi_kg: 13.1,
      delta_pct: -13.8,
      match_level: 'HERD',
    },
    ...overrides,
  };
}

function makeHandler(
  permissions: string[],
  extra?: Handler,
): Handler {
  return (url, body, method) => {
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Green Valley', slug: 'gv', role: 'OWNER' }]);
    if (extra) return extra(url, body, method);
    return ok({});
  };
}

describe('FeedingTab', () => {
  it('renders all 5 nutrition sections, program, ration, DMI, breakdown, and lazy history', async () => {
    const h = syncHarness({
      handler: makeHandler(['cattle.read', 'feed.read', 'feed.update'], (url, _body, method) => {
        if (method === 'GET' && url.includes('/feed/cattle/c-1/requirement-overrides')) {
          return ok({
            items: [
              {
                id: 'ov-old',
                cattle_id: 'c-1',
                dm_kg: 14,
                cp_kg: 2.0,
                me_mj: 140,
                effective_from: '2026-10-01T00:00:00.000Z',
                effective_to: '2026-10-15T00:00:00.000Z',
                end_reason: 'TURNED_OFF',
                note: 'Old test',
                set_by_name: 'Karim',
                dynamic_snapshot: { dm_kg: 14, cp_kg: 2, me_mj: 140, animal_type: 'LACTATING' },
              },
            ],
          });
        }
        return ok([]);
      }),
    });

    await mount(
      <h.Tree>
        <FeedingTab detail={makeDetail()} />
      </h.Tree>,
    );
    await waitFor(() => expect(h.sync().ready).toBe(true));

    expect(screen.getByTestId('tab-feeding')).toBeTruthy();
    expect(screen.queryByTestId('badge-requirement-mode')).toBeNull();
    expect(screen.getByTestId('banner-calculated-status')).toBeTruthy();
    expect(screen.getByTestId('hero-nutrition-summary')).toBeTruthy();
    expect(screen.getByTestId('hero-tile-dm')).toBeTruthy();
    expect(screen.getByTestId('hero-tile-cp')).toBeTruthy();
    expect(screen.getByTestId('hero-tile-me')).toBeTruthy();

    // Full 16-nutrient profile is collapsed by default and expands on toggle
    expect(screen.queryByTestId('section-nutrition-intake')).toBeNull();
    await fireEvent.press(screen.getByTestId('btn-toggle-full-profile'));
    await waitFor(() => expect(screen.getByTestId('section-nutrition-intake')).toBeTruthy());
    expect(screen.getByTestId('section-nutrition-protein')).toBeTruthy();
    expect(screen.getByTestId('section-nutrition-fibre')).toBeTruthy();
    expect(screen.getByTestId('section-nutrition-digestible')).toBeTruthy();
    expect(screen.getByTestId('section-nutrition-minerals')).toBeTruthy();

    // Expand breakdown
    await fireEvent.press(screen.getByTestId('btn-toggle-breakdown'));
    await waitFor(() => expect(screen.getByTestId('section-breakdown-details')).toBeTruthy());

    // Expand override history (lazy fetch)
    await fireEvent.press(screen.getByTestId('btn-toggle-history'));
    await waitFor(() => expect(screen.getByText('Old test')).toBeTruthy());

    // Feeding program
    expect(screen.getByText('Early Lactation Plan')).toBeTruthy();
    expect(screen.getByText('Napier Grass')).toBeTruthy();
    expect(screen.getByText(/No stock/)).toBeTruthy();

    // Assigned ration
    expect(screen.getByText('High Yield TMR')).toBeTruthy();
    expect(screen.getByText('৳420.50/day')).toBeTruthy();

    // DMI
    expect(screen.getByTestId('tile-dmi-expected')).toBeTruthy();
    expect(screen.getByTestId('tile-dmi-actual')).toBeTruthy();
    expect(screen.getByText('-14%')).toBeTruthy();
  });

  it('toggling Manual ON opens inline override editor (no modal) and submits PUT', async () => {
    let putBody: unknown = null;
    const onRefreshFeeding = jest.fn();

    const h = syncHarness({
      handler: makeHandler(['cattle.read', 'feed.read', 'feed.update'], (url, body, method) => {
        if (method === 'PUT' && url.endsWith('/feed/cattle/c-1/requirement-override')) {
          putBody = body;
          return ok({ active: {}, resolved: {}, warnings: [] });
        }
        return ok({});
      }),
    });

    await mount(
      <h.Tree>
        <FeedingTab detail={makeDetail()} onRefreshFeeding={onRefreshFeeding} />
      </h.Tree>,
    );
    await waitFor(() => expect(h.sync().ready).toBe(true));

    await fireEvent(screen.getByTestId('manual-override-switch'), 'valueChange', true);
    await waitFor(() => expect(screen.getByTestId('inline-override-editor')).toBeTruthy());
    expect(screen.queryByTestId('requirement-override-sheet')).toBeNull();
    expect(screen.getByTestId('override-input-dmKg')).toBeTruthy();
    expect(screen.getByTestId('override-input-cpKg')).toBeTruthy();
    expect(screen.getByTestId('override-input-meMj')).toBeTruthy();

    // Cancel closes inline editor without saving
    await fireEvent.press(screen.getByTestId('override-cancel-btn'));
    await waitFor(() => expect(screen.queryByTestId('inline-override-editor')).toBeNull());

    // Re-open, expand more nutrients, edit DM + note, and save
    await fireEvent(screen.getByTestId('manual-override-switch'), 'valueChange', true);
    await waitFor(() => expect(screen.getByTestId('inline-override-editor')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('btn-toggle-more-nutrients'));
    await waitFor(() => expect(screen.getByTestId('override-input-ndfKg')).toBeTruthy());

    await fireEvent.changeText(screen.getByTestId('override-input-dmKg'), '16');
    await fireEvent.changeText(screen.getByTestId('override-input-note'), 'Dry period');
    await fireEvent.press(screen.getByTestId('override-save-btn'));

    await waitFor(() => expect(onRefreshFeeding).toHaveBeenCalledTimes(1));
    expect(putBody).toMatchObject({ dmKg: 16, note: 'Dry period' });
  });

  it('renders Manual mode banner and toggling Manual OFF confirms DELETE', async () => {
    let deleteCalled = false;
    const onRefreshFeeding = jest.fn();

    const h = syncHarness({
      handler: makeHandler(['cattle.read', 'feed.read', 'feed.update'], (url, _body, method) => {
        if (method === 'DELETE' && url.endsWith('/feed/cattle/c-1/requirement-override')) {
          deleteCalled = true;
          return ok({ active: null, resolved: {} });
        }
        return ok({});
      }),
    });

    const manualDetail = makeDetail({
      feedRequirementDetail: {
        active: {
          id: 'ov-1',
          cattle_id: 'c-1',
          dm_kg: 16.5,
          cp_kg: 2.5,
          me_mj: 165,
          ndf_kg: 4.8,
          ndf_max_kg: 5.8,
          adf_kg: 3.2,
          fat_kg: 0.65,
          tdn_kg: 10.5,
          calcium_kg: 0.1,
          phosphorus_kg: 0.05,
          rdp_pct: 65,
          rup_pct: 35,
          note: 'Custom ration',
          dynamic_snapshot: { dm_kg: 15, cp_kg: 2.25, me_mj: 150, animal_type: 'LACTATING' },
          effective_from: '2026-11-20T00:00:00.000Z',
          effective_to: null,
          end_reason: null,
          set_by: 'u-1',
          set_by_name: 'Karim',
          ended_by: null,
          ended_by_name: null,
        },
        resolved: {
          cattle_id: 'c-1',
          source: 'MANUAL',
          inputs: { weight_kg: 480 },
          requirements: { ...calculatedProfile, dm_kg: 16.5, cp_kg: 2.5, me_mj: 165 },
          dynamic_requirements: calculatedProfile,
          manual: {
            override_id: 'ov-1',
            set_at: '2026-11-20T00:00:00.000Z',
            set_by: 'u-1',
            note: 'Custom ration',
            stale: true,
            drift: { dm_pct: 12, cp_pct: 8, me_pct: 5 },
            animal_type_changed: false,
          },
        },
        calculated: calculatedProfile,
        last: null,
      },
    });

    await mount(
      <h.Tree>
        <FeedingTab detail={manualDetail} onRefreshFeeding={onRefreshFeeding} />
      </h.Tree>,
    );
    await waitFor(() => expect(h.sync().ready).toBe(true));

    expect(screen.getByTestId('banner-manual-status')).toBeTruthy();
    expect(screen.getByTestId('banner-stale-warning')).toBeTruthy();
    expect(screen.getByText('Note: Custom ration')).toBeTruthy();

    await fireEvent(screen.getByTestId('manual-override-switch'), 'valueChange', false);
    await waitFor(() => expect(screen.getByTestId('confirm-sheet')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('confirm-sheet-confirm'));
    await waitFor(() => expect(deleteCalled).toBe(true));
    expect(onRefreshFeeding).toHaveBeenCalledTimes(1);
  });

  it('renders clean empty states when program, ration, and DMI are absent', async () => {
    const h = syncHarness({ handler: makeHandler(['cattle.read', 'feed.read']) });
    await mount(
      <h.Tree>
        <FeedingTab
          detail={makeDetail({
            feedProgram: null,
            resolvedRation: null,
            dmiComparison: null,
          })}
        />
      </h.Tree>,
    );
    await waitFor(() => expect(h.sync().ready).toBe(true));

    expect(screen.getByText('No feeding program assigned')).toBeTruthy();
    expect(screen.getByText('No active ration assigned')).toBeTruthy();
    expect(screen.getByText('No DMI data recorded yet')).toBeTruthy();
    expect(screen.queryByTestId('manual-override-switch')).toBeNull();
    expect(screen.getByTestId('card-feed-intake-trend')).toBeTruthy();
    expect(screen.getByTestId('feed-intake-trend-chart-empty')).toBeTruthy();
  });

  it('renders 7-day feed intake trend with DM/As-Fed toggle, null-safe gaps, and optional + Milk (L) comparison', async () => {
    const h = syncHarness({ handler: makeHandler(['cattle.read', 'feed.read']) });
    const detail = makeDetail({
      overview: {
        aqr_score: 84,
        avg_daily_yield_7d: 18,
        last_weight_kg: 480,
        recent_milk_records: [
          { date: '2026-11-25', morning_l: 9, noon_l: 0, evening_l: 8, night_l: 0, total_l: 17 },
          { date: '2026-11-27', morning_l: 10, noon_l: 0, evening_l: 9, night_l: 0, total_l: 19 },
        ],
        weight_history: [],
        bcs_records: [],
      },
      feedIntakeTrend: {
        cattleId: 'c-1',
        days: 7,
        expectedDmKg: 14.5,
        points: [
          { date: '2026-11-25', offeredKg: 26, refusalKg: 2, netAsFedKg: 24, actualDmKg: 12.6, isLogged: true },
          { date: '2026-11-26', offeredKg: null, refusalKg: null, netAsFedKg: null, actualDmKg: null, isLogged: false },
          { date: '2026-11-27', offeredKg: 29, refusalKg: 1, netAsFedKg: 28, actualDmKg: 14.1, isLogged: true },
        ],
      },
    });

    await mount(
      <h.Tree>
        <FeedingTab detail={detail} />
      </h.Tree>,
    );
    await waitFor(() => expect(h.sync().ready).toBe(true));

    expect(screen.getByTestId('card-feed-intake-trend')).toBeTruthy();
    expect(screen.getByTestId('feed-intake-trend-chart')).toBeTruthy();
    expect(screen.getByText('Net offered (DM)')).toBeTruthy();
    expect(screen.getByTestId('feed-intake-trend-chart-expected-line')).toBeTruthy();

    // Continuous smooth area + spline bridges across the unlogged gap day (no chopped islands)
    expect(screen.getAllByTestId('feed-intake-trend-chart-area')).toHaveLength(1);
    expect(screen.getAllByTestId('feed-intake-trend-chart-line')).toHaveLength(1);

    // Null-safe gap: index 1 is unlogged so muted baseline ring rendered; index 0 and 2 have logged dots
    expect(screen.getByTestId('feed-intake-trend-chart-dot-0')).toBeTruthy();
    expect(screen.queryByTestId('feed-intake-trend-chart-dot-1')).toBeNull();
    expect(screen.getByTestId('feed-intake-trend-chart-unlogged-1')).toBeTruthy();
    expect(screen.getByTestId('feed-intake-trend-chart-dot-2')).toBeTruthy();

    // Tapping unlogged day shows Not logged (—), never 0
    await fireEvent.press(screen.getByTestId('feed-intake-trend-chart-point-1'));
    expect(screen.getByTestId('feed-intake-trend-chart-selected-pill')).toBeTruthy();
    expect(screen.getByText(/Not logged \(—\)/)).toBeTruthy();

    // Switch to As-Fed (kg)
    await fireEvent.press(screen.getByTestId('feed-intake-trend-chart-toggle-as-fed'));
    expect(screen.getByText('Net offered (As-fed)')).toBeTruthy();
    expect(screen.queryByTestId('feed-intake-trend-chart-expected-line')).toBeNull();

    // Toggle + Milk (L) comparison band
    await fireEvent.press(screen.getByTestId('feed-intake-trend-chart-toggle-milk'));
    expect(screen.getByTestId('feed-intake-trend-chart-milk-band')).toBeTruthy();
  });

  it('renders 7-day feed intake trend for bulls without + Milk (L) toggle', async () => {
    const h = syncHarness({ handler: makeHandler(['cattle.read', 'feed.read']) });
    const detail = makeDetail({
      gender: 'MALE',
      animalCategory: 'BULL',
      overview: null,
      feedIntakeTrend: {
        cattleId: 'c-bull-1',
        days: 7,
        expectedDmKg: 11,
        points: [
          { date: '2026-11-27', offeredKg: 22, refusalKg: 0, netAsFedKg: 22, actualDmKg: 10.5, isLogged: true },
        ],
      },
    });

    await mount(
      <h.Tree>
        <FeedingTab detail={detail} />
      </h.Tree>,
    );
    await waitFor(() => expect(h.sync().ready).toBe(true));

    expect(screen.getByTestId('card-feed-intake-trend')).toBeTruthy();
    expect(screen.getByTestId('feed-intake-trend-chart-dot-0')).toBeTruthy();
    expect(screen.queryByTestId('feed-intake-trend-chart-area')).toBeNull();
    expect(screen.queryByTestId('feed-intake-trend-chart-line')).toBeNull();
    expect(screen.queryByTestId('feed-intake-trend-chart-toggle-milk')).toBeNull();
  });
});
