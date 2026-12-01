import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { mount, restoreMount } from '../../test-utils/mount.tsx';
import { syncHarness } from '../../test-utils/sync-harness.tsx';
import { addDaysIso, todayIso, type CattleDetail } from '../cattle-detail-model.ts';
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
});
