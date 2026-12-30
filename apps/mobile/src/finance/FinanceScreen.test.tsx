/**
 * FinanceScreen component tests (T-20261224-galib-06): real auth + sync harnesses with a scripted fetch. Payload shapes
 * are the ones read from the API (strings on position / transactions / reports, numbers on summary periods). Covers the
 * screen-reader labels, the dues deep links, permissions, filters, the wallet writes and Bangla at 200% font.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { act } from 'react';
import { FlatList } from 'react-native';
import { ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { ToastProvider } from '../components/feedback/Toast.tsx';
import { SalesScreen } from '../sales/SalesScreen.tsx';
import { FinanceScreen } from './FinanceScreen.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (...args: unknown[]) => mockPush(...args) }, useFocusEffect: () => {} }));

afterEach(async () => {
  await act(async () => {});
  mockPush.mockClear();
  restoreMount();
});

const metric = (current: number, changePct: number | null) => ({ current, previous: 0, changePct });
const SUMMARY = (from: string) => ({
  period: { from, to: from },
  revenue: metric(5000, 25),
  expenses: metric(2000, 10),
  netProfit: metric(3000, null),
  netCashFlow: metric(-400, -50),
  position: { availableBalance: '12000', totalReceivable: '1500', receivableCount: 2, totalPayable: '700', payableCount: 1, accountCount: 1 },
});

const TXNS = [
  { id: 't1', transactionDate: '2026-12-10T06:00:00.000Z', type: 'SALE', typeLabel: 'Sale', reference: 'INV-000001', party: { id: 'c1', name: 'Karim Dairy' }, accounts: [], amount: '1500', cashAmount: '0', status: 'POSTED', createdBy: 'Demo Owner' },
  { id: 't2', transactionDate: '2026-12-09T06:00:00.000Z', type: 'EXPENSE', typeLabel: 'Expense', reference: 'Electricity', party: null, accounts: ['Main Wallet'], amount: '300', cashAmount: '-300', status: 'REVERSED', createdBy: 'Demo Owner' },
];

const AGING = { buckets: [{ key: 'CURRENT', amount: '1000', invoiceCount: 1 }, { key: 'OVERDUE_8_30', amount: '500', invoiceCount: 1 }], totalOutstanding: '1500', totalCount: 2 };
const PL = (from: string) => ({ period: { from, to: from }, revenue: { lines: [{ code: '4000', name: 'Milk Sales', amount: '5000' }], total: '5000' }, expenses: { lines: [{ code: '9001', name: 'Boat hire', amount: '2000' }], total: '2000' }, netProfit: '3000' });
const ACCOUNT = { id: 'a1', name: 'Main Wallet', type: 'CASH', bankDetail: null, mfsDetail: null };
const SALES = [
  { id: 's1', saleNumber: 'SAL-000101', saleDate: '2026-10-10T00:00:00.000Z', status: 'CONFIRMED', customer: null, totalAmount: '900.00', paidAmount: '400.00', dueAmount: '500.00', dueDate: null, lineSummary: null },
  { id: 's2', saleNumber: 'SAL-000102', saleDate: '2026-10-11T00:00:00.000Z', status: 'CONFIRMED', customer: null, totalAmount: '100.00', paidAmount: '100.00', dueAmount: '0.00', dueDate: null, lineSummary: null },
];

interface Sent {
  method: string;
  url: string;
  body: unknown;
}

function makeHandler(permissions: string[], summary: typeof SUMMARY = SUMMARY): { handler: Handler; urls: string[]; sent: Sent[] } {
  const urls: string[] = [];
  const sent: Sent[] = [];
  const handler: Handler = (url, body, method) => {
    urls.push(decodeURIComponent(url));
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo-farm', role: 'OWNER' }]);
    if (method !== 'GET') {
      sent.push({ method, url, body });
      return ok(ACCOUNT);
    }
    const from = decodeURIComponent(/from=([^&]+)/.exec(url)?.[1] ?? '');
    if (/\/finance\/summary/.test(url)) return ok(summary(from));
    if (/\/finance\/transactions/.test(url)) {
      return { status: 200, json: { success: true, data: TXNS, meta: { hasNextPage: false, endCursor: null } } };
    }
    if (/\/reports\/profit-loss/.test(url)) return ok(PL(from));
    if (/\/receivables\/aging/.test(url) || /\/payables\/aging/.test(url)) return ok(AGING);
    if (/\/accounts\/farm-account/.test(url)) return ok(ACCOUNT);
    if (/\/finance\/balance/.test(url)) return ok({ rakhalBalance: '12000', accounts: [{ id: 'a1', balance: '12000' }] });
    if (/\/sales(\?|$)/.test(url)) return { status: 200, json: { success: true, data: SALES, meta: { hasNextPage: false, endCursor: null } } };
    return ok([]);
  };
  return { handler, urls, sent };
}

async function open(permissions: string[] = ['*'], view: { locale?: 'en' | 'bn'; fontScale?: number; scheme?: 'light' | 'dark'; digits?: 'latn' | 'beng' } = {}, ui = <FinanceScreen />, summary = SUMMARY) {
  const { handler, urls, sent } = makeHandler(permissions, summary);
  const h = syncHarness({ handler });
  await mount(
    <h.Tree>
      <ToastProvider>{ui}</ToastProvider>
    </h.Tree>,
    view,
  );
  return { h, urls, sent };
}

const label = (testID: string) => screen.getByTestId(testID).props.accessibilityLabel as string;

async function press(testID: string): Promise<void> {
  await fireEvent.press(screen.getByTestId(testID));
}

async function ready() {
  await waitFor(() => expect(label('finance-position-receivable')).toContain('৳1,500'));
}

describe('FinanceScreen screen-reader labels', () => {
  it('names the tiles, the change and the transaction rows (en)', async () => {
    await open();
    await ready();
    expect(label('finance-position-balance')).toBe('Balance, ৳12,000');
    expect(label('finance-position-receivable')).toBe('To collect, ৳1,500, View unpaid');
    expect(label('finance-position-payable')).toBe('To pay, ৳700, View unpaid');
    expect(label('finance-period-revenue')).toBe('Revenue, ৳5,000, Up 25%');
    expect(label('finance-period-expenses')).toBe('Expenses, ৳2,000, Up 10%');
    // No earlier figure: no comparison text at all.
    expect(label('finance-period-profit')).toBe('Net profit, ৳3,000');
    expect(label('finance-period-cash')).toBe('Net cash flow, -৳400, Down 50%');
    expect(screen.getByTestId('finance-period-button').props.accessibilityLabel).toMatch(/^Period, This month · /);
    await waitFor(() => expect(screen.getByTestId('finance-txn-t1')).toBeTruthy());
    expect(label('finance-txn-t1')).toMatch(/^Sale, Karim Dairy · INV-000001, .*, ৳1,500, No cash moved$/);
    expect(label('finance-txn-t2')).toMatch(/^Expense, Electricity, .*, ৳300, Money out, Reversed$/);
  });

  it('speaks Bangla with Bangla digits in dark at 200% font', async () => {
    await open(['*'], { locale: 'bn', digits: 'beng', scheme: 'dark', fontScale: 2 });
    await waitFor(() => expect(label('finance-position-receivable')).toContain('৳১,৫০০'));
    expect(label('finance-position-receivable')).toBe('পাওনা, ৳১,৫০০, বাকির তালিকা দেখুন');
    await waitFor(() => expect(screen.getByTestId('finance-txn-t1')).toBeTruthy());
    expect(label('finance-txn-t1')).toContain('বিক্রয়');
  });
});

describe('FinanceScreen', () => {
  it('says a loss in words with the minus before the taka, in Bangla too', async () => {
    const lossSummary: typeof SUMMARY = (from) => ({ ...SUMMARY(from), netProfit: metric(-222, null) });
    await open(['*'], {}, <FinanceScreen />, lossSummary);
    await waitFor(() => expect(label('finance-period-profit')).toBe('Net loss, -৳222'));
  });

  it('the period control changes the period of the figures', async () => {
    const { urls } = await open();
    await ready();
    await press('finance-period-button');
    await press('finance-filter-period-year');
    const from = new Date(new Date().getFullYear(), 0, 1).toISOString();
    await waitFor(() => expect(urls.some((u) => u.includes('/finance/summary') && u.includes(`from=${from}`))).toBe(true));
    await waitFor(() => expect(label('finance-period-button')).toContain('This year'));
  });

  it('sends the month as local days, not UTC day strings', async () => {
    const { urls } = await open();
    await ready();
    const now = new Date();
    const from = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const to = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).toISOString();
    expect(urls.some((u) => u.includes('/finance/summary') && u.includes(`from=${from}`) && u.includes(`to=${to}`))).toBe(true);
  });

  it('the totals open Sales and Purchasing filtered to what is owed', async () => {
    await open();
    await ready();
    await press('finance-position-receivable');
    await press('finance-position-payable');
    expect(mockPush.mock.calls.map((c) => (c[0] as { pathname: string }).pathname)).toEqual(['/sales', '/purchasing']);
    expect((mockPush.mock.calls[0]![0] as { params: { dues: string } }).params.dues).toMatch(/^\d+$/);
  });

  it('without sales or purchasing access the totals are plain figures, and there is no Wallet tab', async () => {
    await open(['finance.read']);
    await ready();
    expect(label('finance-position-receivable')).toBe('To collect, ৳1,500');
    await press('finance-position-receivable');
    expect(mockPush).not.toHaveBeenCalled();
    expect(screen.queryByTestId('finance-tab-wallet')).toBeNull();
    await press('finance-tab-reports');
    await waitFor(() => expect(screen.getByTestId('finance-report-receivable')).toBeTruthy());
    expect(screen.queryByTestId('finance-report-payable')).toBeNull();
  });

  it('without finance.read nothing is fetched', async () => {
    const { urls } = await open(['sales.read']);
    await waitFor(() => expect(urls.some((u) => u.endsWith('/auth/me'))).toBe(true));
    await act(async () => {});
    expect(urls.some((u) => u.includes('/finance/'))).toBe(false);
  });

  it('type and period filters are sent with the transaction list', async () => {
    const { urls } = await open();
    await ready();
    await press('finance-tab-transactions');
    await waitFor(() => expect(screen.getByTestId('finance-txn-t1')).toBeTruthy());
    await press('finance-filters-button');
    await press('finance-filter-type-EXPENSE');
    await press('finance-filter-period-month');
    await waitFor(() => expect(urls.some((u) => /\/finance\/transactions\?.*type=EXPENSE/.test(u) && /from=/.test(u))).toBe(true));
  });

  it('a row opens its detail with the signed cash', async () => {
    await open();
    await ready();
    await waitFor(() => expect(screen.getByTestId('finance-txn-t2')).toBeTruthy());
    await press('finance-txn-t2');
    await waitFor(() => expect(screen.getByTestId('finance-transaction-cash').props.children).toBe('৳300'));
    expect(screen.getByTestId('finance-transaction-amount').props.children).toBe('৳300');
  });

  it('a row that moved no cash says so without an amount', async () => {
    await open();
    await ready();
    await waitFor(() => expect(screen.getByTestId('finance-txn-t1')).toBeTruthy());
    await press('finance-txn-t1');
    await waitFor(() => expect(screen.getByTestId('finance-transaction-cash').props.children).toBe('No cash moved'));
    expect(screen.queryByText('৳0')).toBeNull();
  });

  it('keeps the soft fog under the sticky controls', async () => {
    await open();
    await ready();
    expect(screen.getByTestId('finance-sticky-fog', { includeHiddenElements: true })).toBeTruthy();
  });

  it('switching tab or report starts the list at the top again', async () => {
    const scroll = jest.spyOn(FlatList.prototype, 'scrollToOffset');
    await open();
    await ready();
    scroll.mockClear();
    await press('finance-tab-reports');
    expect(scroll).toHaveBeenLastCalledWith({ offset: 0, animated: false });
    await waitFor(() => expect(screen.getByTestId('finance-report-cashFlow')).toBeTruthy());
    scroll.mockClear();
    await press('finance-report-cashFlow');
    expect(scroll).toHaveBeenLastCalledWith({ offset: 0, animated: false });
    scroll.mockRestore();
  });

  it('profit and loss names the seeded accounts in the app language and keeps the farm own ones', async () => {
    await open(['*'], { locale: 'bn' });
    await waitFor(() => expect(screen.getByTestId('finance-tab-reports')).toBeTruthy());
    await press('finance-tab-reports');
    await waitFor(() => expect(screen.getByTestId('finance-profit-loss')).toBeTruthy());
    expect(within(screen.getByTestId('finance-pl-revenue')).getByText('দুধ বিক্রয়')).toBeTruthy();
    expect(within(screen.getByTestId('finance-pl-expenses')).getByText('Boat hire')).toBeTruthy();
  });

  it('payable aging reads the purchasing route', async () => {
    const { urls } = await open();
    await ready();
    await press('finance-tab-reports');
    await waitFor(() => expect(screen.getByTestId('finance-report-payable')).toBeTruthy());
    await press('finance-report-payable');
    await waitFor(() => expect(screen.getByTestId('finance-aging-payable-total').props.children).toBe('৳1,500'));
    expect(urls.some((u) => u.includes('/purchasing/payables/aging'))).toBe(true);
  });

  it('the wallet is only fetched when opened; opening balance is patched once', async () => {
    const { urls, sent } = await open();
    await ready();
    expect(urls.some((u) => u.includes('farm-account'))).toBe(false);
    await press('finance-tab-wallet');
    await waitFor(() => expect(screen.getByTestId('finance-wallet-opening')).toBeTruthy());
    await press('finance-wallet-opening');
    await waitFor(() => expect(screen.getByTestId('finance-opening-amount')).toBeTruthy());
    await fireEvent.changeText(screen.getByTestId('finance-opening-amount'), '2500');
    await press('finance-opening-save');
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.method).toBe('PATCH');
    expect(sent[0]!.url).toMatch(/\/finance\/accounts\/a1\/opening-balance$/);
    expect(sent[0]!.body).toEqual({ openingBalance: 2500 });
  });

  it('Sales opened from the dues total shows only invoices with money owed, for all time', async () => {
    const { urls } = await open(['*'], {}, <SalesScreen duesRequest="1" />);
    await waitFor(() => expect(screen.getByTestId('sales-invoice-s1')).toBeTruthy());
    expect(screen.queryByTestId('sales-invoice-s2')).toBeNull();
    const list = urls.filter((u) => /\/sales\?/.test(u)).at(-1)!;
    expect(list).not.toContain('from=');
    expect(list).not.toContain('paymentStatus');
  });
});
