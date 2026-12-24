/**
 * Sales model (T-20261222-galib-12): pure TypeScript, no React, runs under `node --test`.
 * Parsers for the real payloads of `/sales`, `/sales/summary`, `/sales/:id/payments` and `/buyers/dispatches`
 * (see docs/mobile/sales-findings-2026-12-22.md), query builders, the badge rules, the receive-payment form and the
 * request bodies. Money arrives as decimal strings on sales and as numbers on dispatches; both are parsed once here.
 * Sales writes are online-only (ADR-006 section 2) and carry an `Idempotency-Key`.
 */
import type { MessageKey } from '../i18n/messages.ts';
import { dayOf, num, payDisplay, periodRange, round2, type PayDisplay, type PeriodPreset } from '../purchasing/purchasing-model.ts';

export {
  PAY_METHODS,
  PERIOD_PRESETS,
  addDays,
  dayOf,
  messageOf,
  newIdempotencyKey,
  num,
  parsePage,
  parsePayments,
  round2,
} from '../purchasing/purchasing-model.ts';
export type { PayMethod, PaymentView, PeriodPreset } from '../purchasing/purchasing-model.ts';

type Query = Record<string, string | number | boolean | null | undefined>;

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function strOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

function rec(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/* ------------------------------------------------------------------ tabs + filters */

export type SalesTab = 'overview' | 'invoices' | 'dispatches';
export const SALES_TABS: readonly { key: SalesTab; labelKey: MessageKey }[] = [
  { key: 'overview', labelKey: 'sales.tab.overview' },
  { key: 'invoices', labelKey: 'sales.tab.invoices' },
  { key: 'dispatches', labelKey: 'sales.tab.dispatches' },
];

/** The tabs this account may open: Overview and Invoices need `sales.read`, Dispatches reads `/buyers/*` (`finance.read`). */
export function visibleSalesTabs(canSales: boolean, canFinance: boolean): SalesTab[] {
  const tabs: SalesTab[] = [];
  if (canSales) tabs.push('overview', 'invoices');
  if (canFinance) tabs.push('dispatches');
  return tabs;
}

export type InvoiceFilter = 'ALL' | 'DUE' | 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'OVERDUE';
export const INVOICE_FILTERS: readonly { key: InvoiceFilter; labelKey: MessageKey }[] = [
  { key: 'ALL', labelKey: 'sales.filter.all' },
  { key: 'DUE', labelKey: 'purchasing.filter.due' },
  { key: 'UNPAID', labelKey: 'purchasing.pay.unpaid' },
  { key: 'PARTIALLY_PAID', labelKey: 'purchasing.pay.partial' },
  { key: 'PAID', labelKey: 'purchasing.pay.paid' },
  { key: 'OVERDUE', labelKey: 'purchasing.pay.overdue' },
];

export type DispatchFilter = 'ALL' | 'PENDING' | 'DELIVERED' | 'CANCELLED';
export const DISPATCH_FILTERS: readonly { key: DispatchFilter; labelKey: MessageKey }[] = [
  { key: 'ALL', labelKey: 'sales.filter.all' },
  { key: 'PENDING', labelKey: 'sales.dispatch.pending' },
  { key: 'DELIVERED', labelKey: 'sales.dispatch.delivered' },
  { key: 'CANCELLED', labelKey: 'sales.dispatch.cancelled' },
];

export interface SalesFilters {
  period: PeriodPreset;
  invoice: InvoiceFilter;
  dispatch: DispatchFilter;
}
export const DEFAULT_SALES_FILTERS: SalesFilters = { period: 'month', invoice: 'ALL', dispatch: 'ALL' };

export function activeFilterCount(f: SalesFilters, tab: SalesTab): number {
  let n = f.period !== DEFAULT_SALES_FILTERS.period ? 1 : 0;
  if (tab === 'invoices' && f.invoice !== 'ALL') n += 1;
  if (tab === 'dispatches' && f.dispatch !== 'ALL') n += 1;
  return n;
}

export function invoiceQuery(search: string, f: SalesFilters, cursor: string | null, today: string): Query {
  const range = f.period === 'all' ? null : periodRange(f.period, today);
  // `DUE` (anything still owed: unpaid, part paid or overdue) has no server filter: rows are picked on the phone.
  return {
    limit: f.invoice === 'DUE' ? 100 : 20,
    sortOrder: 'desc',
    cursor: cursor ?? undefined,
    q: search.trim() === '' ? undefined : search.trim(),
    paymentStatus: f.invoice === 'ALL' || f.invoice === 'DUE' ? undefined : f.invoice,
    from: range?.from,
    to: range?.to,
  };
}

export function dispatchQuery(_search: string, f: SalesFilters, cursor: string | null, today: string): Query {
  const range = f.period === 'all' ? null : periodRange(f.period, today);
  return {
    limit: 20,
    sortOrder: 'desc',
    cursor: cursor ?? undefined,
    status: f.dispatch === 'ALL' ? undefined : f.dispatch,
    from: range?.from,
    to: range?.to,
  };
}

/** Trend buckets: days for a short window, months for a year or all time (a daily series over years is unreadable). */
export type Granularity = 'day' | 'week' | 'month';
export function granularityFor(period: PeriodPreset): Granularity {
  return period === 'year' || period === 'all' ? 'month' : 'day';
}

export function summaryQuery(period: PeriodPreset, today: string): Query {
  const range = periodRange(period, today);
  return { from: range.from, to: range.to, granularity: granularityFor(period) };
}

/* ------------------------------------------------------------------ invoices */

export type SaleStatus = 'DRAFT' | 'CONFIRMED' | 'CANCELLED' | 'REFUNDED' | 'PARTIALLY_REFUNDED';
export type LineType = 'MILK' | 'ANIMAL' | 'INVENTORY' | 'MANURE';

export const LINE_TYPE_KEY: Record<LineType, MessageKey> = {
  MILK: 'sales.lineType.milk',
  ANIMAL: 'sales.lineType.animal',
  INVENTORY: 'sales.lineType.inventory',
  MANURE: 'sales.lineType.manure',
};

export interface InvoiceRow {
  id: string;
  number: string;
  date: string;
  status: SaleStatus;
  customerId: string | null;
  customerName: string | null;
  total: number;
  paid: number;
  due: number;
  dueDate: string | null;
  lineType: LineType | null;
  lineDescription: string | null;
}

const SALE_STATUSES: readonly string[] = ['DRAFT', 'CONFIRMED', 'CANCELLED', 'REFUNDED', 'PARTIALLY_REFUNDED'];
const LINE_TYPES: readonly string[] = ['MILK', 'ANIMAL', 'INVENTORY', 'MANURE'];

export function parseInvoiceRow(raw: unknown): InvoiceRow | null {
  const r = rec(raw);
  if (!r || typeof r.id !== 'string') return null;
  const customer = rec(r.customer);
  const line = rec(r.lineSummary);
  const status = str(r.status);
  const type = line ? str(line.type) : '';
  return {
    id: r.id,
    number: str(r.saleNumber),
    date: dayOf(strOrNull(r.saleDate)),
    status: (SALE_STATUSES.includes(status) ? status : 'CONFIRMED') as SaleStatus,
    customerId: customer ? strOrNull(customer.id) : null,
    customerName: customer ? strOrNull(customer.name) : null,
    total: num(r.totalAmount),
    paid: num(r.paidAmount),
    due: num(r.dueAmount),
    dueDate: strOrNull(r.dueDate),
    lineType: LINE_TYPES.includes(type) ? (type as LineType) : null,
    lineDescription: line ? strOrNull(line.description) : null,
  };
}

/** A confirmed (or part-refunded) sale that still has money to collect. */
export function parseDueInvoiceRow(raw: unknown): InvoiceRow | null {
  const row = parseInvoiceRow(raw);
  return row && row.status !== 'CANCELLED' && row.status !== 'REFUNDED' && row.status !== 'DRAFT' && row.due > 0.004 ? row : null;
}

export type InvoiceDisplay = PayDisplay | 'cancelled' | 'refunded';
export const INVOICE_DISPLAY_KEY: Record<InvoiceDisplay, MessageKey> = {
  paid: 'purchasing.pay.paid',
  partial: 'purchasing.pay.partial',
  unpaid: 'purchasing.pay.unpaid',
  overdue: 'purchasing.pay.overdue',
  voided: 'sales.state.cancelled',
  cancelled: 'sales.state.cancelled',
  refunded: 'sales.state.refunded',
};
export const INVOICE_TONE: Record<InvoiceDisplay, 'success' | 'warning' | 'destructive' | 'info' | 'neutral'> = {
  paid: 'success',
  partial: 'info',
  unpaid: 'warning',
  overdue: 'destructive',
  voided: 'neutral',
  cancelled: 'neutral',
  refunded: 'neutral',
};

/** What the badge says: a cancelled or refunded sale says so; otherwise it follows the AMOUNTS (as Purchasing does). */
export function invoiceDisplay(row: Pick<InvoiceRow, 'status' | 'paid' | 'due' | 'dueDate'>, today: string): InvoiceDisplay {
  if (row.status === 'CANCELLED') return 'cancelled';
  if (row.status === 'REFUNDED' || row.status === 'PARTIALLY_REFUNDED') return 'refunded';
  return payDisplay({ voided: false, paid: row.paid, outstanding: row.due, dueDate: row.dueDate }, today);
}

/** Money can still be collected only on a live sale with a balance. */
export function canReceive(row: Pick<InvoiceRow, 'status' | 'due'>): boolean {
  return row.status === 'CONFIRMED' && row.due > 0.004;
}

/** Cancel is for a sale nobody paid on, Refund for one with money taken; both only while the sale is live. */
export function reverseAction(row: Pick<InvoiceRow, 'status' | 'paid'>): 'cancel' | 'refund' | null {
  if (row.status !== 'CONFIRMED') return null;
  return row.paid > 0.004 ? 'refund' : 'cancel';
}

/* ------------------------------------------------------------------ summary */

export interface Metric {
  current: number;
  changePct: number | null;
}

export interface SalesSummary {
  totalSales: Metric;
  invoices: Metric;
  paid: Metric;
  outstanding: Metric;
  trend: { bucket: string; amount: number }[];
  byProduct: { type: LineType; amount: number; sharePct: number }[];
  topBuyers: { id: string; name: string; amount: number; invoices: number }[];
}

function metric(raw: unknown): Metric {
  const m = rec(raw);
  return { current: m ? num(m.current) : 0, changePct: m && typeof m.changePct === 'number' ? m.changePct : null };
}

export function parseSalesSummary(raw: unknown): SalesSummary | null {
  const r = rec(raw);
  const kpis = rec(r?.kpis);
  if (!r || !kpis) return null;
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  return {
    totalSales: metric(kpis.totalSales),
    invoices: metric(kpis.totalInvoices),
    paid: metric(kpis.paidAmount),
    outstanding: metric(kpis.outstanding),
    trend: list(r.trend).flatMap((x) => {
      const t = rec(x);
      return t && typeof t.bucket === 'string' ? [{ bucket: t.bucket, amount: num(t.amount) }] : [];
    }),
    byProduct: list(r.byProduct).flatMap((x) => {
      const p = rec(x);
      const type = p ? str(p.lineType) : '';
      return p && LINE_TYPES.includes(type) ? [{ type: type as LineType, amount: num(p.amount), sharePct: num(p.sharePct) }] : [];
    }),
    topBuyers: list(r.topBuyers).flatMap((x) => {
      const b = rec(x);
      return b && typeof b.customerId === 'string'
        ? [{ id: b.customerId, name: str(b.name), amount: num(b.amount), invoices: num(b.invoiceCount) }]
        : [];
    }),
  };
}

/** Bar length 0..1 against the biggest bucket (never a negative or NaN width). */
export function barFraction(amount: number, max: number): number {
  if (!(max > 0) || !(amount > 0)) return 0;
  return Math.min(1, amount / max);
}

/** Short label of a trend bucket (`2026-12-22` -> `12-22`, `2026-12` -> `2026-12`). */
export function bucketLabel(bucket: string): string {
  return /^\d{4}-\d{2}-\d{2}/.test(bucket) ? bucket.slice(5, 10) : bucket.slice(0, 7);
}

/* ------------------------------------------------------------------ dispatches */

export type DispatchStatus = 'PENDING' | 'DELIVERED' | 'CANCELLED';

export interface DispatchRow {
  id: string;
  number: string;
  buyerName: string | null;
  date: string;
  litres: number;
  received: number | null;
  driver: string | null;
  amount: number;
  saleId: string | null;
  status: DispatchStatus;
}

export function parseDispatchRow(raw: unknown): DispatchRow | null {
  const r = rec(raw);
  if (!r || typeof r.id !== 'string') return null;
  const buyer = rec(r.buyer);
  const status = str(r.status);
  return {
    id: r.id,
    number: str(r.dispatchNumber),
    buyerName: buyer ? strOrNull(buyer.name) : null,
    date: dayOf(strOrNull(r.dispatchedAt)),
    litres: num(r.volumeDispatchedL),
    received: typeof r.volumeReceivedL === 'number' ? r.volumeReceivedL : null,
    driver: strOrNull(r.driverName),
    amount: num(r.calculatedAmount),
    saleId: strOrNull(r.saleId),
    status: status === 'DELIVERED' || status === 'CANCELLED' ? status : 'PENDING',
  };
}

export const DISPATCH_STATUS_KEY: Record<DispatchStatus, MessageKey> = {
  PENDING: 'sales.dispatch.pending',
  DELIVERED: 'sales.dispatch.delivered',
  CANCELLED: 'sales.dispatch.cancelled',
};
export const DISPATCH_TONE: Record<DispatchStatus, 'success' | 'warning' | 'neutral'> = {
  PENDING: 'warning',
  DELIVERED: 'success',
  CANCELLED: 'neutral',
};

export interface DispatchSummary {
  total: number;
  delivered: number;
  inTransit: number;
  cancelled: number;
}

export function parseDispatchSummary(raw: unknown): DispatchSummary | null {
  const r = rec(raw);
  if (!r) return null;
  const count = (v: unknown): number => {
    const x = rec(v);
    return x ? num(x.count) : 0;
  };
  return { total: num(r.total), delivered: count(r.delivered), inTransit: count(r.inTransit), cancelled: count(r.cancelled) };
}

/** Receipt can be confirmed while the dispatch is not cancelled (a second confirmation corrects the figure). */
export function canConfirmReceipt(row: Pick<DispatchRow, 'status'>): boolean {
  return row.status !== 'CANCELLED';
}

export function canCancelDispatch(row: Pick<DispatchRow, 'status'>): boolean {
  return row.status !== 'CANCELLED';
}

/* ------------------------------------------------------------------ receive payment form */

export type ReceiveMethod = 'CASH' | 'BANK_TRANSFER' | 'MFS';

export interface ReceiveDraft {
  amount: number | null;
  method: ReceiveMethod;
  date: string;
  reference: string;
}

export function emptyReceive(due: number, today: string): ReceiveDraft {
  return { amount: due > 0 ? round2(due) : null, method: 'CASH', date: today, reference: '' };
}

export interface ReceiveErrors {
  amount?: MessageKey;
  date?: MessageKey;
}

export function validateReceive(d: ReceiveDraft, due: number, today: string): ReceiveErrors {
  const e: ReceiveErrors = {};
  if (d.amount === null || d.amount <= 0) e.amount = 'sales.err.amount';
  else if (d.amount > due + 0.004) e.amount = 'sales.err.overpay';
  if (!d.date) e.date = 'sales.err.date';
  else if (d.date > today) e.date = 'sales.err.dateFuture';
  return e;
}

export function buildReceiveBody(d: ReceiveDraft): Record<string, unknown> {
  const body: Record<string, unknown> = { amount: d.amount, method: d.method, transactionDate: d.date };
  if (d.reference.trim()) body.referenceNumber = d.reference.trim();
  return body;
}

/* ------------------------------------------------------------------ confirm receipt form */

export interface ReceiptDraft {
  litres: number | null;
  driver: string;
}

export function emptyReceipt(row: Pick<DispatchRow, 'litres' | 'received' | 'driver'>): ReceiptDraft {
  return { litres: row.received ?? row.litres, driver: row.driver ?? '' };
}

export function validateReceipt(d: ReceiptDraft): { litres?: MessageKey } {
  if (d.litres === null || !(d.litres >= 0)) return { litres: 'sales.err.litres' };
  return {};
}

export function buildReceiptBody(d: ReceiptDraft): Record<string, unknown> {
  const body: Record<string, unknown> = { volumeReceivedL: d.litres };
  if (d.driver.trim()) body.driverName = d.driver.trim();
  return body;
}

/** Litres short (negative: over) of what left the farm; shown so a gap is noticed before confirming. */
export function shortfall(dispatched: number, received: number | null): number {
  return received === null ? 0 : round2(dispatched - received);
}
