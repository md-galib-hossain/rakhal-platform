/**
 * SalesScreen component tests (T-20261222-galib-12): mounted over the real auth + sync harnesses with a scripted fetch.
 * Payloads use the REAL shapes read from the API (decimal strings on sales, numbers on dispatches, `kpis` /
 * `trend` / `byProduct` / `topBuyers` on the summary). Covers the status words, the receive call and its
 * Idempotency-Key, cancel / refund gating by role, the dispatch receipt PATCH, the pinned footers
 * (LESSONS 2026-12-16), the no-access state and Bangla at 200% font.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { act } from 'react';
import { fail, ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { ToastProvider } from '../components/feedback/Toast.tsx';
import { SalesScreen } from './SalesScreen.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(restoreMount);

const SALES = [
  {
    id: 's1',
    saleNumber: 'SAL-000101',
    saleDate: '2026-12-10T00:00:00.000Z',
    status: 'CONFIRMED',
    customer: { id: 'c1', name: 'Karim Dairy' },
    totalAmount: '1500.00',
    paidAmount: '500.00',
    dueAmount: '1000.00',
    paymentStatus: 'PARTIALLY_PAID',
    dueDate: '2099-01-01T00:00:00.000Z',
    lineSummary: { type: 'MILK', description: 'Milk 30 L', quantity: '30' },
  },
  {
    id: 's2',
    saleNumber: 'SAL-000102',
    saleDate: '2026-12-11T00:00:00.000Z',
    status: 'CONFIRMED',
    customer: null,
    totalAmount: '800.00',
    paidAmount: '0.00',
    dueAmount: '800.00',
    paymentStatus: 'UNPAID',
    dueDate: null,
    lineSummary: { type: 'MANURE', description: 'Manure 2 t', quantity: '2' },
  },
  {
    id: 's3',
    saleNumber: 'SAL-000103',
    saleDate: '2026-12-12T00:00:00.000Z',
    status: 'CANCELLED',
    customer: { id: 'c1', name: 'Karim Dairy' },
    totalAmount: '300.00',
    paidAmount: '0.00',
    dueAmount: '300.00',
    paymentStatus: 'UNPAID',
    dueDate: null,
    lineSummary: { type: 'MILK', description: 'Milk 10 L', quantity: '10' },
  },
];

const SUMMARY = {
  period: { from: '2026-12-01', to: '2026-12-22' },
  previousPeriod: { from: '2026-11-01', to: '2026-11-22' },
  kpis: {
    totalSales: { current: '2600', previous: '0', changePct: null },
    totalInvoices: { current: 3, previous: 0, changePct: null },
    paidAmount: { current: '500', previous: '0', changePct: null },
    outstanding: { current: '1800', previous: '0', changePct: null },
  },
  trend: [
    { bucket: '2026-12-10', amount: '1500' },
    { bucket: '2026-12-11', amount: '800' },
  ],
  byProduct: [
    { lineType: 'MILK', amount: '1800', sharePct: 69 },
    { lineType: 'MANURE', amount: '800', sharePct: 31 },
  ],
  topBuyers: [{ customerId: 'c1', name: 'Karim Dairy', amount: '1800', invoiceCount: 2 }],
};

const DISPATCHES = [
  {
    id: 'd1',
    dispatchNumber: 'DSP-000001',
    buyerId: 'b1',
    buyer: { id: 'b1', name: 'Milk Vita' },
    dispatchedAt: '2026-12-20T06:00:00.000Z',
    volumeDispatchedL: 100,
    volumeReceivedL: null,
    driverName: null,
    calculatedAmount: 6000,
    saleId: null,
    status: 'PENDING',
    cancelledAt: null,
  },
  {
    id: 'd2',
    dispatchNumber: 'DSP-000002',
    buyerId: 'b1',
    buyer: { id: 'b1', name: 'Milk Vita' },
    dispatchedAt: '2026-12-19T06:00:00.000Z',
    volumeDispatchedL: 80,
    volumeReceivedL: 79,
    driverName: 'Rahim',
    calculatedAmount: 4800,
    saleId: 's9',
    status: 'DELIVERED',
    cancelledAt: null,
  },
];

const DISPATCH_SUMMARY = { total: 2, delivered: { count: 1, pct: 50 }, inTransit: { count: 1, pct: 50 }, cancelled: { count: 0, pct: 0 } };

function listReply(list: unknown[]) {
  return {
    status: 200,
    json: { success: true, data: list, meta: { count: list.length, limit: 20, hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null } },
  };
}

interface Opts {
  permissions?: string[];
  failReceive?: boolean;
}

interface Sent {
  method: string;
  url: string;
  body: unknown;
}

function makeHandler(opts: Opts = {}): { handler: Handler; urls: string[]; sent: Sent[] } {
  const perms = opts.permissions ?? ['*'];
  const urls: string[] = [];
  const sent: Sent[] = [];
  const handler: Handler = (url, body, method) => {
    urls.push(url);
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions: perms });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo-farm', role: 'OWNER' }]);
    if (method !== 'GET') {
      if (opts.failReceive && /\/sales\/s1\/payments$/.test(url)) return fail(400, 'Payment exceeds the outstanding amount');
      sent.push({ method, url, body });
      if (/\/buyers$/.test(url)) return ok({ id: 'b9', name: 'Karim Sweets', phone: null, basePricePerLitre: 70 });
      return ok({ id: 'new' });
    }
    if (/\/sales\/summary/.test(url)) return ok(SUMMARY);
    if (/\/sales\/s1\/payments$/.test(url)) {
      return ok([{ paymentId: 'x1', amount: '500', method: 'CASH', transactionDate: '2026-12-10T00:00:00.000Z', referenceNumber: 'RCPT-9', financialAccountId: 'a1' }]);
    }
    if (/\/sales\/s\d+\/payments$/.test(url)) return ok([]);
    if (/\/sales(\?|$)/.test(url)) return listReply(SALES);
    if (/\/buyers(\?|$)/.test(url)) return listReply([{ id: 'b1', name: 'Milk Vita', phone: '01711000111', basePricePerLitre: 62.5 }]);
    if (/\/finance\/income\/categories/.test(url)) return ok([{ id: 'k1', name: 'Subsidy', isSystem: false, farmId: 'farm-1' }]);
    if (/\/buyers\/dispatches\/summary/.test(url)) return ok(DISPATCH_SUMMARY);
    if (/\/buyers\/dispatches(\?|$)/.test(url)) return listReply(DISPATCHES);
    return ok([]);
  };
  return { handler, urls, sent };
}

async function open(opts: Opts = {}, view: { locale?: 'en' | 'bn'; fontScale?: number } = {}) {
  const { handler, urls, sent } = makeHandler(opts);
  const h = syncHarness({ handler });
  await mount(
    <h.Tree>
      <ToastProvider>
        <SalesScreen />
      </ToastProvider>
    </h.Tree>,
    { locale: view.locale ?? 'en', fontScale: view.fontScale ?? 1 },
  );
  return { h, urls, sent };
}

async function tapUntil(tap: () => void, check: () => void, tries = 4): Promise<void> {
  let lastError: unknown = null;
  for (let i = 0; i < tries; i += 1) {
    tap();
    try {
      await waitFor(check, { timeout: 1500 });
      return;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

/** True when a ScrollView sits between the node and the root: an action in there scrolls away (LESSONS 2026-12-16). */
function hasScrollAncestor(node: { parent: unknown }): boolean {
  type Fiber = { type?: unknown; parent: Fiber | null };
  let cur = (node as Fiber).parent;
  while (cur) {
    if (cur.type === 'RCTScrollView') return true;
    cur = cur.parent;
  }
  return false;
}

async function openInvoices(opts: Opts = {}) {
  const ctx = await open(opts);
  await waitFor(() => expect(screen.getByTestId('sales-tab-invoices')).toBeTruthy());
  fireEvent.press(screen.getByTestId('sales-tab-invoices'));
  await waitFor(() => expect(screen.getByTestId('sales-invoice-s1')).toBeTruthy());
  return ctx;
}

describe('SalesScreen', () => {
  it('opens on the overview with the four figures, product mix and top buyer', async () => {
    const { urls } = await open();
    await waitFor(() => expect(screen.getByTestId('sales-kpis-total-value')).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId('sales-kpis-invoices-value').props.children).toBe('3'));
    expect(within(screen.getByTestId('sales-by-product')).getByText(/Milk · 69%/)).toBeTruthy();
    expect(within(screen.getByTestId('sales-top-buyers')).getByText('Karim Dairy')).toBeTruthy();
    const summaryUrl = decodeURIComponent(urls.find((u) => /\/sales\/summary/.test(u))!);
    expect(summaryUrl).toMatch(/from=\d{4}-\d{2}-01T00:00:00\.000Z/);
    expect(summaryUrl).toMatch(/granularity=day/);
  });

  it('Invoices tab shows real status words, the buyer, and a cancelled sale as Cancelled', async () => {
    const { urls } = await openInvoices();
    expect(within(screen.getByTestId('sales-invoice-s1')).getByText('Part paid')).toBeTruthy();
    expect(within(screen.getByTestId('sales-invoice-s2')).getByText('Unpaid')).toBeTruthy();
    expect(within(screen.getByTestId('sales-invoice-s3')).getByText('Cancelled')).toBeTruthy();
    expect(within(screen.getByTestId('sales-invoice-s1')).getByText(/Karim Dairy/)).toBeTruthy();
    expect(within(screen.getByTestId('sales-invoice-s2')).getByText(/Walk-in buyer/)).toBeTruthy();
    const label = screen.getByTestId('sales-invoice-s1').props.accessibilityLabel as string;
    expect(label).toContain('SAL-000101');
    expect(label).toContain('Part paid');
    expect(label).toMatch(/Owed/);
    expect(label).toMatch(/1,500/);
    expect(urls.some((u) => /\/sales\?.*sortOrder=desc/.test(u))).toBe(true);
  });

  it('search and the payment filter are sent to the server', async () => {
    const { urls } = await openInvoices();
    fireEvent.changeText(screen.getByTestId('sales-search'), 'karim');
    await waitFor(() => expect(urls.some((u) => /\/sales\?.*q=karim/.test(u))).toBe(true), { timeout: 3000 });
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-filters-button')),
      () => expect(screen.getByTestId('sales-filter-pay-OVERDUE')).toBeTruthy(),
    );
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-filter-pay-OVERDUE')),
      () => expect(urls.some((u) => /\/sales\?.*paymentStatus=OVERDUE/.test(u))).toBe(true),
    );
    expect(within(screen.getByTestId('sales-filters-button')).getByText('1')).toBeTruthy();
  });

  it('invoice detail shows the figures and payment history; owner can Receive and Refund a part-paid sale', async () => {
    await openInvoices();
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-invoice-s1')),
      () => expect(screen.getByTestId('sales-detail-receive')).toBeTruthy(),
    );
    await waitFor(() => expect(within(screen.getByTestId('sales-detail-payments')).getByText('৳500')).toBeTruthy());
    expect(within(screen.getByTestId('sales-detail-payments')).getByText(/Cash/)).toBeTruthy();
    expect(screen.getByTestId('sales-detail-due').props.children).toBe('৳1,000');
    expect(screen.getByTestId('sales-detail-reverse')).toBeTruthy();
    expect(hasScrollAncestor(screen.getByTestId('sales-detail-receive'))).toBe(false);
  });

  it('an unpaid sale offers Cancel, a cancelled sale offers no action', async () => {
    const { sent } = await openInvoices();
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-invoice-s2')),
      () => expect(screen.getByTestId('sales-detail-reverse')).toBeTruthy(),
    );
    expect(within(screen.getByTestId('sales-detail-reverse')).getByText('Cancel sale')).toBeTruthy();
    expect(sent).toHaveLength(0);
  });

  it('a cancelled sale has no Receive and no reverse action', async () => {
    await openInvoices();
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-invoice-s3')),
      () => expect(screen.getByTestId('sales-detail-status')).toBeTruthy(),
    );
    expect(screen.queryByTestId('sales-detail-receive')).toBeNull();
    expect(screen.queryByTestId('sales-detail-reverse')).toBeNull();
  });

  it('Receive posts ONE atomic call to the sale with an Idempotency-Key and the amount owed', async () => {
    const { h, sent } = await openInvoices();
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-invoice-s1')),
      () => expect(screen.getByTestId('sales-detail-receive')).toBeTruthy(),
    );
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-detail-receive')),
      () => expect(screen.getByTestId('sales-receive-submit')).toBeTruthy(),
    );
    expect(hasScrollAncestor(screen.getByTestId('sales-receive-submit'))).toBe(false);
    expect(screen.getByTestId('sales-receive-due').props.children).toBe('৳1,000');
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-receive-submit')),
      () => expect(sent.length).toBeGreaterThan(0),
    );
    expect(sent).toHaveLength(1);
    expect(sent[0]!.method).toBe('POST');
    expect(sent[0]!.url).toMatch(/\/sales\/s1\/payments$/);
    expect(sent[0]!.body).toMatchObject({ amount: 1000, method: 'CASH' });
    const req = h.api.requests.find((r) => r.method === 'POST' && /\/sales\/s1\/payments/.test(r.url))!;
    expect(req.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('a failed receive keeps the sheet open and shows the server message', async () => {
    const { sent } = await openInvoices({ failReceive: true });
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-invoice-s1')),
      () => expect(screen.getByTestId('sales-detail-receive')).toBeTruthy(),
    );
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-detail-receive')),
      () => expect(screen.getByTestId('sales-receive-submit')).toBeTruthy(),
    );
    fireEvent.press(screen.getByTestId('sales-receive-submit'));
    await waitFor(() => expect(screen.getByText('Payment exceeds the outstanding amount')).toBeTruthy());
    expect(screen.getByTestId('sales-receive-submit')).toBeTruthy();
    expect(sent).toHaveLength(0);
  });

  it('a read-only role (sales.read) can look but has no Receive, no reverse and no Dispatches tab', async () => {
    await openInvoices({ permissions: ['sales.read'] });
    expect(screen.queryByTestId('sales-tab-dispatches')).toBeNull();
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-invoice-s1')),
      () => expect(screen.getByTestId('sales-detail-status')).toBeTruthy(),
    );
    expect(screen.queryByTestId('sales-detail-receive')).toBeNull();
    expect(screen.queryByTestId('sales-detail-reverse')).toBeNull();
  });

  it('a manager (sales.create, no finance.reverse) can Receive but not Refund', async () => {
    await openInvoices({ permissions: ['sales.read', 'sales.create'] });
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-invoice-s1')),
      () => expect(screen.getByTestId('sales-detail-receive')).toBeTruthy(),
    );
    expect(screen.queryByTestId('sales-detail-reverse')).toBeNull();
  });

  it('a worker without sales.read gets the no-access state and no sales request', async () => {
    const { urls } = await open({ permissions: ['milk.read'] });
    await waitFor(() => expect(screen.getByTestId('permission-denied')).toBeTruthy());
    expect(urls.some((u) => /\/sales/.test(u))).toBe(false);
  });

  it('Dispatches tab lists dispatches and shows the in-transit and delivered counts', async () => {
    await open();
    await waitFor(() => expect(screen.getByTestId('sales-tab-dispatches')).toBeTruthy());
    fireEvent.press(screen.getByTestId('sales-tab-dispatches'));
    await waitFor(() => expect(screen.getByTestId('sales-dispatch-d1')).toBeTruthy());
    expect(within(screen.getByTestId('sales-dispatch-d1')).getByText('In transit')).toBeTruthy();
    expect(within(screen.getByTestId('sales-dispatch-d2')).getByText('Delivered')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('sales-dispatch-kpis-delivered-value').props.children).toBe('1'));
  });

  it('Confirm receipt PATCHes the litres with an Idempotency-Key and the driver', async () => {
    const { h, sent } = await open();
    await waitFor(() => expect(screen.getByTestId('sales-tab-dispatches')).toBeTruthy());
    fireEvent.press(screen.getByTestId('sales-tab-dispatches'));
    await waitFor(() => expect(screen.getByTestId('sales-dispatch-d1')).toBeTruthy());
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-dispatch-d1')),
      () => expect(screen.getByTestId('sales-dispatch-receipt')).toBeTruthy(),
    );
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-dispatch-receipt')),
      () => expect(screen.getByTestId('sales-receipt-submit')).toBeTruthy(),
    );
    expect(hasScrollAncestor(screen.getByTestId('sales-receipt-submit'))).toBe(false);
    fireEvent.changeText(screen.getByTestId('sales-receipt-driver'), 'Rahim');
    await waitFor(() => expect(screen.getByTestId('sales-receipt-driver').props.value).toBe('Rahim'));
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-receipt-submit')),
      () => expect(sent.length).toBeGreaterThan(0),
    );
    expect(sent).toHaveLength(1);
    expect(sent[0]!.method).toBe('PATCH');
    expect(sent[0]!.url).toMatch(/\/buyers\/dispatches\/d1\/receipt$/);
    expect(sent[0]!.body).toMatchObject({ volumeReceivedL: 100, driverName: 'Rahim' });
    const req = h.api.requests.find((r) => r.method === 'PATCH')!;
    expect(req.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('renders in Bangla at 200% font with real words, never a raw key', async () => {
    await open({}, { locale: 'bn', fontScale: 2 });
    await waitFor(() => expect(screen.getByTestId('sales-tab-invoices')).toBeTruthy());
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-tab-invoices')),
      () => expect(screen.getByTestId('sales-invoice-s1')).toBeTruthy(),
    );
    const label = screen.getByTestId('sales-invoice-s1').props.accessibilityLabel as string;
    expect(label).toContain('SAL-000101');
    expect(label).not.toMatch(/sales\./);
    expect(within(screen.getByTestId('sales-invoice-s1')).getByText('আংশিক পরিশোধ')).toBeTruthy();
  });
  it('New sale is offered only to roles that can record a sale', async () => {
    await open({ permissions: ['sales.read'] });
    await waitFor(() => expect(screen.getByTestId('sales-tab-invoices')).toBeTruthy());
    expect(screen.queryByTestId('sales-new')).toBeNull();
  });

  it('a sales.create role sees manure, stock and animal but not milk or other income', async () => {
    await open({ permissions: ['sales.read', 'sales.create'] });
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-new')),
      () => expect(screen.getByTestId('sales-sell-manure')).toBeTruthy(),
    );
    expect(screen.getByTestId('sales-sell-stock')).toBeTruthy();
    expect(screen.getByTestId('sales-sell-animal')).toBeTruthy();
    expect(screen.queryByTestId('sales-sell-milk')).toBeNull();
    expect(screen.queryByTestId('sales-sell-income')).toBeNull();
  });

  it('Manure sale: an empty form posts nothing; a valid one posts ONE call with an Idempotency-Key', async () => {
    const { h, sent } = await open();
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-new')),
      () => expect(screen.getByTestId('sales-sell-manure')).toBeTruthy(),
    );
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-sell-manure')),
      () => expect(screen.getByTestId('sales-manure-save')).toBeTruthy(),
    );
    expect(hasScrollAncestor(screen.getByTestId('sales-manure-save'))).toBe(false);
    fireEvent.press(screen.getByTestId('sales-manure-save'));
    await waitFor(() => expect(screen.getAllByText('Enter an amount above zero.').length).toBeGreaterThan(0));
    expect(sent).toHaveLength(0);
    fireEvent.changeText(screen.getByTestId('sales-manure-total'), '800');
    await waitFor(() => expect(screen.getByTestId('sales-manure-total').props.value).toBe('800'));
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-manure-save')),
      () => expect(sent.length).toBeGreaterThan(0),
    );
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toMatch(/\/sales\/manure$/);
    expect(sent[0]!.body).toMatchObject({ totalAmount: 800 });
    expect(sent[0]!.body).not.toHaveProperty('amountReceived');
    const req = h.api.requests.find((r) => r.method === 'POST' && /\/sales\/manure/.test(r.url))!;
    expect(req.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('Other income: pick a category, enter an amount, post to /finance/income', async () => {
    const { sent } = await open();
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-new')),
      () => expect(screen.getByTestId('sales-sell-income')).toBeTruthy(),
    );
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-sell-income')),
      () => expect(screen.getByTestId('sales-income-category')).toBeTruthy(),
    );
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-income-category')),
      () => expect(screen.getByText('Subsidy')).toBeTruthy(),
    );
    await tapUntil(
      () => fireEvent.press(screen.getByText('Subsidy')),
      () => expect(screen.getAllByText('Subsidy').length).toBeGreaterThan(0),
    );
    fireEvent.changeText(screen.getByTestId('sales-income-amount'), '5000');
    await waitFor(() => expect(screen.getByTestId('sales-income-amount').props.value).toBe('5000'));
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-income-save')),
      () => expect(sent.length).toBeGreaterThan(0),
    );
    expect(sent[0]!.url).toMatch(/\/finance\/income$/);
    expect(sent[0]!.body).toMatchObject({ categoryId: 'k1', amount: 5000 });
  });

  it('Milk sale: the buyer price is prefilled per litre, editable, and sent with the dispatch', async () => {
    const { sent } = await open();
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-new')),
      () => expect(screen.getByTestId('sales-sell-milk')).toBeTruthy(),
    );
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-sell-milk')),
      () => expect(screen.getByTestId('sales-milk-buyer')).toBeTruthy(),
    );
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-milk-buyer')),
      () => expect(screen.getByTestId('sales-milk-buyer-sheet-b1')).toBeTruthy(),
    );
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-milk-buyer-sheet-b1')),
      () => expect(screen.getByTestId('sales-milk-rate').props.value).toBe('62.5'),
    );
    fireEvent.changeText(screen.getByTestId('sales-milk-litres'), '40');
    await waitFor(() => expect(screen.getByTestId('sales-milk-total').props.children).toBe('৳2,500'));
    fireEvent.changeText(screen.getByTestId('sales-milk-rate'), '65');
    await waitFor(() => expect(screen.getByTestId('sales-milk-total').props.children).toBe('৳2,600'));
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-milk-save')),
      () => expect(sent.length).toBeGreaterThan(0),
    );
    expect(sent[0]!.url).toMatch(/\/milk\/dispatch$/);
    expect(sent[0]!.body).toMatchObject({ buyerId: 'b1', volumeDispatchedL: 40, pricePerLitre: 65 });
  });

  it('a new buyer can be added from the picker and is selected with their price', async () => {
    const { sent } = await open();
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-new')),
      () => expect(screen.getByTestId('sales-sell-milk')).toBeTruthy(),
    );
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-sell-milk')),
      () => expect(screen.getByTestId('sales-milk-buyer')).toBeTruthy(),
    );
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-milk-buyer')),
      () => expect(screen.getByTestId('sales-milk-buyer-sheet-add')).toBeTruthy(),
    );
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('sales-milk-buyer-sheet-add')),
      () => expect(screen.getByTestId('sales-buyer-form-save')).toBeTruthy(),
    );
    expect(hasScrollAncestor(screen.getByTestId('sales-buyer-form-save'))).toBe(false);
    await fireEvent.changeText(screen.getByTestId('sales-buyer-form-name'), 'Karim Sweets');
    await fireEvent.changeText(screen.getByTestId('sales-buyer-form-rate'), '70');
    await waitFor(() => expect(screen.getByTestId('sales-buyer-form-rate').props.value).toBe('70'));
    await fireEvent.press(screen.getByTestId('sales-buyer-form-save'));
    await act(async () => {});
    await waitFor(() => expect(screen.getByTestId('sales-milk-rate').props.value).toBe('70'));
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body).toMatchObject({ name: 'Karim Sweets', buyerType: 'LOCAL_TRADER', basePricePerLitre: 70 });
  }, 20_000);

});
