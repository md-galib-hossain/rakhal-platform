import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FILTERS,
  activeFilterCount,
  buildExpenseBody,
  buildListQuery,
  buildPayBody,
  buildPurchaseBody,
  buildSupplierBody,
  canVoidExpense,
  emptyExpense,
  emptyLine,
  emptyPay,
  emptyPurchase,
  filterSuppliers,
  hasErrors,
  newIdempotencyKey,
  num,
  parseExpenseRow,
  parsePage,
  parsePayments,
  parsePurchaseDetail,
  parsePurchaseRow,
  parseSummary,
  parseSupplierRow,
  payDisplay,
  periodRange,
  purchaseOwed,
  purchaseTotal,
  supplierTotals,
  validateExpense,
  validatePay,
  validatePurchase,
  validateSupplier,
  type PurchaseDraft,
} from '../src/purchasing/purchasing-model.ts';

const TODAY = '2026-12-21';

function draftWith(patch: Partial<PurchaseDraft> = {}): PurchaseDraft {
  const base = emptyPurchase(TODAY);
  const line = { ...emptyLine('FEED'), itemId: 'f1', itemName: 'Wheat bran', unit: 'kg', qty: 10, unitCost: 25 };
  return { ...base, lines: [line], supplierId: 's1', supplierName: 'Karim', ...patch };
}

test('amounts arrive as decimal strings and parse once', () => {
  assert.equal(num('110.50'), 110.5);
  assert.equal(num(''), 0);
  assert.equal(num(null), 0);
  assert.equal(num(7), 7);
});

test('a purchase row keeps the joined supplier name, due date and derived payment figures', () => {
  const row = parsePurchaseRow({
    id: 'p1',
    purchaseNumber: 'PUR-000871',
    supplierId: 's1',
    supplierName: 'Karim Feeds',
    purchaseDate: '2026-12-01T00:00:00.000Z',
    status: 'CONFIRMED',
    totalAmount: '30000',
    paidAmount: '20000.00',
    outstanding: '10000.00',
    dueDate: '2026-12-31T00:00:00.000Z',
    _count: { lines: 2 },
  });
  assert.ok(row);
  assert.equal(row.number, 'PUR-000871');
  assert.equal(row.supplierName, 'Karim Feeds');
  assert.equal(row.date, '2026-12-01');
  assert.equal(row.total, 30000);
  assert.equal(row.paid, 20000);
  assert.equal(row.outstanding, 10000);
  assert.equal(row.lineCount, 2);
  assert.equal(parsePurchaseRow({ nope: true }), null);
});

test('W1: a purchase part-paid at the counter reads Part paid, not Unpaid', () => {
  const row = { voided: false, paid: 20000, outstanding: 10000, dueDate: '2026-12-31T00:00:00.000Z' };
  assert.equal(payDisplay(row, TODAY), 'partial');
});

test('payment display: paid, unpaid, overdue (past due beats partial), voided', () => {
  assert.equal(payDisplay({ voided: false, paid: 500, outstanding: 0, dueDate: null }, TODAY), 'paid');
  assert.equal(payDisplay({ voided: false, paid: 0, outstanding: 500, dueDate: null }, TODAY), 'unpaid');
  assert.equal(payDisplay({ voided: false, paid: 0, outstanding: 500, dueDate: '2026-12-20T00:00:00.000Z' }, TODAY), 'overdue');
  assert.equal(payDisplay({ voided: false, paid: 100, outstanding: 400, dueDate: '2026-12-20T00:00:00.000Z' }, TODAY), 'overdue');
  assert.equal(payDisplay({ voided: false, paid: 0, outstanding: 500, dueDate: '2026-12-21T00:00:00.000Z' }, TODAY), 'unpaid'); // due today is not late
  assert.equal(payDisplay({ voided: true, paid: 0, outstanding: 500, dueDate: null }, TODAY), 'voided');
});

test('expense rows carry payment state and payable id (W4: no guessing from the first 100 payables)', () => {
  const row = parseExpenseRow({
    id: 'e1',
    category: 'UTILITIES',
    description: 'Electricity',
    expenseDate: '2026-12-02T00:00:00.000Z',
    amount: '1200',
    paidAmount: '0.00',
    outstanding: '1200.00',
    payableId: 'pay1',
    dueDate: null,
    voidedAt: null,
  });
  assert.ok(row);
  assert.equal(row.payableId, 'pay1');
  assert.equal(row.outstanding, 1200);
  assert.equal(row.voided, false);
});

test('W7: HEALTH and BREEDING expenses cannot be voided from Purchasing', () => {
  const mk = (category: string, voidedAt: string | null = null) =>
    parseExpenseRow({ id: 'e', category, description: 'x', expenseDate: '2026-12-01', amount: '1', voidedAt })!;
  assert.equal(canVoidExpense(mk('HEALTH')), false);
  assert.equal(canVoidExpense(mk('BREEDING')), false);
  assert.equal(canVoidExpense(mk('OTHER')), true);
  assert.equal(canVoidExpense(mk('OTHER', '2026-12-03T00:00:00.000Z')), false);
});

test('detail lines come with item name, kind and unit; the payable id rides along', () => {
  const d = parsePurchaseDetail({
    id: 'p1',
    purchaseNumber: 'PUR-1',
    purchaseDate: '2026-12-01T00:00:00.000Z',
    status: 'CONFIRMED',
    totalAmount: '110',
    paidAmount: '0.00',
    outstanding: '110.00',
    lines: [{ id: 'l1', itemKind: 'MEDICINE', itemName: 'Oxytet', itemUnit: 'mL', quantity: '5', unitCost: '22', totalAmount: '110' }],
    payable: { id: 'pay1', dueDate: '2026-12-30T00:00:00.000Z' },
  });
  assert.ok(d);
  assert.equal(d.payableId, 'pay1');
  assert.equal(d.dueDate, '2026-12-30T00:00:00.000Z');
  assert.deepEqual(d.lines[0], { id: 'l1', kind: 'MEDICINE', name: 'Oxytet', unit: 'mL', quantity: 5, unitCost: 22, total: 110 });
});

test('payment history rows parse oldest-first as the API sends them', () => {
  const list = parsePayments([
    { paymentId: 'a', amount: '300', method: 'CASH', transactionDate: '2026-12-05T00:00:00.000Z', referenceNumber: 'R1' },
    { paymentId: 'b', amount: '200', method: 'MFS', transactionDate: '2026-12-06T00:00:00.000Z', referenceNumber: null },
  ]);
  assert.deepEqual(list.map((p) => [p.id, p.amount, p.reference]), [['a', 300, 'R1'], ['b', 200, null]]);
  assert.deepEqual(parsePayments('nope'), []);
});

test('cursor pages: next cursor only while the server says there is more', () => {
  const more = parsePage([{ id: 'p1', purchaseNumber: 'A' }], { hasNextPage: true, endCursor: 'c1' }, parsePurchaseRow);
  assert.equal(more.hasMore, true);
  assert.equal(more.nextCursor, 'c1');
  const last = parsePage([{ id: 'p1', purchaseNumber: 'A' }], { hasNextPage: false, endCursor: 'c1' }, parsePurchaseRow);
  assert.equal(last.hasMore, false);
  assert.equal(last.nextCursor, null);
});

test('period ranges are ISO date-times; "all" starts in 2000', () => {
  assert.deepEqual(periodRange('month', TODAY), { from: '2026-12-01T00:00:00.000Z', to: '2026-12-21T23:59:59.999Z' });
  assert.equal(periodRange('days30', TODAY).from, '2026-11-22T00:00:00.000Z');
  assert.equal(periodRange('year', TODAY).from, '2026-01-01T00:00:00.000Z');
  assert.equal(periodRange('all', TODAY).from, '2000-01-01T00:00:00.000Z');
});

test('list query carries search, payment status and period; defaults add no payment filter', () => {
  const q = buildListQuery('  PUR-9 ', { period: 'days30', payment: 'OVERDUE' }, 'cur1', TODAY);
  assert.equal(q.search, 'PUR-9');
  assert.equal(q.paymentStatus, 'OVERDUE');
  assert.equal(q.cursor, 'cur1');
  assert.equal(q.sortOrder, 'desc');
  const d = buildListQuery('', DEFAULT_FILTERS, null, TODAY);
  assert.equal(d.search, undefined);
  assert.equal(d.paymentStatus, undefined);
  assert.equal(d.cursor, undefined);
  assert.equal(buildListQuery('', { period: 'all', payment: 'ALL' }, null, TODAY).from, undefined);
});

test('filter count: the default period is not a filter', () => {
  assert.equal(activeFilterCount(DEFAULT_FILTERS), 0);
  assert.equal(activeFilterCount({ period: 'year', payment: 'PAID' }), 2);
});

test('summary KPIs read the real shape ({ current, previous, changePct } for every figure)', () => {
  const metric = (current: number) => ({ current, previous: 2, changePct: 100 });
  assert.deepEqual(
    parseSummary({ kpis: { totalPurchases: metric(5000), paidAmount: metric(3000), payable: metric(2000), purchaseOrders: metric(4) } }),
    { totalPurchases: 5000, paid: 3000, payable: 2000, orders: 4 },
  );
  assert.equal(parseSummary({}), null);
});

test('record purchase: totals, owed per payment mode', () => {
  const d = draftWith();
  assert.equal(purchaseTotal(d), 250);
  assert.equal(purchaseOwed({ ...d, payMode: 'FULL' }), 0);
  assert.equal(purchaseOwed({ ...d, payMode: 'CREDIT' }), 250);
  assert.equal(purchaseOwed({ ...d, payMode: 'PART', paidAmount: 100 }), 150);
  assert.equal(purchaseTotal({ ...d, lines: [{ ...d.lines[0]!, qty: 0.1, unitCost: 0.2 }, { ...d.lines[0]!, key: 'x', qty: 0.1, unitCost: 0.2 }] }), 0.04);
});

test('record purchase: a valid cash purchase has no errors and sends paidAmount = total', () => {
  const d = draftWith({ supplierId: null, supplierName: '' });
  assert.equal(hasErrors(validatePurchase(d, TODAY)), false);
  const body = buildPurchaseBody(d);
  assert.equal(body.paidAmount, 250);
  assert.equal(body.supplierId, undefined);
  assert.equal(body.purchaseDate, TODAY);
  assert.deepEqual(body.lines, [{ quantity: 10, unitCost: 25, feedItemId: 'f1' }]);
});

test('record purchase: credit and part-paid need a supplier (they create a debt)', () => {
  assert.equal(validatePurchase(draftWith({ payMode: 'CREDIT', supplierId: null }), TODAY).supplier, 'purchasing.err.supplierForCredit');
  assert.equal(validatePurchase(draftWith({ payMode: 'PART', paidAmount: 100, supplierId: null }), TODAY).supplier, 'purchasing.err.supplierForCredit');
  assert.equal(validatePurchase(draftWith({ payMode: 'FULL', supplierId: null }), TODAY).supplier, undefined);
});

test('record purchase: credit sends no paidAmount and the due date; part sends the amount', () => {
  const credit = buildPurchaseBody(draftWith({ payMode: 'CREDIT', dueDate: '2026-12-30' }));
  assert.equal(credit.paidAmount, undefined);
  assert.equal(credit.dueDate, '2026-12-30');
  assert.equal(credit.supplierId, 's1');
  const part = buildPurchaseBody(draftWith({ payMode: 'PART', paidAmount: 100 }));
  assert.equal(part.paidAmount, 100);
});

test('record purchase: part amount must be above 0 and below the total', () => {
  assert.equal(validatePurchase(draftWith({ payMode: 'PART', paidAmount: 0 }), TODAY).paid, 'purchasing.err.partAmount');
  assert.equal(validatePurchase(draftWith({ payMode: 'PART', paidAmount: 250 }), TODAY).paid, 'purchasing.err.partAmount');
  assert.equal(validatePurchase(draftWith({ payMode: 'PART', paidAmount: 249 }), TODAY).paid, undefined);
});

test('record purchase: line rules (item, quantity, cost, medicine expiry) and a future date', () => {
  const bad = draftWith({ date: '2026-12-22' });
  bad.lines = [{ ...emptyLine('MEDICINE'), key: 'm1' }];
  const e = validatePurchase(bad, TODAY);
  assert.equal(e.date, 'purchasing.err.dateFuture');
  assert.deepEqual(e.lines.m1, { item: 'purchasing.err.item', qty: 'purchasing.err.qty', cost: 'purchasing.err.cost', expiry: 'purchasing.err.expiry' });
  assert.equal(validatePurchase({ ...bad, lines: [] }, TODAY).form, 'purchasing.err.noLines');
});

test('record purchase: a medicine line sends the expiry and batch code, equipment uses equipmentId', () => {
  const d = draftWith();
  d.lines = [
    { ...emptyLine('MEDICINE'), itemId: 'm1', qty: 2, unitCost: 50, expiryDate: '2027-06-01', batchCode: ' B-7 ' },
    { ...emptyLine('EQUIPMENT'), itemId: 'q1', qty: 1, unitCost: 900 },
  ];
  const body = buildPurchaseBody(d);
  assert.deepEqual(body.lines, [
    { quantity: 2, unitCost: 50, medicineId: 'm1', expiryDate: '2027-06-01', batchCode: 'B-7' },
    { quantity: 1, unitCost: 900, equipmentId: 'q1' },
  ]);
});

test('expense: required fields, credit needs a supplier, body drops the due date when paid now', () => {
  const d = { ...emptyExpense(TODAY), description: ' Electricity ', amount: 1200 };
  assert.deepEqual(validateExpense(d, TODAY), {});
  assert.deepEqual(buildExpenseBody(d), { category: 'OTHER', description: 'Electricity', amount: 1200, expenseDate: TODAY });
  assert.equal(validateExpense({ ...d, paidNow: false }, TODAY).supplier, 'purchasing.err.supplierForCredit');
  const credit = buildExpenseBody({ ...d, paidNow: false, supplierId: 's1', dueDate: '2026-12-30' });
  assert.equal(credit.dueDate, '2026-12-30');
  assert.equal(credit.supplierId, 's1');
  const empty = validateExpense({ ...emptyExpense(TODAY) }, TODAY);
  assert.equal(empty.description, 'purchasing.err.description');
  assert.equal(empty.amount, 'purchasing.err.amount');
});

test('pay: defaults to the amount owed, cannot exceed it, sends method and reference', () => {
  const d = emptyPay(10000, TODAY);
  assert.equal(d.amount, 10000);
  assert.deepEqual(validatePay(d, 10000, TODAY), {});
  assert.equal(validatePay({ ...d, amount: 10000.01 }, 10000, TODAY).amount, 'purchasing.err.overpay');
  assert.equal(validatePay({ ...d, amount: 0 }, 10000, TODAY).amount, 'purchasing.err.amount');
  assert.equal(validatePay({ ...d, date: '2026-12-22' }, 10000, TODAY).date, 'purchasing.err.dateFuture');
  assert.deepEqual(buildPayBody({ ...d, amount: 300, method: 'MFS', reference: ' TX9 ' }), {
    amount: 300,
    method: 'MFS',
    transactionDate: TODAY,
    referenceNumber: 'TX9',
  });
});

test('suppliers: parse, search by name or phone, totals', () => {
  const rows = [
    { id: 'a', name: 'AgroTech BD', phone: '+8801933445566', totalPurchases: '100', payable: '0', status: 'ACTIVE' },
    { id: 'b', name: 'Karim Feeds', phone: null, totalPurchases: '500', payable: '250.50', status: 'ACTIVE' },
  ].map(parseSupplierRow).filter((r) => r !== null);
  assert.equal(filterSuppliers(rows, 'karim').length, 1);
  assert.equal(filterSuppliers(rows, '01933445566').length, 1);
  assert.equal(filterSuppliers(rows, '').length, 2);
  assert.deepEqual(supplierTotals(rows), { count: 2, payable: 250.5, withBalance: 1 });
});

test('supplier form: name required, phone digits only, body omits empty fields', () => {
  assert.equal(validateSupplier({ name: ' ', contact: '', phone: '', category: '', notes: '' }).name, 'purchasing.err.supplierName');
  assert.equal(validateSupplier({ name: 'A', contact: '', phone: 'abc', category: '', notes: '' }).phone, 'purchasing.err.phone');
  assert.equal(validateSupplier({ name: 'A', contact: '', phone: '+880 1711-000000', category: '', notes: '' }).phone, undefined);
  assert.deepEqual(buildSupplierBody({ name: ' A ', contact: '', phone: '017', category: '', notes: '' }), { name: 'A', phone: '017' });
});

test('idempotency keys are unique per attempt', () => {
  assert.notEqual(newIdempotencyKey(), newIdempotencyKey());
  assert.match(newIdempotencyKey(), /^[0-9a-f-]{36}$/);
});
