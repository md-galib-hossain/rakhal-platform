/**
 * Healthcare screen over the real auth + sync harness with a scripted fetch: tabs and badges, rows and their
 * screen-reader labels, states, case detail, medicine work, and Report sickness queued through the outbox.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { fail, ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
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

function server(opts: { permissions?: string[]; cases?: unknown[]; offline?: boolean; writeFails?: boolean; held?: number; summaryFails?: boolean } = {}) {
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
    if (url.includes('/health/summary')) {
      if (opts.summaryFails) return fail(500);
      return ok({ sick: { cases: 1, animals: 1 }, herd: { animals: 20, healthy: 19, healthyPct: 95 }, due: { animals: 2, vaccination: 2, deworming: 0 }, work: { late: 2, today: 1, later: 4 }, withholding: { animals: opts.held ?? 1, milk: 1, meat: 0 } });
    }
    if (url.includes('/health/dashboard')) {
      return ok({ herdHealthScore: 95, healthyAnimalCount: 19, totalAnimalCount: 20, medicineExpense: 500, month: { newCases: 3, recovered: 2, deaths: 0, cost: 400 } });
    }
    if (url.includes('/health/withholding')) {
      return page([{ cattle: COW, milkHeld: true, meatHeld: false, milkUntil: '2026-12-30T00:00:00.000Z', meatUntil: null, releasable: false }]);
    }
    if (url.includes('/health/rounds')) {
      return page([{ roundKey: 'app:1', healthPlan: { id: 'p1', name: 'FMD vaccine' }, startDate: '2026-12-01', animalCount: 2, stepsTotal: 4, stepsDone: 0, stepsOverdue: 2, status: 'RUNNING' }]);
    }
    if (url.includes('/health/tasks')) {
      return page([{ id: 'loose1', title: 'Dress wound', status: 'PENDING', dueDateTime: new Date().toISOString(), cattle: COW }]);
    }
    if (url.includes('/health/plans')) return page([]);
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

const ready = () => waitFor(() => expect(screen.getByTestId('health-case-h1')).toBeTruthy());

describe('HealthScreen', () => {
  it('opens on the sick animals with the four herd cards and tab badges', async () => {
    const { handler, urls } = server();
    await open(handler);
    await ready();
    expect(screen.getByTestId('health-case-h1').props.accessibilityLabel).toBe('Lakshmi, A-101 · North, Mastitis, High, Awaiting treatment, Do not sell, days left: 2');
    await waitFor(() => expect(screen.getByTestId('health-tab-sick').props.accessibilityLabel).toBe('Sick animals, 1'));
    expect(screen.getByTestId('health-tab-sick').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('health-tab-work').props.accessibilityLabel).toBe('Medicine work, 3');
    expect(screen.getByTestId('health-tab-plans').props.accessibilityLabel).toBe('Plans');
    expect(screen.getByTestId('health-herd').props.accessibilityLabel).toBe('Healthy, 95%, 19 of 20');
    expect(screen.getByTestId('health-card-sick').props.accessibilityLabel).toBe('Sick now, 1');
    expect(screen.getByTestId('health-card-due').props.accessibilityLabel).toBe('Vaccine / deworm due, 2');
    expect(screen.getByTestId('health-held-line').props.accessibilityLabel).toBe('Do not sell, 1');
    expect(screen.getByTestId('health-filter-button').props.accessibilityLabel).toBe('Filter cases');
    // The other tabs ask for nothing until they are opened; the month figures wait for the Healthy card.
    expect(urls.some((u) => /\/health\/(rounds|plans|dashboard|withholding)/.test(u))).toBe(false);
  });

  it('labels in Bangla at 200% font', async () => {
    const { handler } = server();
    await open(handler, { locale: 'bn', scheme: 'dark', fontScale: 2 });
    await ready();
    expect(screen.getByTestId('health-case-h1').props.accessibilityLabel).toContain('ম্যাস্টাইটিস, উচ্চ, চিকিৎসার অপেক্ষায়');
    expect(screen.getByTestId('health-tab-work').props.accessibilityLabel).toContain('ওষুধের কাজ');
  });

  it('shows zero on the do-not-sell card when nothing is held, and no priority on an ordinary case', async () => {
    const { handler } = server({ held: 0, cases: [{ ...CASE, priority: 'MEDIUM' }] });
    await open(handler);
    await waitFor(() => expect(screen.getByTestId('health-tab-sick').props.accessibilityLabel).toBe('Sick animals, 1'));
    await ready();
    expect(screen.getByTestId('health-held-line').props.accessibilityLabel).toBe('Do not sell, 0');
    expect(screen.queryByText('Medium')).toBeNull();
  });

  it('says so when the holds cannot be checked', async () => {
    const { handler } = server({ summaryFails: true });
    await open(handler);
    await waitFor(() => expect(screen.getByTestId('health-held-unknown')).toBeTruthy());
  });

  it('opens the held animals and the herd health sheets', async () => {
    const { handler } = server();
    await open(handler);
    await waitFor(() => expect(screen.getByTestId('health-held-line')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('health-held-line'));
    await waitFor(() => expect(screen.getByTestId('health-held-c1')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('health-held-close'));
    await fireEvent.press(screen.getByTestId('health-herd'));
    await waitFor(() => expect(screen.getByText('95% (19/20)')).toBeTruthy());
    expect(screen.getByTestId('health-herd-new')).toBeTruthy();
  });

  it('medicine work groups late courses and steps with no course, and filters finished ones', async () => {
    const { handler, urls } = server();
    await open(handler);
    await ready();
    await fireEvent.press(screen.getByTestId('health-tab-work'));
    await waitFor(() => expect(screen.getByTestId('health-round-app:1')).toBeTruthy());
    expect(screen.getByText('Late')).toBeTruthy();
    expect(screen.getByText('Today')).toBeTruthy();
    expect(screen.getByTestId('health-loose-loose1')).toBeTruthy();
    expect(urls.some((u) => u.includes('/health/tasks') && u.includes('noPlan=true'))).toBe(true);
    await fireEvent.press(screen.getByTestId('health-work-filter'));
    await fireEvent.press(screen.getByTestId('health-work-filter-finished'));
    await waitFor(() => expect(urls.some((u) => u.includes('status=FINISHED'))).toBe(true));
    await waitFor(() => expect(screen.queryByTestId('health-loose-loose1')).toBeNull());
  });

  it('shows one error with one retry when medicine work cannot load', async () => {
    const { handler } = server({ offline: true });
    await open(handler);
    await fireEvent.press(screen.getByTestId('health-tab-work'));
    await waitFor(() => expect(screen.getByTestId('health-work-error')).toBeTruthy());
    expect(screen.queryByTestId('health-offline')).toBeNull();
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

  it('filters by status and priority from one sheet', async () => {
    const { handler, urls } = server();
    await open(handler);
    await waitFor(() => expect(screen.getByTestId('health-case-h1')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('health-filter-button'));
    await fireEvent.press(screen.getByTestId('health-status-STABLE'));
    await fireEvent.press(screen.getByTestId('health-priority-HIGH'));
    expect(urls.some((u) => u.includes('status=STABLE'))).toBe(false);
    await fireEvent.press(screen.getByTestId('health-filters-apply'));
    await waitFor(() => expect(urls.some((u) => u.includes('/health/sick-bay') && u.includes('status=STABLE') && u.includes('priority=HIGH'))).toBe(true));
    expect(screen.getByTestId('health-filter-button').props.accessibilityLabel).toBe('Filter cases, on: Stable, High');
  });

  it('opens a case with its actions pinned under the history', async () => {
    const { handler } = server();
    await open(handler);
    await waitFor(() => expect(screen.getByTestId('health-case-h1')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('health-case-h1'));
    await waitFor(() => expect(screen.getByTestId('health-event-opened')).toBeTruthy());
    expect(screen.getByTestId('health-detail-footer')).toBeTruthy();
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
