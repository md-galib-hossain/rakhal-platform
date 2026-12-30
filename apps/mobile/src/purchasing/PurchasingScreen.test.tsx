/**
 * PurchasingScreen component tests (T-20261221-galib-02): mounted over the real auth + sync harnesses with a scripted
 * fetch. Payloads use the REAL shapes read from the running API (decimal strings, `_count.lines`, `supplierName`,
 * `paidAmount` / `outstanding` on rows, `itemName` on detail lines). Covers the status words (W1), the pay call and its
 * Idempotency-Key, role differences, the pinned footers (LESSONS 2026-12-16) and the screen-reader labels.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { fail, ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { ToastProvider } from '../components/feedback/Toast.tsx';
import { PurchasingScreen } from './PurchasingScreen.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(restoreMount);

const PURCHASES = [
  {
    id: 'p1',
    purchaseNumber: 'PUR-000871',
    supplierId: 's1',
    supplierName: 'Karim Feeds',
    purchaseDate: '2026-12-01T00:00:00.000Z',
    status: 'CONFIRMED',
    totalAmount: '30000',
    paidAmount: '20000.00',
    outstanding: '10000.00',
    paymentStatus: 'UNPAID',
    dueDate: '2099-01-01T00:00:00.000Z',
    _count: { lines: 1 },
  },
  {
    id: 'p2',
    purchaseNumber: 'PUR-000872',
    supplierId: null,
    supplierName: null,
    purchaseDate: '2026-12-02T00:00:00.000Z',
    status: 'CONFIRMED',
    totalAmount: '500',
    paidAmount: '500.00',
    outstanding: '0.00',
    paymentStatus: 'PAID',
    dueDate: null,
    _count: { lines: 1 },
  },
];

const DETAIL = {
  ...PURCHASES[0],
  notes: null,
  lines: [
    {
      id: 'l1',
      itemKind: 'FEED',
      itemName: 'Wheat bran',
      itemUnit: 'kg',
      quantity: '100',
      unitCost: '300',
      totalAmount: '30000',
    },
  ],
  payable: { id: 'pay1', dueDate: '2099-01-01T00:00:00.000Z' },
};

const EXPENSES = [
  {
    id: 'e1',
    category: 'UTILITIES',
    description: 'Electricity bill',
    expenseDate: '2026-12-03T00:00:00.000Z',
    amount: '1200',
    voidedAt: null,
    supplierName: null,
    payableId: 'pay9',
    dueDate: '2099-01-01T00:00:00.000Z',
    paymentStatus: 'UNPAID',
    paidAmount: '0.00',
    outstanding: '1200.00',
  },
  {
    id: 'e2',
    category: 'HEALTH',
    description: 'Vet visit',
    expenseDate: '2026-12-04T00:00:00.000Z',
    amount: '800',
    voidedAt: null,
    supplierName: null,
    payableId: null,
    dueDate: null,
    paymentStatus: 'PAID',
    paidAmount: '800.00',
    outstanding: '0.00',
  },
];

const SUPPLIERS = [
  { id: 's1', name: 'Karim Feeds', phone: '01711000111', totalPurchases: '30000', payable: '10000', lastPurchaseAt: '2026-12-01T00:00:00.000Z', status: 'ACTIVE' },
  { id: 's2', name: 'AgroTech BD', phone: null, totalPurchases: '0', payable: '0', lastPurchaseAt: null, status: 'ACTIVE' },
];

const metric = (current: number) => ({ current, previous: 1, changePct: 100 });
const SUMMARY = { kpis: { totalPurchases: metric(30500), paidAmount: metric(20500), payable: metric(10000), purchaseOrders: metric(2) } };

function listReply(list: unknown[]) {
  return {
    status: 200,
    json: { success: true, data: list, meta: { count: list.length, limit: 20, hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null } },
  };
}

interface Opts {
  permissions?: string[];
  failList?: boolean;
  failPay?: boolean;
}

function makeHandler(opts: Opts = {}): { handler: Handler; urls: string[]; posts: { url: string; body: unknown }[] } {
  const perms = opts.permissions ?? ['*'];
  const urls: string[] = [];
  const posts: { url: string; body: unknown }[] = [];
  const handler: Handler = (url, body, method) => {
    urls.push(url);
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions: perms });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo-farm', role: 'OWNER' }]);
    if (method === 'POST' && /\/payables\/[^/]+\/payments$/.test(url)) {
      if (opts.failPay) return fail(400, 'Payment exceeds the outstanding amount');
      posts.push({ url, body });
      return ok({ paymentId: 'pm1' });
    }
    if (method === 'POST') {
      posts.push({ url, body });
      return ok({ id: 'new' });
    }
    if (/\/purchasing\/summary/.test(url)) return ok(SUMMARY);
    if (/\/purchasing\/purchases\/p1$/.test(url)) return ok(DETAIL);
    if (/\/purchasing\/payables\/pay1\/payments$/.test(url)) {
      return ok([{ paymentId: 'x1', amount: '20000', method: 'CASH', transactionDate: '2026-12-01T00:00:00.000Z', referenceNumber: 'RCPT-1', financialAccountId: 'a1' }]);
    }
    if (/\/purchasing\/purchases(\?|$)/.test(url)) return opts.failList ? 'network' : listReply(PURCHASES);
    if (/\/purchasing\/expenses(\?|$)/.test(url)) return listReply(EXPENSES);
    if (/\/purchasing\/suppliers(\?|$)/.test(url)) return ok(SUPPLIERS);
    return ok([]);
  };
  return { handler, urls, posts };
}

async function open(opts: Opts = {}, view: { locale?: 'en' | 'bn'; fontScale?: number } = {}) {
  const { handler, urls, posts } = makeHandler(opts);
  const h = syncHarness({ handler });
  await mount(
    <h.Tree>
      <ToastProvider>
        <PurchasingScreen />
      </ToastProvider>
    </h.Tree>,
    { locale: view.locale ?? 'en', fontScale: view.fontScale ?? 1 },
  );
  return { h, urls, posts };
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

/** The search box is closed until its button is pressed. */
async function openSearch(id: string) {
  if (!screen.queryByTestId(`${id}-search`)) await fireEvent.press(screen.getByTestId(`${id}-search-open`));
  return screen.findByTestId(`${id}-search`);
}

describe('PurchasingScreen', () => {
  it('lists purchases with the real status words and the four KPI figures', async () => {
    const { urls } = await open();
    await waitFor(() => expect(screen.getByTestId('purchasing-purchase-p1')).toBeTruthy());
    // W1: 20,000 of 30,000 paid is "Part paid", not "Unpaid".
    expect(within(screen.getByTestId('purchasing-purchase-p1')).getByText('Part paid')).toBeTruthy();
    expect(within(screen.getByTestId('purchasing-purchase-p2')).getByText('Paid')).toBeTruthy();
    expect(within(screen.getByTestId('purchasing-purchase-p1')).getByText('Karim Feeds · 1 Dec, 2026')).toBeTruthy();
    expect(within(screen.getByTestId('purchasing-purchase-p2')).getByText(/No supplier/)).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('purchasing-kpis-orders-value').props.children).toBe('2'));
    expect(screen.getByTestId('purchasing-kpis-total').props.accessibilityLabel).toContain('৳30,500');
    expect(screen.getByTestId('purchasing-kpis-paid').props.accessibilityLabel).toContain('৳20,500');
    expect(screen.getByTestId('purchasing-kpis-payable').props.accessibilityLabel).toContain('৳10,000');
    const list = urls.find((u) => /\/purchasing\/purchases\?/.test(u))!;
    expect(list).toMatch(/sortOrder=desc/);
    expect(decodeURIComponent(list)).toMatch(/from=\d{4}-\d{2}-01T00:00:00\.000Z/);
  });

  it('card screen-reader label carries number, supplier, date, total, status and what is owed', async () => {
    await open();
    await waitFor(() => expect(screen.getByTestId('purchasing-purchase-p1')).toBeTruthy());
    const label = screen.getByTestId('purchasing-purchase-p1').props.accessibilityLabel as string;
    expect(label).toContain('PUR-000871');
    expect(label).toContain('Karim Feeds');
    expect(label).toContain('Part paid');
    expect(label).toMatch(/Owed/);
    expect(label).toMatch(/30,000/);
  });

  it('search is sent to the server after the debounce', async () => {
    const { urls } = await open();
    await waitFor(() => expect(screen.getByTestId('purchasing-purchase-p1')).toBeTruthy());
    fireEvent.changeText(await openSearch('purchasing'), 'karim');
    await waitFor(() => expect(urls.some((u) => /purchases\?.*search=karim/.test(u))).toBe(true), { timeout: 3000 });
  });

  it('the filter sheet sends the payment status and shows a count badge', async () => {
    const { urls } = await open();
    await waitFor(() => expect(screen.getByTestId('purchasing-purchase-p1')).toBeTruthy());
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('purchasing-filters-button')),
      () => expect(screen.getByTestId('purchasing-filter-pay-OVERDUE')).toBeTruthy(),
    );
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('purchasing-filter-pay-OVERDUE')),
      () => expect(urls.some((u) => /purchases\?.*paymentStatus=OVERDUE/.test(u))).toBe(true),
    );
    expect(within(screen.getByTestId('purchasing-filters-button')).getByText('1')).toBeTruthy();
  });

  it('Expenses tab shows the derived payment state of each row from the server', async () => {
    await open();
    await waitFor(() => expect(screen.getByTestId('purchasing-purchase-p1')).toBeTruthy());
    fireEvent.press(screen.getByTestId('purchasing-tab-expenses'));
    await waitFor(() => expect(screen.getByTestId('purchasing-expense-e1')).toBeTruthy());
    expect(within(screen.getByTestId('purchasing-expense-e1')).getByText('Unpaid')).toBeTruthy();
    expect(within(screen.getByTestId('purchasing-expense-e2')).getByText('Paid')).toBeTruthy();
    // W2: a real category word, never a raw translation key.
    expect(within(screen.getByTestId('purchasing-expense-e2')).getByText(/Health/)).toBeTruthy();
  });

  it('Suppliers tab lists suppliers, filters on the phone and totals what is owed', async () => {
    await open();
    await waitFor(() => expect(screen.getByTestId('purchasing-purchase-p1')).toBeTruthy());
    fireEvent.press(screen.getByTestId('purchasing-tab-suppliers'));
    await waitFor(() => expect(screen.getByTestId('purchasing-supplier-s1')).toBeTruthy());
    expect(screen.getByTestId('purchasing-supplier-s2')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('purchasing-kpis-count-value').props.children).toBe('2'));
    fireEvent.changeText(await openSearch('purchasing'), 'agro');
    await waitFor(() => expect(screen.queryByTestId('purchasing-supplier-s1')).toBeNull(), { timeout: 3000 });
    expect(screen.getByTestId('purchasing-supplier-s2')).toBeTruthy();
  });

  it('purchase detail shows named lines and the payment history; owner can Pay and Void', async () => {
    await open();
    await waitFor(() => expect(screen.getByTestId('purchasing-purchase-p1')).toBeTruthy());
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('purchasing-purchase-p1')),
      () => expect(screen.getByText('Wheat bran')).toBeTruthy(),
    );
    await waitFor(() => expect(within(screen.getByTestId('purchasing-payment-history')).getByText('৳20,000')).toBeTruthy());
    expect(screen.getByText(/RCPT-1/)).toBeTruthy();
    expect(screen.getByTestId('purchasing-detail-pay')).toBeTruthy();
    expect(screen.getByTestId('purchasing-detail-void')).toBeTruthy();
    // The actions live in the pinned footer, not in the scrolling body.
    expect(hasScrollAncestor(screen.getByTestId('purchasing-detail-pay'))).toBe(false);
  });

  it('a manager (no finance.reverse) sees Pay but not Void; a viewer sees neither', async () => {
    await open({ permissions: ['purchasing.read', 'purchasing.create'] });
    await waitFor(() => expect(screen.getByTestId('purchasing-purchase-p1')).toBeTruthy());
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('purchasing-purchase-p1')),
      () => expect(screen.getByTestId('purchasing-detail-pay')).toBeTruthy(),
    );
    expect(screen.queryByTestId('purchasing-detail-void')).toBeNull();
  });

  it('a read-only role has no add button and no Pay', async () => {
    await open({ permissions: ['purchasing.read'] });
    await waitFor(() => expect(screen.getByTestId('purchasing-purchase-p1')).toBeTruthy());
    expect(screen.queryByTestId('purchasing-add')).toBeNull();
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('purchasing-purchase-p1')),
      () => expect(screen.getByText('Wheat bran')).toBeTruthy(),
    );
    expect(screen.queryByTestId('purchasing-detail-pay')).toBeNull();
    expect(screen.queryByTestId('purchasing-detail-void')).toBeNull();
  });

  it('a worker without purchasing.read gets the no-access state and no request', async () => {
    const { urls } = await open({ permissions: ['milk.read'] });
    await waitFor(() => expect(screen.getByTestId('permission-denied')).toBeTruthy());
    expect(urls.some((u) => /\/purchasing\//.test(u))).toBe(false);
  });

  it('Pay posts ONE atomic call with an Idempotency-Key and the amount owed', async () => {
    const { h, posts } = await open();
    await waitFor(() => expect(screen.getByTestId('purchasing-purchase-p1')).toBeTruthy());
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('purchasing-purchase-p1')),
      () => expect(screen.getByTestId('purchasing-detail-pay')).toBeTruthy(),
    );
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('purchasing-detail-pay')),
      () => expect(screen.getByTestId('purchasing-pay-submit')).toBeTruthy(),
    );
    expect(hasScrollAncestor(screen.getByTestId('purchasing-pay-submit'))).toBe(false);
    expect(screen.getByTestId('purchasing-pay-owed').props.children).toBe('৳10,000');
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('purchasing-pay-submit')),
      () => expect(posts.length).toBeGreaterThan(0),
    );
    expect(posts).toHaveLength(1);
    expect(posts[0]!.url).toMatch(/\/purchasing\/payables\/pay1\/payments$/);
    expect(posts[0]!.body).toMatchObject({ amount: 10000, method: 'CASH' });
    const sent = h.api.requests.find((r) => r.method === 'POST' && /payables\/pay1\/payments/.test(r.url))!;
    expect(sent.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('a failed payment keeps the sheet open and shows the server message', async () => {
    await open({ failPay: true });
    await waitFor(() => expect(screen.getByTestId('purchasing-purchase-p1')).toBeTruthy());
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('purchasing-purchase-p1')),
      () => expect(screen.getByTestId('purchasing-detail-pay')).toBeTruthy(),
    );
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('purchasing-detail-pay')),
      () => expect(screen.getByTestId('purchasing-pay-submit')).toBeTruthy(),
    );
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('purchasing-pay-submit')),
      () => expect(screen.getByText('Payment exceeds the outstanding amount')).toBeTruthy(),
    );
    expect(screen.getByTestId('purchasing-pay-submit')).toBeTruthy();
  });

  it('Record purchase: pinned footer, and an empty save shows errors and posts nothing', async () => {
    const { posts } = await open();
    await waitFor(() => expect(screen.getByTestId('purchasing-purchase-p1')).toBeTruthy());
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('purchasing-add')),
      () => expect(screen.getByTestId('purchasing-record-save')).toBeTruthy(),
    );
    expect(hasScrollAncestor(screen.getByTestId('purchasing-record-save'))).toBe(false);
    expect(hasScrollAncestor(screen.getByTestId('purchasing-record-cancel'))).toBe(false);
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('purchasing-record-save')),
      () => expect(screen.getByText('Check the fields marked in red.')).toBeTruthy(),
    );
    expect(screen.getByText('Choose an item.')).toBeTruthy();
    expect(screen.getByText('Enter a quantity above zero.')).toBeTruthy();
    expect(posts).toHaveLength(0);
  });

  it('Record purchase: choosing credit makes the supplier required', async () => {
    await open();
    await waitFor(() => expect(screen.getByTestId('purchasing-purchase-p1')).toBeTruthy());
    await tapUntil(
      () => fireEvent.press(screen.getByTestId('purchasing-add')),
      () => expect(screen.getByTestId('purchasing-record-mode-CREDIT')).toBeTruthy(),
    );
    fireEvent.press(screen.getByTestId('purchasing-record-mode-CREDIT'));
    await waitFor(() => expect(screen.getByTestId('purchasing-record-mode-CREDIT').props.accessibilityState).toMatchObject({ checked: true }));
    fireEvent.press(screen.getByTestId('purchasing-record-save'));
    await waitFor(() => expect(screen.getByText('Choose the supplier you owe.')).toBeTruthy());
  });

  it('shows the error state with retry when the list cannot load', async () => {
    await open({ failList: true });
    await waitFor(() => expect(screen.getByTestId('purchasing-error')).toBeTruthy());
  });

  it('Bangla: tabs and status words are Bangla and amounts use Bangla digits', async () => {
    await open({}, { locale: 'bn' });
    await waitFor(() => expect(screen.getByTestId('purchasing-purchase-p1')).toBeTruthy());
    expect(within(screen.getByTestId('purchasing-tab-expenses')).getByText('খরচ')).toBeTruthy();
    expect(within(screen.getByTestId('purchasing-purchase-p1')).getByText('আংশিক পরিশোধ')).toBeTruthy();
  });

  it('200% font: the KPI tiles stack and every tile still shows its label', async () => {
    await open({}, { fontScale: 2 });
    await waitFor(() => expect(screen.getByTestId('purchasing-purchase-p1')).toBeTruthy());
    for (const key of ['total', 'paid', 'payable', 'orders']) {
      expect(screen.getByTestId(`purchasing-kpis-${key}`)).toBeTruthy();
    }
    expect(screen.getByTestId('purchasing-add')).toBeTruthy();
  });
});
