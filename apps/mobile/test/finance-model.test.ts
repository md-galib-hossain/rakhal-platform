/**
 * Finance model: date ranges (inclusive local days, checked in Dhaka), the parsers against the real payload shapes read
 * from the API (strings on position / transactions / reports, numbers on the summary periods), and the dues filters.
 */
process.env.TZ = 'Asia/Dhaka';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  accountBody,
  changeOf,
  signedMoney,
  draftOf,
  parseAccount,
  parseAging,
  parseBalances,
  parseCashFlow,
  parseProfitLoss,
  parseSummary,
  parseTransaction,
  periodRange,
  transactionQuery,
  typeKey,
  validateAccount,
  visibleFinanceTabs,
  visibleReports,
} from '../src/finance/finance-model.ts';
import { buildListQuery, parseDueExpenseRow, parseDuePurchaseRow } from '../src/purchasing/purchasing-model.ts';
import { invoiceQuery, parseDueInvoiceRow, DEFAULT_SALES_FILTERS } from '../src/sales/sales-model.ts';

// 2026-12-24 02:00 in Dhaka is still the 23rd in UTC: the case a UTC-day range gets wrong.
const NOW = new Date('2026-12-23T20:00:00.000Z');

test('ranges are whole local days, sent as instants', () => {
  assert.deepEqual(periodRange('today', NOW), { from: '2026-12-23T18:00:00.000Z', to: '2026-12-24T17:59:59.999Z' });
  assert.equal(periodRange('month', NOW).from, '2026-11-30T18:00:00.000Z');
  assert.equal(periodRange('week', NOW).from, '2026-12-20T18:00:00.000Z'); // Monday the 21st
  assert.deepEqual(periodRange('lastMonth', NOW), { from: '2026-10-31T18:00:00.000Z', to: '2026-11-30T17:59:59.999Z' });
  assert.equal(periodRange('quarter', NOW).from, '2026-09-30T18:00:00.000Z');
  assert.equal(periodRange('year', NOW).from, '2025-12-31T18:00:00.000Z');
});

test('last month crosses the year', () => {
  const january = new Date('2027-01-10T06:00:00.000Z');
  assert.deepEqual(periodRange('lastMonth', january), { from: '2026-11-30T18:00:00.000Z', to: '2026-12-31T17:59:59.999Z' });
});

test('summary reads numbers for the period and strings for the position', () => {
  const parsed = parseSummary({
    period: { from: '2026-11-30T18:00:00.000Z', to: '2026-12-24T17:59:59.999Z' },
    revenue: { current: 1258608499.5, previous: 0, changePct: null },
    expenses: { current: 806959.25, previous: 4000, changePct: 20074 },
    netProfit: { current: -5, previous: 0, changePct: null },
    netCashFlow: { current: 1369331, previous: -4000, changePct: -34333.3 },
    position: { availableBalance: '1887192', totalReceivable: '2191404335', receivableCount: 740, totalPayable: '1034070', payableCount: 893, accountCount: 796 },
  });
  assert.equal(parsed?.revenue.current, 1258608499.5);
  assert.equal(parsed?.balance, 1887192);
  assert.equal(parsed?.receivable, 2191404335);
  assert.equal(parsed?.from, '2026-11-30T18:00:00.000Z');
  assert.equal(parseSummary({}), null);
});

test('change: a rising cost is bad, a rising income is good, no earlier figure is quiet', () => {
  assert.equal(changeOf(10, false)?.tone, 'good');
  assert.equal(changeOf(10, true)?.tone, 'bad');
  assert.equal(changeOf(-10, true)?.tone, 'good');
  assert.deepEqual(changeOf(-12.5, false), { key: 'finance.change.down', pct: 12.5, tone: 'bad' });
  assert.equal(changeOf(null, false), null);
  assert.equal(changeOf(0, false)?.key, 'finance.change.same');
});

test('transaction rows keep the signed cash and ignore the web href', () => {
  const row = parseTransaction({
    id: 't1',
    transactionDate: '2026-12-24T05:42:47.114Z',
    type: 'SALE',
    typeLabel: 'Sale',
    reference: 'INV-001623',
    party: null,
    accounts: [],
    amount: '22000',
    cashAmount: '0',
    status: 'POSTED',
    createdBy: 'Demo Owner',
    source: { type: 'SALE', id: 's', label: 'Sale', href: '/sales/s' },
  });
  assert.equal(row?.amount, 22000);
  assert.equal(row?.cash, 0);
  assert.equal(row?.reversed, false);
  assert.equal(typeKey('SALE'), 'finance.type.sale');
  assert.equal(typeKey('SOMETHING_NEW'), 'finance.type.other');
  assert.equal(parseTransaction({ id: 'x' }), null);
});

test('transaction query: all time has no range; a period and type are sent', () => {
  const all = transactionQuery('', { type: null, period: 'all' }, null);
  assert.equal(all.from, undefined);
  assert.equal(all.type, undefined);
  const some = transactionQuery('', { type: 'EXPENSE', period: 'month' }, 'c1');
  assert.equal(some.type, 'EXPENSE');
  assert.equal(some.cursor, 'c1');
  assert.ok(String(some.from) < String(some.to));
});

test('reports parse; quiet cash accounts are dropped', () => {
  const pl = parseProfitLoss({ period: { from: 'f' }, revenue: { lines: [{ code: '4000', name: 'Milk Sales', amount: '10' }], total: '10' }, expenses: { lines: [], total: '0' }, netProfit: '10' });
  assert.equal(pl?.revenue[0]?.amount, 10);
  assert.equal(pl?.netProfit, 10);
  const line = (id: string, inflow: string) => ({ id, name: id, type: 'CASH', openingBalance: '0', inflow, outflow: '0', closingBalance: inflow });
  const cf = parseCashFlow({ period: { from: 'f' }, accounts: [line('quiet', '0'), line('busy', '5')], totals: { openingBalance: '0', inflow: '5', outflow: '0', closingBalance: '5' } });
  assert.deepEqual(cf?.accounts.map((a) => a.id), ['busy']);
  const aging = parseAging({ buckets: [{ key: 'CURRENT', amount: '2138873835', invoiceCount: 690 }], totalOutstanding: '2191404335', totalCount: 740 });
  assert.equal(aging?.buckets[0]?.count, 690);
  assert.equal(aging?.total, 2191404335);
});

test('wallet: balances by account and the detail block of the own type only', () => {
  const balances = parseBalances({ rakhalBalance: '100', accounts: [{ id: 'a', balance: '40' }, { id: 'b', balance: '60' }] });
  assert.equal(balances?.byId.a, 40);
  assert.equal(balances?.accountCount, 2);
  const cash = parseAccount({ id: 'a', name: 'Main Wallet', type: 'CASH', bankDetail: null, mfsDetail: null })!;
  assert.deepEqual(accountBody(cash, { ...draftOf(cash), name: ' Box ' }), { name: 'Box' });
  const bank = parseAccount({ id: 'b', name: 'B', type: 'BANK', bankDetail: { bankName: 'DBBL', accountNumber: '1', branch: null }, mfsDetail: null })!;
  assert.deepEqual(Object.keys(accountBody(bank, draftOf(bank))), ['name', 'bankDetail']);
  assert.deepEqual(validateAccount(bank, { ...draftOf(bank), bankName: ' ' }), { bankName: 'finance.wallet.required' });
});

test('tabs and reports follow permissions', () => {
  assert.deepEqual(visibleFinanceTabs(false), ['overview', 'transactions', 'reports']);
  assert.ok(visibleFinanceTabs(true).includes('wallet'));
  assert.ok(!visibleReports(false).includes('payable'));
});

test('dues: no server status, and only rows with money still owed survive', () => {
  const sales = invoiceQuery('', { ...DEFAULT_SALES_FILTERS, period: 'all', invoice: 'DUE' }, null, '2026-12-24');
  assert.equal(sales.paymentStatus, undefined);
  assert.equal(sales.from, undefined);
  assert.equal(sales.limit, 100);
  const purchases = buildListQuery('', { period: 'all', payment: 'DUE' }, null, '2026-12-24');
  assert.equal(purchases.paymentStatus, undefined);
  const sale = (status: string, due: string) => ({ id: 's', status, dueAmount: due });
  assert.ok(parseDueInvoiceRow(sale('CONFIRMED', '10')));
  assert.equal(parseDueInvoiceRow(sale('CONFIRMED', '0')), null);
  assert.equal(parseDueInvoiceRow(sale('CANCELLED', '10')), null);
  assert.ok(parseDuePurchaseRow({ id: 'p', status: 'CONFIRMED', outstanding: '5' }));
  assert.equal(parseDuePurchaseRow({ id: 'p', status: 'VOIDED', outstanding: '5' }), null);
  assert.equal(parseDueExpenseRow({ id: 'e', outstanding: '0' }), null);
});

test('a negative amount puts the minus before the taka sign', () => {
  const money = (n: number) => `৳${Math.round(n)}`;
  assert.equal(signedMoney(-222, money), '-৳222');
  assert.equal(signedMoney(222, money), '৳222');
  assert.equal(signedMoney(-0.2, money), '৳0');
});

