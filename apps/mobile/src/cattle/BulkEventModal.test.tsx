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
  it('submits a bulk TREATMENT with an EMPTY condition (condition is optional) and omits it from the payload', async () => {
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
    // The condition/diagnosis field stays visible but is optional.
    await waitFor(() => expect(screen.getByTestId('bulk-treatment-condition-input')).toBeTruthy());
    // Use Direct Entry so the medicine validation is satisfied without inventory.
    await fireEvent.press(screen.getByTestId('bulk-mode-direct'));
    await waitFor(() => expect(screen.getByTestId('bulk-medicine-input')).toBeTruthy());
    await fireEvent.changeText(screen.getByTestId('bulk-medicine-input'), 'pencilin test');
    // Deliberately leave the condition field EMPTY.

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

  it('submits a bulk TREATMENT with a filled condition (sent only when provided)', async () => {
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

    await waitFor(() => expect(screen.getByTestId('bulk-treatment-condition-input')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('bulk-mode-direct'));
    await waitFor(() => expect(screen.getByTestId('bulk-medicine-input')).toBeTruthy());
    await fireEvent.changeText(screen.getByTestId('bulk-medicine-input'), 'pencilin test');
    await fireEvent.changeText(screen.getByTestId('bulk-treatment-condition-input'), '  Mastitis  ');

    await fireEvent.press(screen.getByTestId('bulk-event-submit-btn'));
    await waitFor(() => expect(capturedBody).not.toBeNull());
    const req = capturedBody as { type: string; payload: Record<string, unknown> };
    expect(req.type).toBe('TREATMENT');
    expect(req.payload.condition).toBe('Mastitis');
  });
});
