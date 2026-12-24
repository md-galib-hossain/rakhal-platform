/**
 * Healthcare page (T4) over the real auth + sync harness with a scripted fetch: figures, rows and their screen-reader
 * label, states, case detail, and Report sickness queued through the outbox.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount, type MountOptions } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { ToastProvider } from '../components/feedback/Toast.tsx';
import { HealthScreen } from './HealthScreen.tsx';
import { ReportSicknessSheet } from './ReportSicknessSheet.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(async () => {
  await act(async () => {});
  restoreMount();
});

const COW = { id: 'c1', tagNumber: 'A-101', name: 'Lakshmi' };
const CASE = {
  id: 'h1',
  caseCode: 'HC-00001',
  cattleId: 'c1',
  cattle: COW,
  condition: 'MASTITIS',
  note: null,
  priority: 'HIGH',
  status: 'ACTIVE',
  careType: 'CURATIVE',
  shedName: 'North',
  startDate: new Date().toISOString(),
  tasks: [],
  currentStep: 0,
  totalSteps: 0,
  withdrawalDaysLeft: 2,
  symptoms: ['Fever'],
};

const page = (data: unknown[]) => ({
  status: 200,
  json: { success: true, data, meta: { hasNextPage: false, endCursor: null } },
});

function server(opts: { permissions?: string[]; cases?: unknown[]; offline?: boolean; writeFails?: boolean } = {}) {
  const urls: string[] = [];
  const handler: Handler = (url, _body, method) => {
    urls.push(url);
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions: opts.permissions ?? ['*'] });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo', role: 'OWNER' }]);
    // A queued write that stays queued, as on a phone with no connection.
    if (method !== 'GET') return opts.writeFails ? 'network' : ok({ id: 'new' });
    if (url.includes('/health/') && opts.offline) return 'network';
    if (url.includes('/health/sick-bay')) return page(opts.cases ?? [CASE]);
    if (url.includes('/health/dashboard')) {
      return ok({ sickBayCount: 1, herdHealthScore: 95, healthyAnimalCount: 19, totalAnimalCount: 20, safetyWithdrawalCount: 1, medicineExpense: 500 });
    }
    if (url.includes('/health/rounds')) return page([{ stepsOverdue: 2 }]);
    if (url.includes('/health/cases/h1')) {
      return ok({ ...CASE, progressPercentage: 0, tasks: [], treatmentLogs: [], healthUpdates: [], summary: null });
    }
    return ok([]);
  };
  return { handler, urls };
}

async function open(handler: Handler, options?: MountOptions) {
  const h = syncHarness({ handler });
  await mount(
    <h.Tree>
      <ToastProvider>
        <HealthScreen />
      </ToastProvider>
    </h.Tree>,
    options,
  );
  return h;
}

describe('HealthScreen', () => {
  it('shows the stat strip figures and the open cases, and screen-reader labels name every fact', async () => {
    const { handler } = server();
    await open(handler);
    await waitFor(() => expect(screen.getByTestId('health-case-h1')).toBeTruthy());
    expect(screen.getByTestId('health-case-h1').props.accessibilityLabel).toBe(
      'Lakshmi, A-101 · North, Mastitis, High, Awaiting treatment, Day 1, Withheld, days left: 2',
    );
    await waitFor(() => expect(screen.getByTestId('health-kpi-late').props.accessibilityLabel).toBe('Late steps, 2'));
    expect(screen.getByTestId('health-kpi-healthy').props.accessibilityLabel).toBe('Herd healthy, 95% (19/20)');
    expect(screen.getByTestId('health-filter-button').props.accessibilityLabel).toBe('Filter by priority');
  });

  it('labels in Bangla', async () => {
    const { handler } = server();
    await open(handler, { locale: 'bn', scheme: 'dark', fontScale: 2 });
    await waitFor(() => expect(screen.getByTestId('health-case-h1')).toBeTruthy());
    expect(screen.getByTestId('health-case-h1').props.accessibilityLabel).toContain('ম্যাস্টাইটিস, উচ্চ, চিকিৎসার অপেক্ষায়');
  });

  it('hides Report sickness without the permission', async () => {
    const { handler } = server({ permissions: ['healthcare.read'] });
    await open(handler);
    await waitFor(() => expect(screen.getByTestId('health-case-h1')).toBeTruthy());
    expect(screen.queryByTestId('health-add')).toBeNull();
  });

  it('empty sick bay', async () => {
    const { handler } = server({ cases: [] });
    await open(handler);
    await waitFor(() => expect(screen.getByTestId('health-empty')).toBeTruthy());
  });

  it('offline first load says so and still offers Report sickness', async () => {
    const { handler } = server({ offline: true });
    await open(handler);
    await waitFor(() => expect(screen.getByTestId('health-offline')).toBeTruthy());
    expect(screen.getByTestId('health-add')).toBeTruthy();
  });

  it('filters by status on the server', async () => {
    const { handler, urls } = server();
    await open(handler);
    await waitFor(() => expect(screen.getByTestId('health-case-h1')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('health-status-STABLE'));
    await waitFor(() => expect(urls.some((u) => u.includes('/health/sick-bay') && u.includes('status=STABLE'))).toBe(true));
  });

  it('opens a case read only', async () => {
    const { handler } = server();
    await open(handler);
    await waitFor(() => expect(screen.getByTestId('health-case-h1')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('health-case-h1'));
    await waitFor(() => expect(screen.getByTestId('health-event-opened')).toBeTruthy());
    expect(screen.queryByTestId('health-detail-footer')).toBeNull();
  });
});

describe('ReportSicknessSheet', () => {
  async function openSheet(handler: Handler, onQueued = jest.fn()) {
    const h = syncHarness({ handler });
    await mount(
      <h.Tree>
        <ReportSicknessSheet visible cow={COW} onClose={jest.fn()} onQueued={onQueued} />
      </h.Tree>,
    );
    await waitFor(() => expect(h.sync().ready).toBe(true));
    return { h, onQueued };
  }

  it('asks for the condition before saving, with a pinned footer', async () => {
    const { handler } = server({ cases: [] });
    const { h } = await openSheet(handler);
    await fireEvent.press(screen.getByTestId('health-report-save'));
    expect(screen.getByTestId('health-report-error-condition')).toBeTruthy();
    expect(screen.getByTestId('health-report-footer')).toBeTruthy();
    expect(screen.getByTestId('health-report-duplicate-help')).toBeTruthy();
    expect(await h.sync().list()).toHaveLength(0);
  });

  it('queues one health.createCase for two quick taps', async () => {
    const { handler } = server({ cases: [], writeFails: true });
    const { h, onQueued } = await openSheet(handler);
    await fireEvent.press(screen.getByTestId('health-report-condition-FEVER'));
    await fireEvent.press(screen.getByTestId('health-report-symptom-Coughing'));
    // The second tap lands on the finished sheet (the parent here keeps it open): the ref guard must drop it.
    await fireEvent.press(screen.getByTestId('health-report-save'));
    await fireEvent.press(screen.getByTestId('health-report-save'));
    await waitFor(() => expect(onQueued).toHaveBeenCalledTimes(1));
    const rows = await h.sync().list();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ endpoint: 'health.createCase', method: 'POST', path: '/cattle/c1/events' });
    expect(rows[0]?.body).toMatchObject({ type: 'ILLNESS', payload: { condition: 'FEVER', severity: 'MEDIUM', symptoms: ['Coughing'] } });
  });

  it('the seen time defaults to now and takes a backdated pick', async () => {
    const { handler } = server({ cases: [], writeFails: true });
    const { h, onQueued } = await openSheet(handler);
    expect(screen.getByTestId('health-report-when').props.accessibilityLabel).toBe('Date & time: Now');
    await fireEvent.press(screen.getByTestId('health-report-when'));
    expect(screen.getByTestId('health-report-date-sheet')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('health-report-condition-FEVER'));
    const before = Date.now();
    await fireEvent.press(screen.getByTestId('health-report-save'));
    await waitFor(() => expect(onQueued).toHaveBeenCalledTimes(1));
    const [row] = await h.sync().list();
    const eventAt = Date.parse((row?.body as { eventAt: string }).eventAt);
    expect(eventAt).toBeGreaterThanOrEqual(before);
    expect(eventAt).toBeLessThanOrEqual(Date.now());
  });

  it('blocks a second report of a condition that already has an open case', async () => {
    const { handler } = server();
    const { h } = await openSheet(handler);
    await waitFor(() => expect(screen.getByTestId('health-report-open-case')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('health-report-condition-MASTITIS'));
    await fireEvent.press(screen.getByTestId('health-report-save'));
    expect(await h.sync().list()).toHaveLength(0);
  });
});
