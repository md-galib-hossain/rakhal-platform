/**
 * ReportsScreen component tests (T-20261229-galib-06): real auth harness with a scripted fetch; the finished report is a
 * trimmed real answer of the API. Covers reading, permissions, plan, prepare and polling, errors and Bangla at 200%.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { act } from 'react';
import { ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { ToastProvider } from '../components/feedback/Toast.tsx';
import { REPORT_DETAIL } from './report.fixture.ts';
import { ReportsScreen } from './ReportsScreen.tsx';
import { shareReportPdf } from './report-pdf.ts';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (...args: unknown[]) => mockPush(...args) }, useFocusEffect: () => {} }));
jest.mock('./report-pdf.ts', () => ({ shareReportPdf: jest.fn(async () => 'shared') }));

afterEach(async () => {
  await act(async () => {});
  mockPush.mockClear();
  restoreMount();
});

const summary = (id: string, status: string) => ({ id, status, hasPdf: status === 'COMPLETED', errorCategory: status === 'FAILED' ? 'RENDER_FAILED' : null });
const MONTHS = [
  { month: '2026-11', report: summary('r-nov', 'COMPLETED') },
  { month: '2026-10', report: null },
  { month: '2026-09', report: summary('r-sep', 'FAILED') },
];

interface Setup {
  permissions?: string[];
  features?: string[];
  months?: unknown[];
  offline?: boolean;
}

function makeHandler(setup: Setup) {
  const sent: { url: string; body: unknown }[] = [];
  const reads: string[] = [];
  const handler: Handler = (url, body, method) => {
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions: setup.permissions ?? ['*'] });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo-farm', role: 'OWNER' }]);
    if (method !== 'GET') {
      sent.push({ url, body });
      return ok({ created: true, report: summary('r-oct', 'QUEUED') });
    }
    reads.push(url);
    if (setup.offline && url.includes('/reports')) throw new Error('offline');
    if (url.endsWith('/reports/months')) return ok({ items: setup.months ?? MONTHS });
    if (url.endsWith('/subscription')) return ok({ features: setup.features ?? ['reports.generate'] });
    if (url.endsWith('/reports/r-nov')) return ok(REPORT_DETAIL);
    if (url.endsWith('/reports/r-oct')) return ok(summary('r-oct', 'QUEUED'));
    if (url.endsWith('/reports/r-sep')) return ok(summary('r-sep', 'FAILED'));
    return ok([]);
  };
  return { handler, sent, reads };
}

async function open(setup: Setup = {}, view: { locale?: 'en' | 'bn'; fontScale?: number; scheme?: 'light' | 'dark' } = {}) {
  const { handler, sent, reads } = makeHandler(setup);
  const h = syncHarness({ handler });
  await mount(
    <h.Tree>
      <ToastProvider>
        <ReportsScreen />
      </ToastProvider>
    </h.Tree>,
    view,
  );
  return { sent, reads };
}

const press = async (testID: string) => {
  await act(async () => {
    await fireEvent.press(screen.getByTestId(testID));
  });
};

describe('ReportsScreen', () => {
  it('opens the newest finished month with headline, areas and the PDF', async () => {
    await open();
    await waitFor(() => screen.getByTestId('report-summary'));
    expect(screen.getByLabelText('Choose month, November 2026 selected')).toBeTruthy();
    expect(within(screen.getByTestId('report-summary')).getByText('4,494.2 L')).toBeTruthy();
    for (const domain of ['milk', 'finance', 'health', 'reproduction', 'feed']) expect(screen.getByTestId(`report-section-${domain}`)).toBeTruthy();
    expect(screen.getByTestId('report-attention')).toBeTruthy();
    expect(screen.getByTestId('report-quality')).toBeTruthy();
    await press('report-pdf');
    expect(shareReportPdf).toHaveBeenCalledWith(expect.anything(), 'r-nov', '2026-11', 'Share the report');
  });

  it('keeps per-animal detail closed until asked', async () => {
    await open();
    await waitFor(() => screen.getByTestId('report-detail-feed.low_stock_items'));
    const metrics = REPORT_DETAIL.payload.sections.flatMap((s) => s.metrics as readonly { metricId: string }[]);
    const name = metrics.find((m) => m.metricId === 'feed.low_stock_items')!;
    const row = (name as unknown as { rows: { label: string }[] }).rows[0]!.label;
    expect(screen.queryByText(row)).toBeNull();
    await press('report-detail-feed.low_stock_items');
    expect(screen.getByText(row)).toBeTruthy();
  });

  it('shows no money and no update without the permissions', async () => {
    await open({ permissions: ['reports.read'] });
    await waitFor(() => screen.getByTestId('report-summary'));
    expect(screen.queryByTestId('report-section-finance')).toBeNull();
    expect(screen.queryByTestId('report-row-finance.net_cash_flow')).toBeNull();
    expect(screen.queryByTestId('report-update')).toBeNull();
    expect(screen.getByTestId('report-pdf')).toBeTruthy();
  });

  it('prepares a month that has no report and shows it being prepared', async () => {
    const { sent } = await open();
    await waitFor(() => screen.getByTestId('report-summary'));
    await press('report-older');
    await press('report-make');
    await waitFor(() => screen.getByTestId('report-pending'));
    expect(sent[0]!.url).toMatch(/\/reports\/monthly$/);
    expect(sent[0]!.body).toEqual({ month: '2026-10' });
    expect(screen.queryByTestId('report-pdf')).toBeNull();
  });

  it('asks for a rebuild with refresh', async () => {
    const { sent } = await open();
    await waitFor(() => screen.getByTestId('report-update'));
    await press('report-update');
    expect(sent[0]!.body).toEqual({ month: '2026-11', refresh: true });
  });

  it('picks a month from the sheet, offers a retry for a failed one', async () => {
    await open();
    await waitFor(() => screen.getByTestId('report-summary'));
    await press('report-month');
    await press('report-month-2026-09');
    await waitFor(() => screen.getByTestId('report-failed'));
    expect(screen.getByText('The PDF could not be created.')).toBeTruthy();
    expect(screen.getByTestId('report-make')).toBeTruthy();
  });

  it('says why it cannot prepare: plan, then permission', async () => {
    await open({ features: [], months: [{ month: '2026-10', report: null }] });
    await waitFor(() => screen.getByTestId('report-plan-blocked'));
    await press('report-plan-cta');
    expect(mockPush).toHaveBeenCalledWith('/subscription');
    expect(screen.queryByTestId('report-make')).toBeNull();
  });

  it('tells a reader without create who can', async () => {
    await open({ permissions: ['reports.read'], months: [{ month: '2026-10', report: null }] });
    await waitFor(() => screen.getByText('Ask the farm owner or a manager to prepare it.'));
    expect(screen.queryByTestId('report-make')).toBeNull();
  });

  it('has an empty state before the first finished month', async () => {
    await open({ months: [] });
    await waitFor(() => screen.getByTestId('report-empty'));
  });

  it('shows one offline message with one retry', async () => {
    await open({ offline: true });
    await waitFor(() => screen.getByTestId('report-error'));
    expect(screen.getByText('Reports need a connection')).toBeTruthy();
    expect(screen.getAllByTestId('state-action')).toHaveLength(1);
  });

  it('reads nothing without reports.read', async () => {
    const { reads } = await open({ permissions: ['cattle.read'] });
    await act(async () => {});
    expect(reads.filter((url) => url.includes('/reports'))).toEqual([]);
  });

  it('renders in Bangla, dark, at 200% font', async () => {
    await open({}, { locale: 'bn', fontScale: 2, scheme: 'dark' });
    await waitFor(() => screen.getByTestId('report-summary'));
    expect(screen.getByText('নজর দিতে হবে')).toBeTruthy();
    expect(screen.queryByText('Needs attention')).toBeNull();
  });
});
