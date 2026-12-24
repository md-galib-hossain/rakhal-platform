/**
 * ReproductionScreen component tests over the real auth + sync harnesses with a scripted fetch. Envelopes follow the
 * API: `data` is the object / array itself, the cursor is in a sibling `meta`.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router, useFocusEffect } from 'expo-router';
import { ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { ReproductionScreen, forgetReproductionChips } from './ReproductionScreen.tsx';
import { parseCowPage, parseDashboard } from './reproduction-model.ts';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: jest.fn() }));

afterEach(() => {
  (router.push as jest.Mock).mockClear();
  forgetReproductionChips();
  restoreMount();
});

const DASHBOARD = {
  kpis: { heat_detection_rate_pct: 40, conception_rate_pct: null, pregnancy_rate_pct: 25, avg_calving_interval_days: 410 },
  action_required: {
    ready_for_ai: [],
    in_heat_now: [],
    pregnancy_check_due: [{ cattle_id: 'c1', name: 'Lakshmi', tag: 'A-101', ai_date: '2030-01-02T00:00:00.000Z' }],
    pregnancy_recheck_due: [{ cattle_id: 'c2', name: 'Moyna', tag: 'A-102', ai_date: null }],
    calving_next_7_days: [],
    dryoff_due_14_days: [],
  },
  calving_forecast_30_days: [{ cattle_id: 'c3', name: null, tag: 'A-103', expected_date: '2099-01-01T00:00:00.000Z' }],
};

const COW = {
  cattle_id: 'c4',
  name: 'Rani',
  tag: 'A-104',
  status: 'OPEN',
  last_ai_date: null,
  pregnancy_checked: false,
  days_open: 200,
  days_pregnant: null,
  expected_calving_date: null,
};

async function open(permissions: string[] = ['*']) {
  const urls: string[] = [];
  const handler: Handler = (url) => {
    urls.push(url);
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo-farm', role: 'OWNER' }]);
    if (url.endsWith('/reproduction/dashboard')) return ok(DASHBOARD);
    if (url.includes('/reproduction/cows')) {
      return { status: 200, json: { success: true, data: [COW], meta: { hasNextPage: false, endCursor: null } } };
    }
    return ok([]);
  };
  const h = syncHarness({ handler });
  await mount(
    <h.Tree>
      <ReproductionScreen />
    </h.Tree>,
  );
  return { urls };
}

describe('reproduction model', () => {
  it('merges check and recheck rows and survives a missing payload', () => {
    const parsed = parseDashboard(DASHBOARD);
    expect(parsed.actions.pregnancyCheck.map((r) => r.recheck)).toEqual([false, true]);
    expect(parsed.kpis.conceptionRate).toBeNull();
    expect(parseDashboard(null).forecast).toEqual([]);
  });

  it('marks a list the server cut at 20', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ cattle_id: `h${i}` }));
    const parsed = parseDashboard({ action_required: { in_heat_now: many } });
    expect(parsed.capped).toMatchObject({ inHeat: true, readyForAi: false });
  });

  it('shows a past calving as overdue although the server says 0 days remaining', () => {
    const row = { cattle_id: 'c9', expected_date: '2030-01-01T00:00:00.000Z', days_remaining: 0 };
    const parsed = parseDashboard({ action_required: { calving_next_7_days: [row] } }, Date.parse('2030-01-11T06:00:00.000Z'));
    expect(parsed.actions.calving[0]!.days).toBe(-10);
  });

  it('reads the cursor from meta', () => {
    expect(parseCowPage([COW], { hasNextPage: true, endCursor: 'x' })).toMatchObject({ hasMore: true, nextCursor: 'x' });
  });
});

describe('ReproductionScreen', () => {
  it('opens on the first group with work and sends a record action to the animal', async () => {
    await open();
    await waitFor(() => expect(screen.getByTestId('repro-action-c1-PREG_CHECK')).toBeTruthy());
    expect(screen.getByTestId('repro-action-c2-HEAT')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('repro-action-c1-PREG_CHECK'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/cattle/[id]', params: { id: 'c1', record: 'PREG_CHECK' } });
  });

  it('shows no record buttons to a read-only account', async () => {
    await open(['reproduction.read']);
    await waitFor(() => expect(screen.getByTestId('repro-action-c1-open')).toBeTruthy());
    expect(screen.queryByTestId('repro-action-c1-PREG_CHECK')).toBeNull();
    expect(screen.queryByTestId('repro-action-c1-HEAT')).toBeNull();
  });

  it('lists cows and the forecast from their views', async () => {
    const { urls } = await open();
    await waitFor(() => expect(screen.getByTestId('repro-action-c1-open')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('repro-view-cows'));
    await waitFor(() => expect(screen.getByText('Days open: 200')).toBeTruthy());
    expect(screen.getByText('Open too long')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('repro-filter-OPEN'));
    await waitFor(() => expect(urls.some((u) => u.includes('status=OPEN'))).toBe(true));
    await fireEvent.press(screen.getByTestId('repro-view-forecast'));
    await waitFor(() => expect(screen.getByTestId('repro-forecast-c3')).toBeTruthy());
  });

  it('refetches when the screen is focused again, not on the first focus', async () => {
    const { urls } = await open();
    await waitFor(() => expect(screen.getByTestId('repro-action-c1-open')).toBeTruthy());
    const dashboardCalls = () => urls.filter((u) => u.endsWith('/reproduction/dashboard')).length;
    const focus = (useFocusEffect as jest.Mock).mock.calls.at(-1)![0] as () => void;
    await act(async () => focus());
    expect(dashboardCalls()).toBe(1);
    await act(async () => focus());
    await waitFor(() => expect(dashboardCalls()).toBe(2));
  });
});
