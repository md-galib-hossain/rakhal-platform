import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { mount, restoreMount } from '../../test-utils/mount.tsx';
import { syncHarness } from '../../test-utils/sync-harness.tsx';
import { addDaysIso, todayIso, type CattleDetail, type TimelineEventItem } from '../cattle-detail-model.ts';
import { TimelineTab } from './TimelineTab.tsx';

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

function makeDetail(events: TimelineEventItem[]): CattleDetail {
  return {
    id: 'c-timeline-1',
    tagNumber: 'BD-202',
    name: 'Rani',
    breedName: 'Holstein',
    gender: 'FEMALE',
    animalCategory: 'COW',
    dateOfBirth: '2021-03-15',
    age: { years: 5, months: 8 },
    shedName: 'Shed B',
    herdStatus: 'ACTIVE',
    productionStatus: 'MILKING',
    healthStatus: 'HEALTHY',
    reproductiveStatus: 'PREGNANT',
    motherLabel: null,
    fatherLabel: null,
    childrenCount: 1,
    avgDailyYield7d: 16,
    lastWeightKg: 440,
    aqrScore: 88,
    updatedAt: null,
    dim: 95,
    timelineEvents: events,
  };
}

describe('TimelineTab', () => {
  it('filters events by category and toggles voided events', async () => {
    const today = todayIso();
    const yesterday = addDaysIso(today, -1);

    const events: TimelineEventItem[] = [
      {
        id: 'ev-repro-1',
        type: 'BREEDING',
        eventAt: `${today}T09:30:00.000Z`,
        title: 'AI Service',
        notes: 'First AI service',
        group: 'REPRODUCTION',
        recordedById: 'u-1',
        recordedByName: 'Dr. Karim',
        status: 'ACTIVE',
      },
      {
        id: 'ev-health-1',
        type: 'VACCINATION',
        eventAt: `${yesterday}T14:00:00.000Z`,
        title: 'FMD Vaccine',
        notes: 'Annual booster',
        group: 'HEALTH',
        recordedById: 'u-2',
        recordedByName: 'Rahim',
        status: 'ACTIVE',
      },
      {
        id: 'ev-void-1',
        type: 'NOTE',
        eventAt: `${yesterday}T10:00:00.000Z`,
        title: 'Duplicate Note',
        notes: 'Entered by mistake',
        group: 'OTHER',
        recordedById: 'u-2',
        recordedByName: 'Rahim',
        status: 'VOIDED',
      },
    ];

    const h = syncHarness();
    await mount(
      <h.Tree>
        <TimelineTab detail={makeDetail(events)} />
      </h.Tree>,
    );

    // Initially active events are shown, voided is hidden
    expect(screen.getByTestId('timeline-event-ev-repro-1')).toBeTruthy();
    expect(screen.getByTestId('timeline-event-ev-health-1')).toBeTruthy();
    expect(screen.queryByTestId('timeline-event-ev-void-1')).toBeNull();

    // Filter to HEALTH only
    fireEvent.press(screen.getByTestId('filter-health'));
    await waitFor(() => expect(screen.queryByTestId('timeline-event-ev-repro-1')).toBeNull());
    expect(screen.getByTestId('timeline-event-ev-health-1')).toBeTruthy();

    // Back to ALL and toggle "Show voided"
    fireEvent.press(screen.getByTestId('filter-all'));
    await waitFor(() => expect(screen.getByTestId('timeline-event-ev-repro-1')).toBeTruthy());
    fireEvent(screen.getByTestId('switch-show-voided'), 'valueChange', true);
    await waitFor(() => expect(screen.getByTestId('timeline-event-ev-void-1')).toBeTruthy());
    expect(screen.getByTestId('timeline-voided-badge-ev-void-1')).toBeTruthy();
  });

  it('renders N - 1 segmented SVG connectors for N events and none for a single event', async () => {
    const today = todayIso();
    const yesterday = addDaysIso(today, -1);

    const threeEvents: TimelineEventItem[] = [
      {
        id: 'ev-1',
        type: 'HEAT',
        eventAt: `${today}T08:00:00.000Z`,
        title: 'Heat Observed',
        notes: null,
        group: 'REPRODUCTION',
        recordedById: null,
        recordedByName: null,
        status: 'ACTIVE',
      },
      {
        id: 'ev-2',
        type: 'WEIGHT',
        eventAt: `${today}T07:00:00.000Z`,
        title: 'Weight Check',
        notes: null,
        group: 'GROWTH',
        recordedById: null,
        recordedByName: null,
        status: 'ACTIVE',
      },
      {
        id: 'ev-3',
        type: 'SHED_MOVE',
        eventAt: `${yesterday}T16:00:00.000Z`,
        title: 'Moved to Shed B',
        notes: null,
        group: 'MOVEMENT',
        recordedById: null,
        recordedByName: null,
        status: 'ACTIVE',
      },
    ];

    const h = syncHarness();
    await mount(
      <h.Tree>
        <TimelineTab detail={makeDetail(threeEvents)} />
      </h.Tree>,
    );

    // 3 events -> 2 per-segment connectors (index 0 and 1), no connector at index 2
    expect(screen.getByTestId('timeline-connector-0')).toBeTruthy();
    expect(screen.getByTestId('timeline-connector-1')).toBeTruthy();
    expect(screen.queryByTestId('timeline-connector-2')).toBeNull();

    // Filter to GROWTH (1 event) -> 0 connectors
    fireEvent.press(screen.getByTestId('filter-growth'));
    await waitFor(() => expect(screen.queryByTestId('timeline-connector-0')).toBeNull());
    expect(screen.getByTestId('timeline-event-ev-2')).toBeTruthy();
  });

  it('opens TimelineEventDetailSheet when tapping an event with title, date/time, recordedBy, notes, findings, and detail fields', async () => {
    const today = todayIso();
    const event: TimelineEventItem = {
      id: 'ev-detail-1',
      type: 'BREEDING',
      eventAt: `${today}T09:15:00.000Z`,
      title: 'AI Service',
      notes: 'Calm during insemination',
      findings: ['Good cervical mucus', 'Strong standing heat'],
      group: 'REPRODUCTION',
      recordedById: 'u-1',
      recordedByName: 'Dr. Karim',
      status: 'ACTIVE',
      detail: {
        animalEventId: 'ae_internal_999',
        method: 'AI',
        sireName: 'Bahadur',
        serviceCost: 500,
      },
    };

    const h = syncHarness();
    await mount(
      <h.Tree>
        <TimelineTab detail={makeDetail([event])} />
      </h.Tree>,
    );

    fireEvent.press(screen.getByTestId('timeline-event-ev-detail-1'));
    await waitFor(() => expect(screen.getByTestId('timeline-event-detail-sheet')).toBeTruthy());

    const sheet = screen.getByTestId('timeline-event-detail-sheet');
    expect(within(sheet).getByText('AI Service')).toBeTruthy();
    expect(within(sheet).getByTestId('timeline-detail-group-badge')).toBeTruthy();
    expect(within(sheet).getByText('Dr. Karim')).toBeTruthy();
    expect(within(sheet).getByText('Calm during insemination')).toBeTruthy();
    expect(within(sheet).getByText('• Good cervical mucus')).toBeTruthy();
    expect(within(sheet).getByText('• Strong standing heat')).toBeTruthy();
    expect(within(sheet).getByText('Bahadur')).toBeTruthy();
    expect(within(sheet).getByText('500')).toBeTruthy();
    // Internal IDs must not leak
    expect(within(sheet).queryByText('ae_internal_999')).toBeNull();

    fireEvent.press(screen.getByTestId('btn-close-timeline-detail'));
    await waitFor(() => expect(screen.queryByTestId('timeline-detail-group-badge')).toBeNull());
  });

  it('toggles voided by pressing the row, keeps cards clean without metric pill clutter, and uses SAFE_PLACEHOLDER for invalid dates', async () => {
    const today = todayIso();
    const events: TimelineEventItem[] = [
      {
        id: 'ev-metrics-1',
        type: 'BREEDING',
        eventAt: `${today}T11:20:00.000Z`,
        title: 'AI Service',
        notes: 'Routine check',
        group: 'REPRODUCTION',
        recordedById: null,
        recordedByName: 'Dr. Karim',
        status: 'ACTIVE',
        detail: {
          method: 'AI',
          sireName: 'Bahadur',
          shedName: 'Shed A',
        },
      },
      {
        id: 'ev-invalid-date',
        type: 'NOTE',
        eventAt: 'not-a-date',
        title: 'Legacy Note',
        notes: null,
        group: 'OTHER',
        recordedById: null,
        recordedByName: null,
        status: 'VOIDED',
      },
    ];

    const h = syncHarness();
    await mount(
      <h.Tree>
        <TimelineTab detail={makeDetail(events)} />
      </h.Tree>,
    );

    // Card shows title, notes, and recordedBy without metric pill clutter
    expect(screen.getByText('AI Service')).toBeTruthy();
    expect(screen.getByText('Routine check')).toBeTruthy();
    expect(screen.getByText('Dr. Karim')).toBeTruthy();
    expect(screen.queryByText('Bahadur')).toBeNull();
    expect(screen.queryByText('Shed A')).toBeNull();

    // Tapping anywhere on the "Show voided" row toggles voided events
    fireEvent.press(screen.getByText('Show voided'));
    await waitFor(() => expect(screen.getByTestId('timeline-event-ev-invalid-date')).toBeTruthy());

    // Invalid date falls back to SAFE_PLACEHOLDER ('—'), never 'unknown'
    expect(screen.queryByText('unknown')).toBeNull();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(1);
  });

  it('formats event detail fields with proper labels and units in TimelineEventDetailSheet', async () => {
    const today = todayIso();
    const events: TimelineEventItem[] = [
      {
        id: 'ev-weight-1',
        type: 'WEIGHT',
        eventAt: `${today}T08:15:00.000Z`,
        title: 'Monthly Weighing',
        notes: 'Steady gain',
        group: 'GROWTH',
        recordedById: 'u-1',
        recordedByName: 'Rahim',
        status: 'ACTIVE',
        detail: {
          weightKg: 442,
          bcs: 3.5,
          temperature: 101.5,
          yieldL: 18.5,
        },
      },
    ];

    const h = syncHarness();
    await mount(
      <h.Tree>
        <TimelineTab detail={makeDetail(events)} />
      </h.Tree>,
    );

    fireEvent.press(screen.getByTestId('timeline-event-ev-weight-1'));
    await waitFor(() => expect(screen.getByTestId('timeline-event-detail-sheet')).toBeTruthy());

    const sheet = screen.getByTestId('timeline-event-detail-sheet');
    expect(within(sheet).getByText('Weight')).toBeTruthy();
    expect(within(sheet).getByText('442 kg')).toBeTruthy();
    expect(within(sheet).getByText('BCS Score')).toBeTruthy();
    expect(within(sheet).getByText('3.5')).toBeTruthy();
    expect(within(sheet).getByText('Temperature')).toBeTruthy();
    expect(within(sheet).getByText('101.5°')).toBeTruthy();
    expect(within(sheet).getByText('Milk Yield')).toBeTruthy();
    expect(within(sheet).getByText('18.5 L')).toBeTruthy();
  });
});
