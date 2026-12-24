/** Case actions (T4-S2) over the real auth + sync harness with a scripted fetch: what is sent, and when nothing is. */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { CaseDetailSheet } from './CaseDetailSheet.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(async () => {
  await act(async () => {});
  restoreMount();
});

const DETAIL = {
  id: 'h1',
  caseCode: 'HC-00001',
  cattle: { id: 'c1', tagNumber: 'A-101', name: 'Lakshmi' },
  condition: 'MASTITIS',
  priority: 'HIGH',
  status: 'ACTIVE',
  careType: 'CURATIVE',
  startDate: new Date().toISOString(),
  symptoms: ['Fever'],
  tasks: [],
  treatmentLogs: [],
  healthUpdates: [],
  summary: null,
};

const UNITS = [{ id: 'ml', name: 'millilitre', symbol: 'ml', dimension: 'VOLUME', conversionToBase: 1 }];
const MEDICINES = [{ id: 'm1', name: 'Oxytetracycline', currentStock: 40, unit: { id: 'ml', symbol: 'ml' } }];

function server(opts: { permissions?: string[]; status?: string; reject?: string } = {}) {
  const posts: { path: string; body: unknown }[] = [];
  const handler: Handler = (url, body, method) => {
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions: opts.permissions ?? ['*'] });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo', role: 'OWNER' }]);
    if (method !== 'GET') {
      const path = url.slice(url.indexOf('/health/'));
      posts.push({ path, body: typeof body === 'string' ? JSON.parse(body) : body });
      if (opts.reject) return { status: 400, json: { success: false, code: 'BAD_REQUEST', message: opts.reject } };
      return ok({ id: 'new' });
    }
    if (url.includes('/inventory/units')) return ok(UNITS);
    if (url.includes('/inventory/medicines')) return ok(MEDICINES);
    if (url.includes('/health/cases/h1')) return ok({ ...DETAIL, status: opts.status ?? 'ACTIVE' });
    return ok([]);
  };
  return { handler, posts };
}

async function open(handler: Handler) {
  const h = syncHarness({ handler });
  const onClose = jest.fn();
  const onChanged = jest.fn();
  const onNotice = jest.fn();
  await mount(
    <h.Tree>
      <CaseDetailSheet caseId="h1" onClose={onClose} onChanged={onChanged} onNotice={onNotice} />
    </h.Tree>,
  );
  await waitFor(() => expect(screen.getByTestId('health-event-opened')).toBeTruthy());
  return { onClose, onChanged, onNotice };
}

const press = async (id: string) => {
  await fireEvent.press(screen.getByTestId(id));
};

describe('case actions', () => {
  it('offers nothing on a closed case or without the permissions', async () => {
    const { handler } = server({ status: 'RECOVERED' });
    await open(handler);
    expect(screen.queryByTestId('health-action-treat')).toBeNull();
    expect(screen.queryByTestId('health-action-close')).toBeNull();
  });

  it('close needs its own permission', async () => {
    const { handler } = server({ permissions: ['healthcare.read', 'healthcare.log-treatment'] });
    await open(handler);
    await waitFor(() => expect(screen.getByTestId('health-action-treat')).toBeTruthy());
    expect(screen.queryByTestId('health-action-close')).toBeNull();
  });

  it('logs an inventory medicine, and nothing before the line is complete', async () => {
    const { handler, posts } = server();
    const { onNotice, onChanged } = await open(handler);
    await press('health-action-treat');
    await press('health-treat-save');
    expect(screen.getByTestId('health-treat-error-0')).toBeTruthy();
    expect(posts).toHaveLength(0);

    await press('health-treat-pick-0');
    await waitFor(() => expect(screen.getByTestId('health-medicine-m1')).toBeTruthy());
    await press('health-medicine-m1');
    await fireEvent.changeText(screen.getByTestId('health-treat-dose-0'), '5');
    await press('health-treat-save');

    await waitFor(() => expect(onNotice).toHaveBeenCalledWith('Treatment saved'));
    expect(onChanged).toHaveBeenCalled();
    expect(posts).toEqual([
      {
        path: '/health/cases/h1/log-treatment',
        body: { medicineId: 'm1', medicineName: 'Oxytetracycline', route: 'IM', doseAmount: 5, doseUnit: 'ml', doseUnitId: 'ml' },
      },
    ]);
  });

  it('keeps the form and shows the server reason when a medicine is refused', async () => {
    const { handler } = server({ reject: 'Insufficient stock' });
    const { onNotice } = await open(handler);
    await press('health-action-treat');
    await press('health-treat-source-0-typed');
    await fireEvent.changeText(screen.getByTestId('health-treat-name-0'), 'Herbal');
    await fireEvent.changeText(screen.getByTestId('health-treat-dose-0'), '1');
    await waitFor(() => expect(screen.getByTestId('health-treat-unit-0-ml')).toBeTruthy());
    await press('health-treat-unit-0-ml');
    await press('health-treat-save');
    await waitFor(() => expect(screen.getByTestId('health-treat-error').props.children).toBe('Herbal was not saved. Insufficient stock'));
    expect(screen.getByTestId('health-treat-name-0')).toBeTruthy();
    expect(onNotice).not.toHaveBeenCalled();
  });

  it('health update needs progress and temperature, and keeps the case symptoms', async () => {
    const { handler, posts } = server();
    const { onNotice } = await open(handler);
    await press('health-action-update');
    await press('health-update-save');
    expect(screen.getByTestId('health-update-error-progress')).toBeTruthy();
    expect(posts).toHaveLength(0);

    await press('health-update-progress-IMPROVING');
    await fireEvent.changeText(screen.getByTestId('health-update-temperature'), '38.6');
    await press('health-update-save');
    await waitFor(() => expect(onNotice).toHaveBeenCalledWith('Health update saved'));
    expect(posts).toEqual([
      { path: '/health/cases/h1/health-update', body: { clinicalProgress: 'IMPROVING', symptoms: ['Fever'], temperature: 38.6 } },
    ]);
  });

  it('closes as recovered', async () => {
    const { handler, posts } = server();
    const { onClose, onNotice } = await open(handler);
    await press('health-action-close');
    await press('health-close-save');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onNotice).toHaveBeenCalledWith('Lakshmi marked recovered');
    expect(posts).toEqual([{ path: '/health/cases/h1/close', body: { outcome: 'RECOVERED' } }]);
  });

  it('records a death only after the second confirmation', async () => {
    const { handler, posts } = server();
    const { onClose } = await open(handler);
    await press('health-action-close');
    await press('health-close-outcome-MORTALITY');
    await press('health-close-save');
    expect(screen.getByTestId('health-close-error-cause')).toBeTruthy();

    await press('health-close-cause-Old age');
    await fireEvent.changeText(screen.getByTestId('health-close-details'), 'Found in the morning');
    await press('health-close-save');
    expect(screen.getByTestId('health-close-confirm')).toBeTruthy();
    expect(posts).toHaveLength(0);

    await press('health-close-confirm');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(posts).toHaveLength(1);
    expect(posts[0]?.path).toBe('/health/cases/h1/mortality');
    expect(posts[0]?.body).toMatchObject({ primaryCauseOfDeath: 'Old age', additionalNotes: 'Found in the morning' });
  });
});
