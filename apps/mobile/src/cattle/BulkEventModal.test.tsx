import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { ok } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { BulkEventModal } from './BulkEventModal.tsx';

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

describe('BulkEventModal', () => {
  it('submits a bulk TREATMENT with no condition input at all and omits condition from the payload', async () => {
    let capturedBody: unknown = null;
    const h = syncHarness({
      write: (url, body, method) => {
        if (method === 'POST' && url.endsWith('/animal-events/bulk')) {
          capturedBody = body;
          return ok({ saved: 2, skipped: 0 });
        }
        return ok({ ok: true });
      },
    });
    const onSuccess = jest.fn();
    await mount(
      <h.Tree>
        <BulkEventModal
          visible={true}
          onClose={jest.fn()}
          selectedIds={['c1', 'c2']}
          initialEventType="TREATMENT"
          onSuccess={onSuccess}
        />
      </h.Tree>,
    );

    await waitFor(() => expect(screen.getByTestId('bulk-event-modal')).toBeTruthy());
    // The condition/diagnosis field was removed entirely: the ILLNESS form captures it.
    expect(screen.queryByTestId('bulk-treatment-condition-input')).toBeNull();
    // Use Direct Entry so the medicine validation is satisfied without inventory.
    await fireEvent.press(screen.getByTestId('bulk-mode-direct'));
    await waitFor(() => expect(screen.getByTestId('bulk-medicine-input')).toBeTruthy());
    await fireEvent.changeText(screen.getByTestId('bulk-medicine-input'), 'pencilin test');

    await fireEvent.press(screen.getByTestId('bulk-event-submit-btn'));
    await waitFor(() => expect(capturedBody).not.toBeNull());
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('bulk-event-error')).toBeNull();

    const req = capturedBody as { type: string; cattleIds: string[]; payload: Record<string, unknown> };
    expect(req.type).toBe('TREATMENT');
    expect(req.cattleIds).toEqual(['c1', 'c2']);
    expect(req.payload.outsideInventory).toBe(true);
    expect(req.payload.medicineName).toBe('pencilin test');
    expect('condition' in req.payload).toBe(false);
  });

  it('has no free-text dose unit input; the unit picker sets doseUnit to the unit symbol', async () => {
    let capturedBody: unknown = null;
    const h = syncHarness({
      handler: (url, body, method) => {
        if (url.includes('/inventory/units') && method === 'GET') {
          return ok([
            {
              id: 'unit-1',
              name: 'Millilitre',
              symbol: 'ml',
              dimension: 'VOLUME',
              conversionToBase: 0.001,
              isSystemDefault: true,
              deletedAt: null,
              farmId: null,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
            {
              id: 'unit-2',
              name: 'Kilogram',
              symbol: 'kg',
              dimension: 'WEIGHT',
              conversionToBase: 1,
              isSystemDefault: true,
              deletedAt: null,
              farmId: null,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          ]);
        }
        if (method === 'POST' && url.endsWith('/animal-events/bulk')) {
          capturedBody = body;
          return ok({ saved: 2, skipped: 0 });
        }
        return ok({ ok: true });
      },
    });
    await mount(
      <h.Tree>
        <BulkEventModal
          visible={true}
          onClose={jest.fn()}
          selectedIds={['c1', 'c2']}
          initialEventType="TREATMENT"
          onSuccess={jest.fn()}
        />
      </h.Tree>,
    );

    await waitFor(() => expect(screen.getByTestId('bulk-unit-picker-trigger')).toBeTruthy());
    // The free-text unit input is gone.
    expect(screen.queryByTestId('input-med-unit')).toBeNull();

    // Use Direct Entry so the medicine validation is satisfied without inventory.
    await fireEvent.press(screen.getByTestId('bulk-mode-direct'));
    await waitFor(() => expect(screen.getByTestId('bulk-medicine-input')).toBeTruthy());
    await fireEvent.changeText(screen.getByTestId('bulk-medicine-input'), 'pencilin test');

    // Open the unit picker and choose 'kg' — the payload must carry the unit symbol.
    await fireEvent.press(screen.getByTestId('bulk-unit-picker-trigger'));
    await waitFor(() => expect(screen.getByTestId('bulk-unit-picker-sheet')).toBeTruthy());
    expect(screen.getByTestId('unit-option-ml')).toBeTruthy();
    expect(screen.getByTestId('unit-option-kg')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('unit-option-kg'));
    await waitFor(() => expect(screen.queryByTestId('bulk-unit-picker-sheet')).toBeNull());

    await fireEvent.press(screen.getByTestId('bulk-event-submit-btn'));
    await waitFor(() => expect(capturedBody).not.toBeNull());
    const req = capturedBody as { type: string; payload: Record<string, unknown> };
    expect(req.type).toBe('TREATMENT');
    expect(req.payload.doseUnit).toBe('kg');
  });
});
