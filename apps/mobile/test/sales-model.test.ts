import { test } from 'node:test';
import assert from 'node:assert/strict';
import { messages } from '../src/i18n/messages.ts';
import {
  DEFAULT_SALES_FILTERS,
  DISPATCH_FILTERS,
  INVOICE_DISPLAY_KEY,
  INVOICE_FILTERS,
  LINE_TYPE_KEY,
  SALES_TABS,
  activeFilterCount,
  barFraction,
  bucketLabel,
  buildReceiptBody,
  buildReceiveBody,
  canCancelDispatch,
  canConfirmReceipt,
  canReceive,
  dispatchQuery,
  emptyReceipt,
  emptyReceive,
  granularityFor,
  invoiceDisplay,
  invoiceQuery,
  parseDispatchRow,
  parseDispatchSummary,
  parseInvoiceRow,
  parseSalesSummary,
  reverseAction,
  shortfall,
  summaryQuery,
  validateReceipt,
  validateReceive,
  visibleSalesTabs,
} from '../src/sales/sales-model.ts';

const TODAY = '2026-12-22';

// A real `GET /sales` row (decimal amounts arrive as strings).
const SALE = {
  id: 's1',
  saleNumber: 'SAL-0001',
  saleDate: '2026-12-20T00:00:00.000Z',
  status: 'CONFIRMED',
  customer: { id: 'c1', name: 'Karim' },
  totalAmount: '1500.00',
  paidAmount: '500.00',
  dueAmount: '1000.00',
  paymentStatus: 'PARTIALLY_PAID',
  dueDate: '2026-12-30T00:00:00.000Z',
  lineSummary: { type: 'MILK', description: 'Milk 30 L', quantity: '30' },
};

test('parseInvoiceRow reads string amounts and the nested buyer and line', () => {
  const row = parseInvoiceRow(SALE)!;
  assert.equal(row.number, 'SAL-0001');
  assert.equal(row.date, '2026-12-20');
  assert.equal(row.total, 1500);
  assert.equal(row.paid, 500);
  assert.equal(row.due, 1000);
  assert.equal(row.customerName, 'Karim');
  assert.equal(row.lineType, 'MILK');
  assert.equal(row.lineDescription, 'Milk 30 L');
});

test('parseInvoiceRow survives a walk-in sale, a missing line and junk', () => {
  const row = parseInvoiceRow({ id: 's2', customer: null, lineSummary: null, status: 'WEIRD' })!;
  assert.equal(row.customerName, null);
  assert.equal(row.lineType, null);
  assert.equal(row.status, 'CONFIRMED');
  assert.equal(row.total, 0);
  assert.equal(parseInvoiceRow(null), null);
  assert.equal(parseInvoiceRow({ no: 'id' }), null);
});

test('invoice badge follows the status first, then the amounts', () => {
  const live = parseInvoiceRow(SALE)!;
  assert.equal(invoiceDisplay(live, TODAY), 'partial');
  assert.equal(invoiceDisplay({ ...live, status: 'CANCELLED' }, TODAY), 'cancelled');
  assert.equal(invoiceDisplay({ ...live, status: 'REFUNDED' }, TODAY), 'refunded');
  assert.equal(invoiceDisplay({ ...live, status: 'PARTIALLY_REFUNDED' }, TODAY), 'refunded');
  assert.equal(invoiceDisplay({ ...live, paid: 0, due: 1500 }, TODAY), 'unpaid');
  assert.equal(invoiceDisplay({ ...live, paid: 1500, due: 0 }, TODAY), 'paid');
  assert.equal(invoiceDisplay({ ...live, paid: 0, due: 1500, dueDate: '2026-12-01' }, TODAY), 'overdue');
});

test('receive is offered only on a live sale with a balance; cancel vs refund follows the money taken', () => {
  const live = parseInvoiceRow(SALE)!;
  assert.equal(canReceive(live), true);
  assert.equal(canReceive({ ...live, due: 0 }), false);
  assert.equal(canReceive({ ...live, status: 'CANCELLED' }), false);
  assert.equal(canReceive({ ...live, status: 'DRAFT' }), false);
  assert.equal(reverseAction(live), 'refund');
  assert.equal(reverseAction({ ...live, paid: 0 }), 'cancel');
  assert.equal(reverseAction({ ...live, status: 'CANCELLED' }), null);
  assert.equal(reverseAction({ ...live, status: 'REFUNDED' }), null);
});

test('summary parses the KPI metrics, trend, product mix and top buyers', () => {
  const summary = parseSalesSummary({
    period: {},
    previousPeriod: {},
    kpis: {
      totalSales: { current: '1500', previous: '0', changePct: null },
      totalInvoices: { current: 2, previous: 1, changePct: 100 },
      paidAmount: { current: '500', previous: '0', changePct: null },
      outstanding: { current: '1000', previous: '0', changePct: null },
    },
    trend: [{ bucket: '2026-12-20', amount: '1500' }, { bucket: 5 }],
    byProduct: [{ lineType: 'MILK', amount: '1500', sharePct: 100 }, { lineType: 'ALIEN', amount: '1' }],
    topBuyers: [{ customerId: 'c1', name: 'Karim', amount: '1500', invoiceCount: 2 }],
  })!;
  assert.equal(summary.totalSales.current, 1500);
  assert.equal(summary.invoices.changePct, 100);
  assert.equal(summary.outstanding.current, 1000);
  assert.deepEqual(summary.trend, [{ bucket: '2026-12-20', amount: 1500 }]);
  assert.equal(summary.byProduct.length, 1);
  assert.deepEqual(summary.topBuyers, [{ id: 'c1', name: 'Karim', amount: 1500, invoices: 2 }]);
  assert.equal(parseSalesSummary({}), null);
  assert.equal(parseSalesSummary(null), null);
});

test('bar fraction never leaves 0..1; bucket label is short', () => {
  assert.equal(barFraction(50, 100), 0.5);
  assert.equal(barFraction(500, 100), 1);
  assert.equal(barFraction(-5, 100), 0);
  assert.equal(barFraction(5, 0), 0);
  assert.equal(barFraction(Number.NaN, 10), 0);
  assert.equal(bucketLabel('2026-12-20'), '12-20');
  assert.equal(bucketLabel('2026-12'), '2026-12');
});

test('queries: list filters go on the wire, defaults send nothing extra, trend granularity follows the period', () => {
  const base = invoiceQuery('', DEFAULT_SALES_FILTERS, null, TODAY);
  assert.equal(base.limit, 20);
  assert.equal(base.q, undefined);
  assert.equal(base.paymentStatus, undefined);
  assert.equal(base.from, '2026-12-01T00:00:00.000Z');
  assert.equal(base.to, '2026-12-22T23:59:59.999Z');
  const q = invoiceQuery(' karim ', { ...DEFAULT_SALES_FILTERS, invoice: 'OVERDUE', period: 'all' }, 'CUR', TODAY);
  assert.equal(q.q, 'karim');
  assert.equal(q.paymentStatus, 'OVERDUE');
  assert.equal(q.cursor, 'CUR');
  assert.equal(q.from, undefined);
  const d = dispatchQuery('', { ...DEFAULT_SALES_FILTERS, dispatch: 'PENDING' }, null, TODAY);
  assert.equal(d.status, 'PENDING');
  assert.equal(granularityFor('month'), 'day');
  assert.equal(granularityFor('days30'), 'day');
  assert.equal(granularityFor('year'), 'month');
  assert.deepEqual(summaryQuery('month', TODAY), { from: '2026-12-01T00:00:00.000Z', to: '2026-12-22T23:59:59.999Z', granularity: 'day' });
});

test('filter count only counts what the open tab uses', () => {
  const f = { ...DEFAULT_SALES_FILTERS, invoice: 'PAID' as const, dispatch: 'CANCELLED' as const };
  assert.equal(activeFilterCount(DEFAULT_SALES_FILTERS, 'invoices'), 0);
  assert.equal(activeFilterCount(f, 'invoices'), 1);
  assert.equal(activeFilterCount(f, 'dispatches'), 1);
  assert.equal(activeFilterCount(f, 'overview'), 0);
  assert.equal(activeFilterCount({ ...f, period: 'year' }, 'invoices'), 2);
});

test('tabs follow permissions: Invoices need sales.read, Dispatches need finance.read', () => {
  assert.deepEqual(visibleSalesTabs(true, true), ['overview', 'invoices', 'dispatches']);
  assert.deepEqual(visibleSalesTabs(true, false), ['overview', 'invoices']);
  assert.deepEqual(visibleSalesTabs(false, true), ['dispatches']);
  assert.deepEqual(visibleSalesTabs(false, false), []);
});

// A real `GET /buyers/dispatches` row: litres are numbers, the buyer is nested.
const DISPATCH = {
  id: 'd1',
  dispatchNumber: 'DSP-0001',
  buyerId: 'b1',
  buyer: { id: 'b1', name: 'Dairy Co' },
  dispatchedAt: '2026-12-21T06:00:00.000Z',
  volumeDispatchedL: 100,
  volumeReceivedL: null,
  driverName: null,
  calculatedAmount: 6000,
  saleId: null,
  status: 'PENDING',
};

test('parseDispatchRow and summary', () => {
  const row = parseDispatchRow(DISPATCH)!;
  assert.equal(row.number, 'DSP-0001');
  assert.equal(row.buyerName, 'Dairy Co');
  assert.equal(row.date, '2026-12-21');
  assert.equal(row.litres, 100);
  assert.equal(row.received, null);
  assert.equal(row.status, 'PENDING');
  assert.equal(parseDispatchRow({ ...DISPATCH, status: 'DELIVERED', volumeReceivedL: 98 })!.received, 98);
  assert.equal(parseDispatchRow({ ...DISPATCH, status: '???' })!.status, 'PENDING');
  assert.equal(parseDispatchRow({}), null);
  assert.deepEqual(
    parseDispatchSummary({ total: 3, delivered: { count: 1, pct: 33 }, inTransit: { count: 1, pct: 33 }, cancelled: { count: 1, pct: 33 } }),
    { total: 3, delivered: 1, inTransit: 1, cancelled: 1 },
  );
  assert.equal(parseDispatchSummary(7), null);
});

test('dispatch actions: a cancelled dispatch is final', () => {
  assert.equal(canConfirmReceipt({ status: 'PENDING' }), true);
  assert.equal(canConfirmReceipt({ status: 'DELIVERED' }), true);
  assert.equal(canConfirmReceipt({ status: 'CANCELLED' }), false);
  assert.equal(canCancelDispatch({ status: 'PENDING' }), true);
  assert.equal(canCancelDispatch({ status: 'CANCELLED' }), false);
});

test('receive form: defaults to what is owed, cannot exceed it, no future date, body shape', () => {
  const draft = emptyReceive(1000, TODAY);
  assert.equal(draft.amount, 1000);
  assert.equal(draft.method, 'CASH');
  assert.deepEqual(validateReceive(draft, 1000, TODAY), {});
  assert.equal(validateReceive({ ...draft, amount: null }, 1000, TODAY).amount, 'sales.err.amount');
  assert.equal(validateReceive({ ...draft, amount: 0 }, 1000, TODAY).amount, 'sales.err.amount');
  assert.equal(validateReceive({ ...draft, amount: 1000.01 }, 1000, TODAY).amount, 'sales.err.overpay');
  assert.equal(validateReceive({ ...draft, date: '2026-12-23' }, 1000, TODAY).date, 'sales.err.dateFuture');
  assert.equal(validateReceive({ ...draft, date: '' }, 1000, TODAY).date, 'sales.err.date');
  assert.deepEqual(buildReceiveBody(draft), { amount: 1000, method: 'CASH', transactionDate: TODAY });
  assert.deepEqual(buildReceiveBody({ ...draft, method: 'MFS', reference: '  TX1 ' }), { amount: 1000, method: 'MFS', transactionDate: TODAY, referenceNumber: 'TX1' });
  assert.equal(emptyReceive(0, TODAY).amount, null);
});

test('receipt form: starts from what was sent, zero is allowed, shortfall shows the gap, body shape', () => {
  const row = parseDispatchRow(DISPATCH)!;
  const draft = emptyReceipt(row);
  assert.equal(draft.litres, 100);
  assert.deepEqual(validateReceipt(draft), {});
  assert.deepEqual(validateReceipt({ ...draft, litres: 0 }), {});
  assert.equal(validateReceipt({ ...draft, litres: null }).litres, 'sales.err.litres');
  assert.equal(validateReceipt({ ...draft, litres: -1 }).litres, 'sales.err.litres');
  assert.deepEqual(buildReceiptBody({ litres: 98.5, driver: ' Rahim ' }), { volumeReceivedL: 98.5, driverName: 'Rahim' });
  assert.deepEqual(buildReceiptBody({ litres: 98, driver: '' }), { volumeReceivedL: 98 });
  assert.equal(shortfall(100, 98), 2);
  assert.equal(shortfall(100, 101.5), -1.5);
  assert.equal(shortfall(100, null), 0);
});

test('every key the Sales model points at exists in English and Bangla', () => {
  const keys = [
    ...SALES_TABS.map((x) => x.labelKey),
    ...INVOICE_FILTERS.map((x) => x.labelKey),
    ...DISPATCH_FILTERS.map((x) => x.labelKey),
    ...Object.values(INVOICE_DISPLAY_KEY),
    ...Object.values(LINE_TYPE_KEY),
  ];
  for (const key of keys) {
    assert.ok(messages.en[key], `en ${key}`);
    assert.ok(messages.bn[key], `bn ${key}`);
  }
});
