/**
 * Purchasing model (T-20261221-galib-02): pure TypeScript, no React, runs under `node --test`.
 * Parsers for the real payloads of `/purchasing/*` (see docs/mobile/purchasing-findings-2026-12-21.md), query builders,
 * the payment-state display rule, form validation and the request bodies. Amounts arrive as decimal strings; they are
 * parsed once here. Purchasing writes are online-only (ADR-006 section 2) but carry an `Idempotency-Key`.
 */
import type { MessageKey } from '../i18n/messages.ts';

export type PurchasingTab = 'purchases' | 'expenses' | 'suppliers';
export const PURCHASING_TABS: readonly { key: PurchasingTab; labelKey: MessageKey }[] = [
  { key: 'purchases', labelKey: 'purchasing.tab.purchases' },
  { key: 'expenses', labelKey: 'purchasing.tab.expenses' },
  { key: 'suppliers', labelKey: 'purchasing.tab.suppliers' },
];

/* ------------------------------------------------------------------ small helpers */

export function num(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function strOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

function rec(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** Round to 2 decimals the way the ledger does (avoids 0.1 + 0.2 drift in totals). */
export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function dayOf(iso: string | null): string {
  return iso ? iso.slice(0, 10) : '';
}

export function isoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return isoDate(new Date(y!, m! - 1, d! + days));
}

/** A `YYYY-MM-DD` day as a local Date (never `new Date('YYYY-MM-DD')`, which is UTC and shifts the day). */
export function parseDay(day: string): Date | null {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

/** Random key for one write attempt. A retry of the SAME attempt reuses it, so the server answers from its record. */
export function newIdempotencyKey(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/* ------------------------------------------------------------------ period + filters */

export type PeriodPreset = 'month' | 'days30' | 'year' | 'all';
export const PERIOD_PRESETS: readonly { key: PeriodPreset; labelKey: MessageKey }[] = [
  { key: 'month', labelKey: 'purchasing.period.month' },
  { key: 'days30', labelKey: 'purchasing.period.days30' },
  { key: 'year', labelKey: 'purchasing.period.year' },
  { key: 'all', labelKey: 'purchasing.period.all' },
];

export type PaymentFilter = 'ALL' | 'DUE' | 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'OVERDUE';
export const PAYMENT_FILTERS: readonly { key: PaymentFilter; labelKey: MessageKey }[] = [
  { key: 'ALL', labelKey: 'purchasing.filter.all' },
  { key: 'DUE', labelKey: 'purchasing.filter.due' },
  { key: 'UNPAID', labelKey: 'purchasing.pay.unpaid' },
  { key: 'PARTIALLY_PAID', labelKey: 'purchasing.pay.partial' },
  { key: 'PAID', labelKey: 'purchasing.pay.paid' },
  { key: 'OVERDUE', labelKey: 'purchasing.pay.overdue' },
];

export type ExpenseCategory = 'SALARY' | 'UTILITIES' | 'BREEDING' | 'TRANSFER_FEE' | 'DEPRECIATION' | 'HEALTH' | 'OTHER';
/** All values the server stores. Only `FORM_EXPENSE_CATEGORIES` can be picked: BREEDING and HEALTH rows are posted by their own modules. */
export const EXPENSE_CATEGORIES: readonly ExpenseCategory[] = [
  'SALARY',
  'UTILITIES',
  'BREEDING',
  'TRANSFER_FEE',
  'DEPRECIATION',
  'HEALTH',
  'OTHER',
];
export const FORM_EXPENSE_CATEGORIES: readonly ExpenseCategory[] = ['SALARY', 'UTILITIES', 'TRANSFER_FEE', 'DEPRECIATION', 'OTHER'];
export const EXPENSE_CATEGORY_KEY: Record<ExpenseCategory, MessageKey> = {
  SALARY: 'purchasing.expense.cat.salary',
  UTILITIES: 'purchasing.expense.cat.utilities',
  BREEDING: 'purchasing.expense.cat.breeding',
  TRANSFER_FEE: 'purchasing.expense.cat.transferFee',
  DEPRECIATION: 'purchasing.expense.cat.depreciation',
  HEALTH: 'purchasing.expense.cat.health',
  OTHER: 'purchasing.expense.cat.other',
};

export interface ListFilters {
  period: PeriodPreset;
  payment: PaymentFilter;
}
export const DEFAULT_FILTERS: ListFilters = { period: 'month', payment: 'ALL' };

export function activeFilterCount(f: ListFilters): number {
  return (f.period !== DEFAULT_FILTERS.period ? 1 : 0) + (f.payment !== 'ALL' ? 1 : 0);
}

export interface DateRange {
  from: string;
  to: string;
}

/** Inclusive range as ISO date-times (the API wants ISO 8601). `all` starts in 2000. */
export function periodRange(preset: PeriodPreset, today: string): DateRange {
  const to = `${today}T23:59:59.999Z`;
  let from: string;
  if (preset === 'month') from = `${today.slice(0, 8)}01`;
  else if (preset === 'days30') from = addDays(today, -29);
  else if (preset === 'year') from = `${today.slice(0, 4)}-01-01`;
  else from = '2000-01-01';
  return { from: `${from}T00:00:00.000Z`, to };
}

type Query = Record<string, string | number | boolean | null | undefined>;

export function buildListQuery(search: string, filters: ListFilters, cursor: string | null, today: string): Query {
  const range = filters.period === 'all' ? null : periodRange(filters.period, today);
  // `DUE` (anything still owed) has no server filter: rows are picked on the phone.
  return {
    limit: filters.payment === 'DUE' ? 100 : 20,
    sortOrder: 'desc',
    cursor: cursor ?? undefined,
    search: search.trim() === '' ? undefined : search.trim(),
    paymentStatus: filters.payment === 'ALL' || filters.payment === 'DUE' ? undefined : filters.payment,
    from: range?.from,
    to: range?.to,
  };
}

/* ------------------------------------------------------------------ payment display */

export type PayDisplay = 'paid' | 'partial' | 'unpaid' | 'overdue' | 'voided';
export type PayTone = 'success' | 'warning' | 'destructive' | 'info' | 'neutral';

export const PAY_DISPLAY_KEY: Record<PayDisplay, MessageKey> = {
  paid: 'purchasing.pay.paid',
  partial: 'purchasing.pay.partial',
  unpaid: 'purchasing.pay.unpaid',
  overdue: 'purchasing.pay.overdue',
  voided: 'purchasing.pay.voided',
};
export const PAY_TONE: Record<PayDisplay, PayTone> = {
  paid: 'success',
  partial: 'info',
  unpaid: 'warning',
  overdue: 'destructive',
  voided: 'neutral',
};

export interface PaymentFigures {
  voided: boolean;
  paid: number;
  outstanding: number;
  dueDate: string | null;
}

/**
 * What the badge says. Derived from the AMOUNTS, not from the server's `PARTIALLY_PAID`: a purchase part-paid at the
 * counter (30,000 total, 20,000 paid up front) is "Part paid" here; the web shows it as "Unpaid" (finding W1).
 */
export function payDisplay(f: PaymentFigures, today: string): PayDisplay {
  if (f.voided) return 'voided';
  if (f.outstanding <= 0.004) return 'paid';
  if (f.dueDate && dayOf(f.dueDate) < today) return 'overdue';
  return f.paid > 0.004 ? 'partial' : 'unpaid';
}

/* ------------------------------------------------------------------ rows */

export interface PurchaseRow {
  id: string;
  number: string;
  supplierId: string | null;
  supplierName: string | null;
  date: string;
  total: number;
  paid: number;
  outstanding: number;
  dueDate: string | null;
  voided: boolean;
  lineCount: number;
}

export function parsePurchaseRow(raw: unknown): PurchaseRow | null {
  const r = rec(raw);
  if (!r || typeof r.id !== 'string') return null;
  const counts = rec(r._count);
  return {
    id: r.id,
    number: str(r.purchaseNumber),
    supplierId: strOrNull(r.supplierId),
    supplierName: strOrNull(r.supplierName),
    date: dayOf(strOrNull(r.purchaseDate)),
    total: num(r.totalAmount),
    paid: num(r.paidAmount),
    outstanding: num(r.outstanding),
    dueDate: strOrNull(r.dueDate),
    voided: r.status === 'VOIDED',
    lineCount: counts ? num(counts.lines) : 0,
  };
}

export interface ExpenseRow {
  id: string;
  category: string;
  description: string;
  date: string;
  amount: number;
  paid: number;
  outstanding: number;
  dueDate: string | null;
  payableId: string | null;
  supplierId: string | null;
  supplierName: string | null;
  notes: string | null;
  voided: boolean;
}

export function parseExpenseRow(raw: unknown): ExpenseRow | null {
  const r = rec(raw);
  if (!r || typeof r.id !== 'string') return null;
  return {
    id: r.id,
    category: str(r.category),
    description: str(r.description),
    date: dayOf(strOrNull(r.expenseDate)),
    amount: num(r.amount),
    paid: num(r.paidAmount),
    outstanding: num(r.outstanding),
    dueDate: strOrNull(r.dueDate),
    payableId: strOrNull(r.payableId),
    supplierId: strOrNull(r.supplierId),
    supplierName: strOrNull(r.supplierName),
    notes: strOrNull(r.notes),
    voided: strOrNull(r.voidedAt) !== null,
  };
}

const stillOwed = <T extends { voided: boolean; outstanding: number }>(row: T | null): T | null => (row && !row.voided && row.outstanding > 0.004 ? row : null);
export const parseDuePurchaseRow = (raw: unknown): PurchaseRow | null => stillOwed(parsePurchaseRow(raw));
export const parseDueExpenseRow = (raw: unknown): ExpenseRow | null => stillOwed(parseExpenseRow(raw));

/** HEALTH and BREEDING expenses are posted by Health / Reproduction: voiding them here would leave the source record behind (W7). */
export function canVoidExpense(row: ExpenseRow): boolean {
  return !row.voided && row.category !== 'HEALTH' && row.category !== 'BREEDING';
}

export interface SupplierRow {
  id: string;
  name: string;
  phone: string | null;
  totalPurchases: number;
  payable: number;
  lastPurchaseAt: string | null;
  active: boolean;
}

export function parseSupplierRow(raw: unknown): SupplierRow | null {
  const r = rec(raw);
  if (!r || typeof r.id !== 'string') return null;
  return {
    id: r.id,
    name: str(r.name),
    phone: strOrNull(r.phone),
    totalPurchases: num(r.totalPurchases),
    payable: num(r.payable),
    lastPurchaseAt: strOrNull(r.lastPurchaseAt),
    active: r.status !== 'INACTIVE',
  };
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

export function parsePage<T>(data: unknown, meta: unknown, parse: (raw: unknown) => T | null): Page<T> {
  const list = Array.isArray(data) ? data : [];
  const items = list.map(parse).filter((x): x is T => x !== null);
  const m = rec(meta);
  const hasMore = m?.hasNextPage === true;
  const cursor = m && typeof m.endCursor === 'string' ? m.endCursor : null;
  return { items, nextCursor: hasMore ? cursor : null, hasMore: hasMore && cursor !== null };
}

/** The API returns every supplier in one list (no search, no paging), so the phone filters by name or phone. */
export function filterSuppliers(rows: readonly SupplierRow[], search: string): SupplierRow[] {
  const q = search.trim().toLowerCase();
  if (q === '') return [...rows];
  return rows.filter((s) => s.name.toLowerCase().includes(q) || (s.phone ?? '').replace(/\s/g, '').includes(q.replace(/\s/g, '')));
}

export function supplierTotals(rows: readonly SupplierRow[]): { count: number; payable: number; withBalance: number } {
  return {
    count: rows.length,
    payable: round2(rows.reduce((sum, s) => sum + s.payable, 0)),
    withBalance: rows.filter((s) => s.payable > 0.004).length,
  };
}

/* ------------------------------------------------------------------ summary */

export interface PurchasingKpis {
  totalPurchases: number;
  paid: number;
  payable: number;
  orders: number;
}

export function parseSummary(raw: unknown): PurchasingKpis | null {
  const kpis = rec(rec(raw)?.kpis);
  if (!kpis) return null;
  // Each figure is `{ current, previous, changePct }` (PurchasingSummaryService).
  const current = (key: string) => num(rec(kpis[key])?.current);
  return {
    totalPurchases: current('totalPurchases'),
    paid: current('paidAmount'),
    payable: current('payable'),
    orders: current('purchaseOrders'),
  };
}

/* ------------------------------------------------------------------ details */

export type ItemKind = 'MEDICINE' | 'FEED' | 'EQUIPMENT';
export const ITEM_KINDS: readonly ItemKind[] = ['FEED', 'MEDICINE', 'EQUIPMENT'];
export const ITEM_KIND_KEY: Record<ItemKind, MessageKey> = {
  MEDICINE: 'purchasing.kind.medicine',
  FEED: 'purchasing.kind.feed',
  EQUIPMENT: 'purchasing.kind.equipment',
};

export interface PurchaseLineView {
  id: string;
  kind: ItemKind | null;
  name: string;
  unit: string;
  quantity: number;
  unitCost: number;
  total: number;
}

export interface PurchaseDetail extends PurchaseRow {
  notes: string | null;
  payableId: string | null;
  lines: PurchaseLineView[];
}

export function parsePurchaseDetail(raw: unknown): PurchaseDetail | null {
  const r = rec(raw);
  const row = parsePurchaseRow(raw);
  if (!r || !row) return null;
  const payable = rec(r.payable);
  const lines = (Array.isArray(r.lines) ? r.lines : []).flatMap((l): PurchaseLineView[] => {
    const x = rec(l);
    if (!x || typeof x.id !== 'string') return [];
    const kind = x.itemKind === 'MEDICINE' || x.itemKind === 'FEED' || x.itemKind === 'EQUIPMENT' ? x.itemKind : null;
    return [
      {
        id: x.id,
        kind,
        name: str(x.itemName),
        unit: str(x.itemUnit),
        quantity: num(x.quantity),
        unitCost: num(x.unitCost),
        total: num(x.totalAmount),
      },
    ];
  });
  return {
    ...row,
    dueDate: row.dueDate ?? (payable ? strOrNull(payable.dueDate) : null),
    notes: strOrNull(r.notes),
    payableId: payable ? strOrNull(payable.id) : null,
    lines,
  };
}

export interface PaymentView {
  id: string;
  amount: number;
  method: string;
  date: string;
  reference: string | null;
}

export function parsePayments(raw: unknown): PaymentView[] {
  return (Array.isArray(raw) ? raw : []).flatMap((p): PaymentView[] => {
    const x = rec(p);
    if (!x || typeof x.paymentId !== 'string') return [];
    return [
      {
        id: x.paymentId,
        amount: num(x.amount),
        method: str(x.method),
        date: dayOf(strOrNull(x.transactionDate)),
        reference: strOrNull(x.referenceNumber),
      },
    ];
  });
}

/* ------------------------------------------------------------------ item picker */

export interface ItemOption {
  id: string;
  kind: ItemKind;
  name: string;
  unit: string;
  /** Last known cost per unit, used to prefill the unit cost. */
  cost: number | null;
}

export const ITEM_ENDPOINT: Record<ItemKind, string> = {
  MEDICINE: '/inventory/medicines',
  FEED: '/inventory/feed-items',
  EQUIPMENT: '/inventory/equipment',
};

export function parseItemOptions(kind: ItemKind, data: unknown): ItemOption[] {
  return (Array.isArray(data) ? data : []).flatMap((raw): ItemOption[] => {
    const r = rec(raw);
    if (!r || typeof r.id !== 'string') return [];
    const unit = rec(r.unit);
    const cost = r.costPerUnit ?? r.defaultCostPerUnit;
    return [
      {
        id: r.id,
        kind,
        name: str(r.name),
        unit: unit ? str(unit.symbol) : '',
        cost: cost === null || cost === undefined ? null : num(cost),
      },
    ];
  });
}

/* ------------------------------------------------------------------ record purchase */

export type PayMode = 'FULL' | 'PART' | 'CREDIT';
export const PAY_MODES: readonly { key: PayMode; labelKey: MessageKey }[] = [
  { key: 'FULL', labelKey: 'purchasing.record.payFull' },
  { key: 'PART', labelKey: 'purchasing.record.payPart' },
  { key: 'CREDIT', labelKey: 'purchasing.record.payCredit' },
];

export interface LineDraft {
  key: string;
  kind: ItemKind;
  itemId: string | null;
  itemName: string;
  unit: string;
  qty: number | null;
  unitCost: number | null;
  expiryDate: string;
  batchCode: string;
}

export interface PurchaseDraft {
  supplierId: string | null;
  supplierName: string;
  date: string;
  lines: LineDraft[];
  payMode: PayMode;
  paidAmount: number | null;
  dueDate: string;
  notes: string;
}

let lineCounter = 0;
export function emptyLine(kind: ItemKind = 'FEED'): LineDraft {
  lineCounter += 1;
  return { key: `l${lineCounter}`, kind, itemId: null, itemName: '', unit: '', qty: null, unitCost: null, expiryDate: '', batchCode: '' };
}

export function emptyPurchase(today: string): PurchaseDraft {
  return {
    supplierId: null,
    supplierName: '',
    date: today,
    lines: [emptyLine()],
    payMode: 'FULL',
    paidAmount: null,
    dueDate: '',
    notes: '',
  };
}

export function lineTotal(line: LineDraft): number {
  return round2((line.qty ?? 0) * (line.unitCost ?? 0));
}

export function purchaseTotal(draft: PurchaseDraft): number {
  return round2(draft.lines.reduce((sum, l) => sum + lineTotal(l), 0));
}

/** What is still owed after the chosen payment mode. */
export function purchaseOwed(draft: PurchaseDraft): number {
  const total = purchaseTotal(draft);
  if (draft.payMode === 'FULL') return 0;
  if (draft.payMode === 'CREDIT') return total;
  return round2(Math.max(0, total - (draft.paidAmount ?? 0)));
}

export interface LineErrors {
  item?: MessageKey;
  qty?: MessageKey;
  cost?: MessageKey;
  expiry?: MessageKey;
}

export interface PurchaseErrors {
  form?: MessageKey;
  supplier?: MessageKey;
  date?: MessageKey;
  paid?: MessageKey;
  dueDate?: MessageKey;
  lines: Record<string, LineErrors>;
}

export function validatePurchase(draft: PurchaseDraft, today: string): PurchaseErrors {
  const errors: PurchaseErrors = { lines: {} };
  if (!draft.date) errors.date = 'purchasing.err.date';
  else if (draft.date > today) errors.date = 'purchasing.err.dateFuture';
  // A purchase on credit or part-paid creates a debt: it must say who is owed.
  if (draft.payMode !== 'FULL' && !draft.supplierId) errors.supplier = 'purchasing.err.supplierForCredit';
  if (draft.lines.length === 0) errors.form = 'purchasing.err.noLines';
  for (const line of draft.lines) {
    const le: LineErrors = {};
    if (!line.itemId) le.item = 'purchasing.err.item';
    if (line.qty === null || line.qty <= 0) le.qty = 'purchasing.err.qty';
    if (line.unitCost === null || line.unitCost < 0) le.cost = 'purchasing.err.cost';
    if (line.kind === 'MEDICINE' && !line.expiryDate) le.expiry = 'purchasing.err.expiry';
    if (Object.keys(le).length > 0) errors.lines[line.key] = le;
  }
  const total = purchaseTotal(draft);
  if (draft.payMode === 'PART') {
    const paid = draft.paidAmount ?? 0;
    if (paid <= 0 || paid >= total) errors.paid = 'purchasing.err.partAmount';
  }
  if (draft.dueDate && draft.dueDate < draft.date) errors.dueDate = 'purchasing.err.dueBeforeDate';
  return errors;
}

export function hasErrors(e: PurchaseErrors): boolean {
  return Boolean(e.form || e.supplier || e.date || e.paid || e.dueDate || Object.keys(e.lines).length > 0);
}

export function buildPurchaseBody(draft: PurchaseDraft): Record<string, unknown> {
  const total = purchaseTotal(draft);
  const body: Record<string, unknown> = {
    purchaseDate: draft.date,
    lines: draft.lines.map((l) => {
      const line: Record<string, unknown> = { quantity: l.qty, unitCost: l.unitCost };
      if (l.kind === 'MEDICINE') line.medicineId = l.itemId;
      else if (l.kind === 'FEED') line.feedItemId = l.itemId;
      else line.equipmentId = l.itemId;
      if (l.kind === 'MEDICINE') line.expiryDate = l.expiryDate;
      if (l.batchCode.trim()) line.batchCode = l.batchCode.trim();
      return line;
    }),
  };
  if (draft.supplierId) body.supplierId = draft.supplierId;
  if (draft.notes.trim()) body.notes = draft.notes.trim();
  if (draft.payMode === 'FULL') body.paidAmount = total;
  else if (draft.payMode === 'PART') body.paidAmount = draft.paidAmount;
  if (draft.payMode !== 'FULL' && draft.dueDate) body.dueDate = draft.dueDate;
  return body;
}

/* ------------------------------------------------------------------ record expense */

export interface ExpenseDraft {
  category: ExpenseCategory;
  description: string;
  amount: number | null;
  date: string;
  paidNow: boolean;
  dueDate: string;
  supplierId: string | null;
  supplierName: string;
  notes: string;
}

export function emptyExpense(today: string): ExpenseDraft {
  return {
    category: 'OTHER',
    description: '',
    amount: null,
    date: today,
    paidNow: true,
    dueDate: '',
    supplierId: null,
    supplierName: '',
    notes: '',
  };
}

export interface ExpenseErrors {
  description?: MessageKey;
  amount?: MessageKey;
  date?: MessageKey;
  dueDate?: MessageKey;
  supplier?: MessageKey;
}

export function validateExpense(d: ExpenseDraft, today: string): ExpenseErrors {
  const e: ExpenseErrors = {};
  if (d.description.trim() === '') e.description = 'purchasing.err.description';
  if (d.amount === null || d.amount <= 0) e.amount = 'purchasing.err.amount';
  if (!d.date) e.date = 'purchasing.err.date';
  else if (d.date > today) e.date = 'purchasing.err.dateFuture';
  if (!d.paidNow && !d.supplierId) e.supplier = 'purchasing.err.supplierForCredit';
  if (!d.paidNow && d.dueDate && d.dueDate < d.date) e.dueDate = 'purchasing.err.dueBeforeDate';
  return e;
}

export function buildExpenseBody(d: ExpenseDraft): Record<string, unknown> {
  const body: Record<string, unknown> = {
    category: d.category,
    description: d.description.trim(),
    amount: d.amount,
    expenseDate: d.date,
  };
  if (d.supplierId) body.supplierId = d.supplierId;
  if (d.notes.trim()) body.notes = d.notes.trim();
  if (!d.paidNow && d.dueDate) body.dueDate = d.dueDate;
  // Paid now: the farm's account is resolved by the server. On credit the server raises a payable (a due date is optional).
  return body;
}

/* ------------------------------------------------------------------ pay */

export type PayMethod = 'CASH' | 'BANK_TRANSFER' | 'MFS';
export const PAY_METHODS: readonly { key: PayMethod; labelKey: MessageKey }[] = [
  { key: 'CASH', labelKey: 'purchasing.method.cash' },
  { key: 'BANK_TRANSFER', labelKey: 'purchasing.method.bankTransfer' },
  { key: 'MFS', labelKey: 'purchasing.method.mfs' },
];

export interface PayDraft {
  amount: number | null;
  method: PayMethod;
  date: string;
  reference: string;
}

export function emptyPay(outstanding: number, today: string): PayDraft {
  return { amount: outstanding > 0 ? round2(outstanding) : null, method: 'CASH', date: today, reference: '' };
}

export interface PayErrors {
  amount?: MessageKey;
  date?: MessageKey;
}

export function validatePay(d: PayDraft, outstanding: number, today: string): PayErrors {
  const e: PayErrors = {};
  if (d.amount === null || d.amount <= 0) e.amount = 'purchasing.err.amount';
  else if (d.amount > outstanding + 0.004) e.amount = 'purchasing.err.overpay';
  if (!d.date) e.date = 'purchasing.err.date';
  else if (d.date > today) e.date = 'purchasing.err.dateFuture';
  return e;
}

export function buildPayBody(d: PayDraft): Record<string, unknown> {
  const body: Record<string, unknown> = { amount: d.amount, method: d.method, transactionDate: d.date };
  if (d.reference.trim()) body.referenceNumber = d.reference.trim();
  return body;
}

/* ------------------------------------------------------------------ supplier form */

export interface SupplierDraft {
  name: string;
  contact: string;
  phone: string;
  category: string;
  notes: string;
}

export const EMPTY_SUPPLIER: SupplierDraft = { name: '', contact: '', phone: '', category: '', notes: '' };

export interface SupplierErrors {
  name?: MessageKey;
  phone?: MessageKey;
}

export function validateSupplier(d: SupplierDraft): SupplierErrors {
  const e: SupplierErrors = {};
  if (d.name.trim() === '') e.name = 'purchasing.err.supplierName';
  const digits = d.phone.replace(/[\s()+-]/g, '');
  if (digits !== '' && !/^\d{6,15}$/.test(digits)) e.phone = 'purchasing.err.phone';
  return e;
}

export function buildSupplierBody(d: SupplierDraft): Record<string, unknown> {
  const body: Record<string, unknown> = { name: d.name.trim() };
  if (d.contact.trim()) body.contact = d.contact.trim();
  if (d.phone.trim()) body.phone = d.phone.trim();
  if (d.category.trim()) body.category = d.category.trim();
  if (d.notes.trim()) body.notes = d.notes.trim();
  return body;
}

export function supplierDraftFromRaw(raw: unknown): SupplierDraft {
  const r = rec(raw) ?? {};
  return {
    name: str(r.name),
    contact: str(r.contact),
    phone: str(r.phone),
    category: str(r.category),
    notes: str(r.notes),
  };
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : '';
}
