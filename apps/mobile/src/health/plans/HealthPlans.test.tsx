/** Health plans page over the real auth + sync harness with a scripted fetch: what is sent, and who may do what. */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ToastProvider } from '../../components/feedback/Toast.tsx';
import { ok, sessionReply, type Handler } from '../../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../../test-utils/mount.tsx';
import { syncHarness } from '../../test-utils/sync-harness.tsx';
import { HealthScreen } from '../HealthScreen.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(async () => {
  await act(async () => {});
  restoreMount();
});

const PLAN = {
  id: 'p1',
  name: 'Mastitis course',
  category: 'TREATMENT',
  cycleLengthDays: 3,
  steps: [{ dayNumber: 1, title: 'Oxy', actionType: 'MEDICINE', medicineId: 'm1', medicineName: 'Oxy', doseAmount: '5', doseUnit: 'ml', doseUnitId: 'ml' }],
  stats: { kind: 'TREATMENT', appliedTo: 0, inProgress: 0, recoveryRate: null },
};
const UNITS = [{ id: 'ml', name: 'millilitre', symbol: 'ml', dimension: 'VOLUME', conversionToBase: 1 }];
const MEDICINES = [{ id: 'm1', name: 'Oxy', currentStock: 40, unit: { id: 'ml', symbol: 'ml' } }];

function server(permissions: string[] = ['*'], plan: object = PLAN) {
  const writes: { method: string; path: string; body: unknown }[] = [];
  const handler: Handler = (url, body, method) => {
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo', role: 'OWNER' }]);
    if (method !== 'GET') {
      writes.push({ method, path: url.slice(url.indexOf('/health/')), body: typeof body === 'string' ? JSON.parse(body) : body });
      return ok({ id: 'new' });
    }
    if (url.includes('/inventory/units')) return ok(UNITS);
    if (url.includes('/inventory/medicines')) return ok(MEDICINES);
    if (url.includes('/health/plans')) return ok([plan]);
    return ok([]);
  };
  return { handler, writes };
}

async function open(handler: Handler) {
  const h = syncHarness({ handler });
  await mount(
    <h.Tree>
      <ToastProvider>
        <HealthScreen requestedTab="plans" />
      </ToastProvider>
    </h.Tree>,
  );
  await waitFor(() => expect(screen.getByTestId('plan-row-p1')).toBeTruthy());
}

const press = async (id: string) => {
  await fireEvent.press(screen.getByTestId(id));
};

describe('plans tab', () => {
  it('read only: the plan opens with no apply, edit, delete or new', async () => {
    const { handler } = server(['healthcare.read']);
    await open(handler);
    expect(screen.queryByTestId('plans-add')).toBeNull();
    await press('plan-row-p1');
    expect(screen.getByTestId('plan-step-0')).toBeTruthy();
    expect(screen.queryByTestId('plan-apply')).toBeNull();
    expect(screen.queryByTestId('plan-edit')).toBeNull();
    expect(screen.queryByTestId('plan-delete')).toBeNull();
  });

  it('creates a plan once, and nothing while a step is incomplete', async () => {
    const { handler, writes } = server();
    await open(handler);
    await waitFor(() => expect(screen.getByTestId('plans-add')).toBeTruthy());
    await press('plans-add');
    await fireEvent.changeText(screen.getByTestId('plan-form-name'), 'New course');
    await fireEvent.changeText(screen.getByTestId('plan-form-days'), '3');
    await press('plan-form-save');
    expect(screen.getByTestId('plan-form-error-0')).toBeTruthy();
    expect(writes).toHaveLength(0);

    await press('plan-form-pick-0');
    await waitFor(() => expect(screen.getByTestId('health-medicine-m1')).toBeTruthy());
    await press('health-medicine-m1');
    await fireEvent.changeText(screen.getByTestId('plan-form-dose-0'), '5');
    await press('plan-form-save');

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toMatchObject({
      method: 'POST',
      path: '/health/plans',
      body: { name: 'New course', planType: 'MEDICAL', steps: [{ medicineId: 'm1', doseAmount: 5, doseUnitId: 'ml' }] },
    });
  });

  it('a deleted plan still running is read only', async () => {
    const { handler } = server(['*'], { ...PLAN, deletedAt: '2026-12-01T00:00:00.000Z' });
    await open(handler);
    await press('plan-row-p1');
    expect(screen.getByTestId('plan-deleted')).toBeTruthy();
    expect(screen.queryByTestId('plan-apply')).toBeNull();
    expect(screen.queryByTestId('plan-edit')).toBeNull();
    expect(screen.queryByTestId('plan-delete')).toBeNull();
  });

  it('apply needs animals before it can be confirmed', async () => {
    const { handler, writes } = server();
    await open(handler);
    await press('plan-row-p1');
    await waitFor(() => expect(screen.getByTestId('plan-apply')).toBeTruthy());
    await press('plan-apply');
    await press('plan-apply-save');
    expect(writes).toHaveLength(0);
  });
});
