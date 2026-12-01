import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import { colorsLight } from '../../theme/tokens.ts';
import { mount, restoreMount } from '../../test-utils/mount.tsx';
import { ok } from '../../test-utils/auth-harness.tsx';
import { syncHarness } from '../../test-utils/sync-harness.tsx';
import { addDaysIso, todayIso, type CattleDetail, type CowTaskItem } from '../cattle-detail-model.ts';
import { OverviewTab } from './OverviewTab.tsx';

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

function makeDetail(overrides: Partial<CattleDetail> = {}): CattleDetail {
  return {
    id: 'c-repro-1',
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
    avgDailyYield7d: 14,
    lastWeightKg: 420,
    aqrScore: 85,
    updatedAt: null,
    dim: 80,
    ...overrides,
  };
}

describe('OverviewTab reproduction timeline', () => {
  it('renders horizontal timeline nodes, preserves +Heat/+Service, and opens detail sheet for recorded event', async () => {
    const today = todayIso();
    const serviceDate = addDaysIso(today, -10);
    const onRecordEvent = jest.fn();

    const detail = makeDetail({
      reproduction: {
        status: 'INSEMINATED',
        currentLactation: 2,
        dim: 80,
        totalCalvings: 2,
        totalPregnancies: 1,
        totalAbortions: 0,
        conceptionRate: 100,
        servicesPerConception: 1,
        averageCalvingInterval: 390,
        expectedCalvingDate: null,
        daysPregnant: null,
        lastBreeding: serviceDate,
        daysOpen: 70,
        gestationLength: null,
      },
      timelineEvents: [
        {
          id: 'ev-srv-1',
          type: 'SERVICE',
          eventAt: `${serviceDate}T09:15:00.000Z`,
          title: 'AI Service',
          notes: 'Second AI in cycle',
          group: 'REPRODUCTION',
          recordedById: 'u-1',
          recordedByName: 'Dr. Karim',
          status: 'ACTIVE',
          provenance: 'HISTORICAL',
          findings: 'Good mucus',
          detail: { method: 'AI', sireName: 'Bahadur', inseminator: 'Karim' },
        },
      ],
    });

    const h = syncHarness();
    await mount(
      <h.Tree>
        <OverviewTab
          detail={detail}
          onRecordEvent={onRecordEvent}
          onSeeAllTimeline={jest.fn()}
          onLogMilk={jest.fn()}
        />
      </h.Tree>,
    );

    expect(screen.getByTestId('repro-timeline-scroll')).toBeTruthy();
    expect(screen.getByTestId('btn-add-heat')).toBeTruthy();
    expect(screen.getByTestId('btn-add-service')).toBeTruthy();

    fireEvent.press(screen.getByTestId('repro-node-ev-srv-1'));
    await waitFor(() => expect(screen.getByTestId('repro-event-detail-sheet')).toBeTruthy());

    const sheet = screen.getByTestId('repro-event-detail-sheet');
    expect(within(sheet).getByTestId('repro-detail-historical-badge')).toBeTruthy();
    expect(within(sheet).getByText('Bahadur')).toBeTruthy();
    expect(within(sheet).getByText('Dr. Karim')).toBeTruthy();
    expect(within(sheet).getByText('Good mucus')).toBeTruthy();
    expect(within(sheet).getByText('Second AI in cycle')).toBeTruthy();

    fireEvent.press(screen.getByTestId('btn-close-repro-detail'));
    await waitFor(() => expect(screen.queryByTestId('repro-detail-historical-badge')).toBeNull());
  });

  it('opens projected check milestone sheet with Record Pregnancy Check CTA', async () => {
    const today = todayIso();
    const serviceDate = addDaysIso(today, -10);
    const checkDate = addDaysIso(serviceDate, 35);
    const onRecordEvent = jest.fn();

    const detail = makeDetail({
      reproduction: {
        status: 'INSEMINATED',
        currentLactation: 2,
        dim: 80,
        totalCalvings: 2,
        totalPregnancies: 1,
        totalAbortions: 0,
        conceptionRate: null,
        servicesPerConception: null,
        averageCalvingInterval: null,
        expectedCalvingDate: null,
        daysPregnant: null,
        lastBreeding: serviceDate,
        daysOpen: 70,
        gestationLength: null,
      },
      timelineEvents: [],
    });

    const h = syncHarness();
    await mount(
      <h.Tree>
        <OverviewTab
          detail={detail}
          onRecordEvent={onRecordEvent}
          onSeeAllTimeline={jest.fn()}
          onLogMilk={jest.fn()}
        />
      </h.Tree>,
    );

    fireEvent.press(screen.getByTestId(`repro-node-milestone-check-${checkDate}`));
    await waitFor(() => expect(screen.getByTestId('repro-detail-milestone-badge')).toBeTruthy());

    expect(screen.getByText('Projected')).toBeTruthy();
    fireEvent.press(screen.getByTestId('btn-record-preg-check'));
    expect(onRecordEvent).toHaveBeenCalledWith('PREG_CHECK');
  });

  it('renders noBreedingYet placeholder when no reproduction events or cycle dates exist', async () => {
    const detail = makeDetail({
      dim: null,
      reproductiveStatus: 'OPEN',
      reproduction: null,
      timelineEvents: [],
    });

    const h = syncHarness();
    await mount(
      <h.Tree>
        <OverviewTab
          detail={detail}
          onRecordEvent={jest.fn()}
          onSeeAllTimeline={jest.fn()}
          onLogMilk={jest.fn()}
        />
      </h.Tree>,
    );

    expect(screen.queryByTestId('repro-timeline-scroll')).toBeNull();
    expect(screen.getByText('No breeding recorded yet')).toBeTruthy();
  });

  it('formats HEAT, PREG_CHECK, and BREEDING details cleanly without leaking IDs, raw ISOs, or raw enums', async () => {
    const today = todayIso();
    const heatDate = addDaysIso(today, -20);
    const breedingDate = addDaysIso(today, -15);
    const pregCheckDate = addDaysIso(today, -2);
    const expectedPdIso = '2026-11-15T05:04:00.000Z';

    const detail = makeDetail({
      reproduction: {
        status: 'OPEN',
        currentLactation: 2,
        dim: 90,
        totalCalvings: 2,
        totalPregnancies: 1,
        totalAbortions: 0,
        conceptionRate: 100,
        servicesPerConception: 1,
        averageCalvingInterval: 390,
        expectedCalvingDate: null,
        daysPregnant: null,
        lastBreeding: breedingDate,
        daysOpen: 90,
        gestationLength: null,
      },
      timelineEvents: [
        {
          id: 'ev-heat-1',
          type: 'HEAT',
          eventAt: `${heatDate}T04:44:21.770Z`,
          title: 'Heat Observed',
          notes: null,
          group: 'REPRODUCTION',
          recordedById: 'u-1',
          recordedByName: 'Rahim',
          status: 'ACTIVE',
          provenance: 'RECORDED',
          findings: null,
          detail: {
            animalEventId: 'ae_heat_123',
            heatDateTime: '2026-12-01T04:44:21.770Z',
            standingHeat: true,
            mucusDischarge: true,
            mountingBehavior: false,
            restlessness: false,
            detectionMethod: 'VISUAL',
          },
        },
        {
          id: 'ev-breed-1',
          type: 'BREEDING',
          eventAt: `${breedingDate}T08:00:00.000Z`,
          title: 'Breeding',
          notes: null,
          group: 'REPRODUCTION',
          recordedById: 'u-1',
          recordedByName: 'Rahim',
          status: 'ACTIVE',
          provenance: 'RECORDED',
          findings: null,
          detail: {
            animalEventId: 'ae_breed_456',
            semenBatchId: 'cmv3d_batch_99',
            breedingDate: '2026-10-10T08:00:00.000Z',
            breedingMethod: 'AI',
            sireNameOrCode: 'Holstein-99',
            semenSource: 'FARM_INVENTORY',
            semenType: 'CONVENTIONAL',
            breedingNumber: 2,
            inseminator: 'Dr. Hasan',
            expectedPregnancyCheckDate: expectedPdIso,
            status: 'PENDING_CHECK',
            serviceCost: 500,
            paymentMethod: 'CASH',
          },
        },
        {
          id: 'ev-pd-1',
          type: 'PREG_CHECK',
          eventAt: `${pregCheckDate}T06:00:00.000Z`,
          title: 'Pregnancy Check',
          notes: null,
          group: 'REPRODUCTION',
          recordedById: 'u-1',
          recordedByName: 'Dr. Karim',
          status: 'ACTIVE',
          provenance: 'RECORDED',
          findings: null,
          detail: {
            animalEventId: 'ae_pd_789',
            diagnosisDate: '2026-09-03T06:00:00.000Z',
            result: 'NOT_PREGNANT',
            diagnosisMethod: 'PALPATION',
            gestationDay: 35,
          },
        },
      ],
    });

    const h = syncHarness();
    await mount(
      <h.Tree>
        <OverviewTab
          detail={detail}
          onRecordEvent={jest.fn()}
          onSeeAllTimeline={jest.fn()}
          onLogMilk={jest.fn()}
        />
      </h.Tree>,
    );

    // 1. HEAT
    fireEvent.press(screen.getByTestId('repro-node-ev-heat-1'));
    await waitFor(() => expect(screen.getByTestId('repro-event-detail-sheet')).toBeTruthy());
    let sheet = screen.getByTestId('repro-event-detail-sheet');
    expect(within(sheet).getByText('Standing heat, Mucus discharge')).toBeTruthy();
    expect(within(sheet).getByText('Visual observation')).toBeTruthy();
    expect(within(sheet).queryByText(/ae_heat_123/)).toBeNull();
    expect(within(sheet).queryByText(/2026-12-01T04:44:21/)).toBeNull();
    expect(within(sheet).queryByText('VISUAL')).toBeNull();
    expect(within(sheet).queryByText('true')).toBeNull();
    expect(within(sheet).queryByText('false')).toBeNull();
    fireEvent.press(screen.getByTestId('btn-close-repro-detail'));
    await waitFor(() => expect(screen.queryByText('Standing heat, Mucus discharge')).toBeNull());

    // 2. BREEDING
    fireEvent.press(screen.getByTestId('repro-node-ev-breed-1'));
    await waitFor(() => expect(within(screen.getByTestId('repro-event-detail-sheet')).getByText('Holstein-99')).toBeTruthy());
    sheet = screen.getByTestId('repro-event-detail-sheet');
    expect(within(sheet).getByText('Artificial insemination (AI)')).toBeTruthy();
    expect(within(sheet).getByText('Farm inventory')).toBeTruthy();
    expect(within(sheet).getByText('Conventional')).toBeTruthy();
    expect(within(sheet).getByText('Dr. Hasan')).toBeTruthy();
    expect(within(sheet).getByText('Pending PD check')).toBeTruthy();
    expect(within(sheet).getByText(/৳500 \(Cash\)/)).toBeTruthy();
    expect(within(sheet).queryByText(/ae_breed_456/)).toBeNull();
    expect(within(sheet).queryByText(/cmv3d_batch_99/)).toBeNull();
    expect(within(sheet).queryByText(expectedPdIso)).toBeNull();
    expect(within(sheet).queryByText(/2026-10-10T08:00:00/)).toBeNull();
    expect(within(sheet).queryByText('FARM_INVENTORY')).toBeNull();
    expect(within(sheet).queryByText('CONVENTIONAL')).toBeNull();
    expect(within(sheet).queryByText('PENDING_CHECK')).toBeNull();
    fireEvent.press(screen.getByTestId('btn-close-repro-detail'));
    await waitFor(() => expect(screen.queryByText('Holstein-99')).toBeNull());

    // 3. PREG_CHECK
    fireEvent.press(screen.getByTestId('repro-node-ev-pd-1'));
    await waitFor(() => expect(within(screen.getByTestId('repro-event-detail-sheet')).getByText('Not pregnant')).toBeTruthy());
    sheet = screen.getByTestId('repro-event-detail-sheet');
    expect(within(sheet).getByText('Palpation')).toBeTruthy();
    expect(within(sheet).getByText('35 days')).toBeTruthy();
    expect(within(sheet).queryByText(/ae_pd_789/)).toBeNull();
    expect(within(sheet).queryByText(/2026-09-03T06:00:00/)).toBeNull();
    expect(within(sheet).queryByText('NOT_PREGNANT')).toBeNull();
    expect(within(sheet).queryByText('PALPATION')).toBeNull();
  });
});

function makeTask(overrides: Partial<CowTaskItem> = {}): CowTaskItem {
  const today = todayIso();
  return {
    id: 'task-1',
    reference: 'TSK-042',
    name: 'FMD Booster Dose',
    details: '[LACTATION_ALERT:DRY_OFF] Administer 2ml IM on neck',
    category: 'HEALTHCARE',
    priority: 'HIGH',
    status: 'PENDING',
    displayStatus: 'pending',
    dueAt: `${addDaysIso(today, 1)}T09:00:00.000Z`,
    overdueByHours: null,
    assignedToId: 'u-1',
    assignedTo: { id: 'u-1', name: 'Rahim Uddin' },
    recurring: false,
    recurrenceType: null,
    relatedCattleId: 'c-repro-1',
    cattleIds: [],
    relatedCattle: { id: 'c-repro-1', tagNumber: 'BD-101', name: 'Lakshmi' },
    cattleTags: [],
    history: [
      {
        id: 'h-1',
        action: 'CREATED',
        actorId: 'u-0',
        actorName: 'Owner',
        note: null,
        createdAt: `${today}T06:00:00.000Z`,
      },
    ],
    completedAt: null,
    completionNote: null,
    cancelledAt: null,
    ...overrides,
  };
}

describe('OverviewTab Tasks section & TaskDetailSheet', () => {
  it('renders Tasks heading and empty state without Reminders wording', async () => {
    const detail = makeDetail({ tasks: [] });
    const h = syncHarness();
    await mount(
      <h.Tree>
        <OverviewTab
          detail={detail}
          onRecordEvent={jest.fn()}
          onSeeAllTimeline={jest.fn()}
          onLogMilk={jest.fn()}
        />
      </h.Tree>,
    );

    const card = screen.getByTestId('card-tasks');
    expect(within(card).getByText('Tasks')).toBeTruthy();
    expect(within(card).getByText('No open tasks for this cow.')).toBeTruthy();
    expect(screen.queryByText(/Next Up & Reminders/i)).toBeNull();
    expect(screen.queryByText(/No upcoming reminders/i)).toBeNull();
  });

  it('renders task card with category, reference, real title, assignee/unassigned, and accurate relative due labels', async () => {
    const today = todayIso();
    const tomorrow = addDaysIso(today, 1);
    const past2 = addDaysIso(today, -2);
    const future3 = addDaysIso(today, 3);

    const detail = makeDetail({
      tasks: [
        makeTask({
          id: 't-tomorrow',
          reference: 'TSK-101',
          name: 'FMD Booster Dose',
          category: 'HEALTHCARE',
          priority: 'HIGH',
          displayStatus: 'pending',
          dueAt: `${tomorrow}T09:00:00.000Z`,
          assignedTo: { id: 'u-1', name: 'Rahim Uddin' },
        }),
        makeTask({
          id: 't-overdue',
          reference: 'TSK-102',
          name: 'Hoof Trimming',
          category: 'MAINTENANCE',
          priority: 'MEDIUM',
          displayStatus: 'overdue',
          dueAt: `${past2}T09:00:00.000Z`,
          assignedTo: null,
          assignedToId: null,
        }),
        makeTask({
          id: 't-future',
          reference: 'TSK-103',
          name: 'Mineral Mix Refill',
          category: 'FEEDING',
          priority: 'LOW',
          displayStatus: 'in_progress',
          dueAt: `${future3}T09:00:00.000Z`,
          assignedTo: { id: 'u-2', name: 'Karim' },
        }),
      ],
    });

    const h = syncHarness();
    await mount(
      <h.Tree>
        <OverviewTab
          detail={detail}
          onRecordEvent={jest.fn()}
          onSeeAllTimeline={jest.fn()}
          onLogMilk={jest.fn()}
        />
      </h.Tree>,
    );

    const card1 = screen.getByTestId('task-card-t-tomorrow');
    expect(within(card1).getByText('Healthcare · TSK-101')).toBeTruthy();
    expect(within(card1).getByText('FMD Booster Dose')).toBeTruthy();
    expect(within(card1).getByText('Rahim Uddin')).toBeTruthy();
    expect(within(card1).getByText(/Tomorrow/)).toBeTruthy();
    expect(within(card1).queryByText(/Upcoming task/i)).toBeNull();
    expect(within(card1).queryByText(/1d ago/i)).toBeNull();

    const card2 = screen.getByTestId('task-card-t-overdue');
    expect(within(card2).getByText('Maintenance · TSK-102')).toBeTruthy();
    expect(within(card2).getByText('Hoof Trimming')).toBeTruthy();
    expect(within(card2).getByText('Unassigned')).toBeTruthy();
    expect(within(card2).getByText(/2d overdue/)).toBeTruthy();
    expect(within(card2).queryByText(/-2d ago/)).toBeNull();
    expect(within(card2).getByTestId('task-priority-t-overdue')).toBeTruthy();
    expect(within(card2).queryByTestId('task-status-t-overdue')).toBeNull();

    const card3 = screen.getByTestId('task-card-t-future');
    expect(within(card3).getByText('Feeding · TSK-103')).toBeTruthy();
    expect(within(card3).getByText(/in 3d/)).toBeTruthy();
  });

  it('opens TaskDetailSheet on card tap and marks task complete', async () => {
    const writes: Array<{ url: string; method: string }> = [];
    const onRefreshTasks = jest.fn();
    const detail = makeDetail({
      tasks: [makeTask()],
    });

    const h = syncHarness({
      write: (url, _body, method) => {
        writes.push({ url, method });
        return ok({ ok: true });
      },
    });
    await mount(
      <h.Tree>
        <OverviewTab
          detail={detail}
          onRecordEvent={jest.fn()}
          onSeeAllTimeline={jest.fn()}
          onLogMilk={jest.fn()}
          onRefreshTasks={onRefreshTasks}
        />
      </h.Tree>,
    );

    fireEvent.press(screen.getByTestId('task-card-task-1'));
    await waitFor(() => expect(screen.getByTestId('task-detail-sheet')).toBeTruthy());

    const sheet = screen.getByTestId('task-detail-sheet');
    expect(within(sheet).getByText('TSK-042')).toBeTruthy();
    expect(within(sheet).getByText('FMD Booster Dose')).toBeTruthy();
    expect(within(sheet).getByText('Administer 2ml IM on neck')).toBeTruthy();
    expect(within(sheet).queryByText(/LACTATION_ALERT/)).toBeNull();
    expect(within(sheet).getByText('Rahim Uddin')).toBeTruthy();
    expect(within(sheet).getByText(/Created — Owner/)).toBeTruthy();

    fireEvent.press(within(sheet).getByTestId('btn-complete-task'));
    await waitFor(() => expect(onRefreshTasks).toHaveBeenCalledTimes(1));
    expect(writes.some((w) => w.method === 'POST' && w.url.endsWith('/tasks/task-1/complete'))).toBe(true);
  });
});

describe('OverviewTab 30d weight change', () => {
  it('renders positive, negative, zero, and null 30d weight change with semantic colors and arrows without +/- signs', async () => {
    const today = todayIso();
    const earlier = addDaysIso(today, -20);

    const mountWithHistory = async (weight_history: Array<{ date: string; weight_kg: number }>) => {
      const h = syncHarness();
      const detail = makeDetail({
        overview: {
          aqr_score: 85,
          avg_daily_yield_7d: 14,
          last_weight_kg: 420,
          recent_milk_records: [],
          weight_history,
          bcs_records: [],
        },
      });
      await mount(
        <h.Tree>
          <OverviewTab
            detail={detail}
            onRecordEvent={jest.fn()}
            onSeeAllTimeline={jest.fn()}
            onLogMilk={jest.fn()}
          />
        </h.Tree>,
      );
      return screen.getByTestId('weight-change-value');
    };

    // Positive (+222 -> ↑ 222 kg in primaryText, no +)
    const pos = await mountWithHistory([
      { date: earlier, weight_kg: 198 },
      { date: today, weight_kg: 420 },
    ]);
    expect(pos.props.children).toBe('↑ 222 kg');
    expect(String(pos.props.children)).not.toContain('+');
    expect(StyleSheet.flatten(pos.props.style).color).toBe(colorsLight.primaryText);
    cleanup();
    restoreMount();

    // Negative (-15 -> ↓ 15 kg in destructiveText, no -)
    const neg = await mountWithHistory([
      { date: earlier, weight_kg: 435 },
      { date: today, weight_kg: 420 },
    ]);
    expect(neg.props.children).toBe('↓ 15 kg');
    expect(String(neg.props.children)).not.toContain('-');
    expect(StyleSheet.flatten(neg.props.style).color).toBe(colorsLight.destructiveText);
    cleanup();
    restoreMount();

    // Zero (0 -> 0 kg in mutedForeground, no arrow)
    const zero = await mountWithHistory([
      { date: earlier, weight_kg: 420 },
      { date: today, weight_kg: 420 },
    ]);
    expect(zero.props.children).toBe('0 kg');
    expect(StyleSheet.flatten(zero.props.style).color).toBe(colorsLight.mutedForeground);
    cleanup();
    restoreMount();

    // Null (<2 points -> — in mutedForeground)
    const empty = await mountWithHistory([{ date: today, weight_kg: 420 }]);
    expect(empty.props.children).toBe('—');
    expect(StyleSheet.flatten(empty.props.style).color).toBe(colorsLight.mutedForeground);
  });
});

describe('OverviewTab Milk Production 7-day chart', () => {
  it('renders milk-trend-chart with KPIs and supports tapping a day point to inspect its yield', async () => {
    const today = todayIso();
    const records = [
      { date: addDaysIso(today, -6), morning_l: 6, noon_l: 0, evening_l: 6, night_l: 0, total_l: 12 },
      { date: addDaysIso(today, -5), morning_l: 7, noon_l: 0, evening_l: 6, night_l: 0, total_l: 13 },
      { date: addDaysIso(today, -4), morning_l: 7, noon_l: 0, evening_l: 7, night_l: 0, total_l: 14 },
      { date: addDaysIso(today, -3), morning_l: 8, noon_l: 0, evening_l: 6.5, night_l: 0, total_l: 14.5 },
      { date: addDaysIso(today, -2), morning_l: 8, noon_l: 0, evening_l: 7, night_l: 0, total_l: 15 },
      { date: addDaysIso(today, -1), morning_l: 7, noon_l: 0, evening_l: 7, night_l: 0, total_l: 14 },
      { date: today, morning_l: 8.5, noon_l: 0, evening_l: 7, night_l: 0, total_l: 15.5 },
    ];

    const h = syncHarness();
    const detail = makeDetail({
      avgDailyYield7d: 14,
      overview: {
        aqr_score: 85,
        avg_daily_yield_7d: 14,
        last_weight_kg: 420,
        recent_milk_records: records,
        weight_history: [],
        bcs_records: [],
      },
    });

    await mount(
      <h.Tree>
        <OverviewTab
          detail={detail}
          onRecordEvent={jest.fn()}
          onSeeAllTimeline={jest.fn()}
          onLogMilk={jest.fn()}
        />
      </h.Tree>,
    );

    const milkCard = screen.getByTestId('card-milk');
    expect(within(milkCard).getByTestId('milk-trend-chart')).toBeTruthy();
    expect(within(milkCard).queryByTestId('milk-sparkline-bars')).toBeNull();

    // 3 key KPIs
    expect(within(milkCard).getByText('Today')).toBeTruthy();
    expect(within(milkCard).getByText('15.5 L')).toBeTruthy();
    expect(within(milkCard).getByText('7-day avg')).toBeTruthy();
    expect(within(milkCard).getByText('14 L')).toBeTruthy();
    expect(within(milkCard).getByText('Week total: 98 L')).toBeTruthy();

    // Tap day 3 (14.5 L) to inspect yield
    fireEvent.press(within(milkCard).getByTestId('milk-trend-chart-point-3'));
    await waitFor(() => expect(screen.getByTestId('milk-trend-chart-selected-pill')).toBeTruthy());
    const pill = screen.getByTestId('milk-trend-chart-selected-pill');
    expect(within(pill).getByText(/14\.5 L/)).toBeTruthy();

    // Tapping the same day again clears the selection pill
    fireEvent.press(screen.getByTestId('milk-trend-chart-point-3'));
    await waitFor(() => expect(screen.queryByTestId('milk-trend-chart-selected-pill')).toBeNull());
  });

  it('renders graceful empty state when all 7 days are zero', async () => {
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
        <OverviewTab
          detail={detail}
          onRecordEvent={jest.fn()}
          onSeeAllTimeline={jest.fn()}
          onLogMilk={jest.fn()}
        />
      </h.Tree>,
    );

    const milkCard = screen.getByTestId('card-milk');
    expect(within(milkCard).getByTestId('milk-trend-chart')).toBeTruthy();
    expect(within(milkCard).getByTestId('milk-trend-chart-empty')).toBeTruthy();
    expect(within(milkCard).getByText('No milk recorded in the last 7 days')).toBeTruthy();
    expect(within(milkCard).queryByTestId('milk-card-feed-summary')).toBeNull();
  });

  it('renders compact 1-row Feed (DM) summary footer in Milk Card when feedIntakeTrend has logged data', async () => {
    const h = syncHarness();
    const today = todayIso();
    const yesterday = addDaysIso(today, -1);
    const twoDaysAgo = addDaysIso(today, -2);

    const detail = makeDetail({
      feedIntakeTrend: {
        cattleId: 'c-repro-1',
        days: 7,
        expectedDmKg: 14,
        points: [
          { date: twoDaysAgo, offeredKg: 22, refusalKg: 0, netAsFedKg: 22, actualDmKg: 11.0, isLogged: true },
          { date: yesterday, offeredKg: null, refusalKg: null, netAsFedKg: null, actualDmKg: null, isLogged: false },
          { date: today, offeredKg: 25, refusalKg: 0, netAsFedKg: 25, actualDmKg: 12.4, isLogged: true },
        ],
      },
    });

    await mount(
      <h.Tree>
        <OverviewTab
          detail={detail}
          onRecordEvent={jest.fn()}
          onSeeAllTimeline={jest.fn()}
          onLogMilk={jest.fn()}
        />
      </h.Tree>,
    );

    const milkCard = screen.getByTestId('card-milk');
    const summaryStrip = within(milkCard).getByTestId('milk-card-feed-summary');
    expect(summaryStrip).toBeTruthy();
    expect(within(summaryStrip).getByText('Feed (DM): Today 12.4 kg · 7d avg 11.7 kg')).toBeTruthy();
  });
});
