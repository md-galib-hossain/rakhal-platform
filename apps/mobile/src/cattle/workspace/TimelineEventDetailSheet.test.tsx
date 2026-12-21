import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { AccessibilityInfo } from 'react-native';
import { cleanup, fireEvent, screen, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { mount, restoreMount } from '../../test-utils/mount.tsx';
import type { TimelineEventItem } from '../cattle-detail-model.ts';
import { TimelineEventDetailSheet } from './TimelineEventDetailSheet.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 360, height: 800 },
  insets: { top: 24, left: 0, right: 0, bottom: 0 },
};

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
});

afterEach(() => {
  cleanup();
  restoreMount();
});

const event: TimelineEventItem = {
  id: 'ev-sheet-1',
  type: 'BREEDING',
  eventAt: '2026-12-01T09:15:00.000Z',
  title: 'AI Service',
  notes: 'Calm during insemination',
  group: 'REPRODUCTION',
  recordedById: 'u-1',
  recordedByName: 'Dr. Karim',
  status: 'ACTIVE',
  detail: { method: 'AI', sireName: 'Bahadur' },
};

describe('TimelineEventDetailSheet (farm-wide props)', () => {
  it('shows the animal row and View animal button when animalLabel and onOpenAnimal are given', async () => {
    const onOpenAnimal = jest.fn();
    await mount(
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <TimelineEventDetailSheet
          event={event}
          onClose={() => {}}
          animalLabel="BD-202 · Rani · Shed B"
          onOpenAnimal={onOpenAnimal}
        />
      </SafeAreaProvider>,
    );

    await screen.findByTestId('timeline-event-detail-sheet');
    const sheet = screen.getByTestId('timeline-event-detail-sheet');
    expect(within(sheet).getByText('Animal')).toBeTruthy();
    expect(within(sheet).getByText('BD-202 · Rani · Shed B')).toBeTruthy();

    const viewBtn = within(sheet).getByTestId('btn-open-animal-from-event');
    expect(within(viewBtn).getByText('View animal')).toBeTruthy();
    fireEvent.press(viewBtn);
    expect(onOpenAnimal).toHaveBeenCalledTimes(1);
  });

  it('renders no animal row and no View animal button when the props are absent (per-animal timeline)', async () => {
    await mount(
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <TimelineEventDetailSheet event={event} onClose={() => {}} />
      </SafeAreaProvider>,
    );

    await screen.findByTestId('timeline-event-detail-sheet');
    const sheet = screen.getByTestId('timeline-event-detail-sheet');
    expect(within(sheet).queryByText('Animal')).toBeNull();
    expect(within(sheet).queryByTestId('btn-open-animal-from-event')).toBeNull();
    // Existing behaviour untouched: close button still present.
    expect(within(sheet).getByTestId('btn-close-timeline-detail')).toBeTruthy();
  });
});
