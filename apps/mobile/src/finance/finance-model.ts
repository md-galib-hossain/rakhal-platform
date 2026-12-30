/**
 * Finance model (T-20261224-galib-06): pure TypeScript, no React, runs under `node --test`.
 * Parsers for the real payloads of `/finance/*` and `/purchasing/payables/aging`, the date ranges, the queries and the
 * wallet forms. Money arrives as a decimal string on some routes (position, transactions, reports, balance) and as a
 * number on others (summary period figures): `num()` reads both. Finance is online only (ADR-006 section 2).
 */
import type { MessageKey } from '../i18n/messages.ts';
import { num } from '../purchasing/purchasing-model.ts';

export { num };

export type FinanceTab = 'overview' | 'transactions' | 'reports' | 'wallet';
export const FINANCE_TABS: readonly { key: FinanceTab; labelKey: MessageKey }[] = [
  { key: 'overview', labelKey: 'finance.tab.overview' },
  { key: 'transactions', labelKey: 'finance.tab.transactions' },
  { key: 'reports', labelKey: 'finance.tab.reports' },
  { key: 'wallet', labelKey: 'finance.tab.wallet' },
];

/** Wallet reads `/finance/accounts`, which needs `finance.accounts`; the rest needs `finance.read` (the screen gate). */
export function visibleFinanceTabs(canAccounts: boolean): FinanceTab[] {
  return FINANCE_TABS.map((t) => t.key).filter((key) => key !== 'wallet' || canAccounts);
}

export type ReportKind = 'profitLoss' | 'cashFlow' | 'receivable' | 'payable';
export const REPORT_KINDS: readonly { key: ReportKind; labelKey: MessageKey }[] = [
  { key: 'profitLoss', labelKey: 'finance.report.profitLoss' },
  { key: 'cashFlow', labelKey: 'finance.report.cashFlow' },
  { key: 'receivable', labelKey: 'finance.report.receivable' },
  { key: 'payable', labelKey: 'finance.report.payable' },
];

/** Payable aging lives under `/purchasing`, so it also needs `purchasing.read`. */
export function visibleReports(canPurchasing: boolean): ReportKind[] {
  return REPORT_KINDS.map((r) => r.key).filter((key) => key !== 'payable' || canPurchasing);
}

export function usesPeriod(report: ReportKind): boolean {
  return report === 'profitLoss' || report === 'cashFlow';
}

/* ------------------------------------------------------------------ periods */

export type FinancePeriod = 'today' | 'week' | 'month' | 'lastMonth' | 'quarter' | 'year';
export type TransactionPeriod = FinancePeriod | 'all';
export const FINANCE_PERIODS: readonly { key: FinancePeriod; labelKey: MessageKey }[] = [
  { key: 'today', labelKey: 'finance.period.today' },
  { key: 'week', labelKey: 'finance.period.week' },
  { key: 'month', labelKey: 'purchasing.period.month' },
  { key: 'lastMonth', labelKey: 'finance.period.lastMonth' },
  { key: 'quarter', labelKey: 'finance.period.quarter' },
  { key: 'year', labelKey: 'purchasing.period.year' },
];
export const TRANSACTION_PERIODS: readonly { key: TransactionPeriod; labelKey: MessageKey }[] = [
  { key: 'all', labelKey: 'purchasing.period.all' },
  ...FINANCE_PERIODS,
];

export interface DateRange {
  from: string;
  to: string;
}

/**
 * The phone's LOCAL days, inclusive, sent as instants (as the web's `use-period` does): from the first millisecond of the
 * first day to the last millisecond of the last one. A UTC-day string would drop the Bangladesh morning (00:00-06:00).
 * The reports filter `< to` and the transaction feed `<= to`, so the end of the day is right for both. Weeks start on
 * Monday, as on the web.
 */
export function periodRange(period: FinancePeriod, now: Date): DateRange {
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();
  let first = new Date(y, m, d);
  let last = new Date(y, m, d, 23, 59, 59, 999);
  if (period === 'week') first = new Date(y, m, d - ((now.getDay() + 6) % 7));
  else if (period === 'month') first = new Date(y, m, 1);
  else if (period === 'lastMonth') {
    first = new Date(y, m - 1, 1);
    last = new Date(y, m, 0, 23, 59, 59, 999);
  } else if (period === 'quarter') first = new Date(y, m - (m % 3), 1);
  else if (period === 'year') first = new Date(y, 0, 1);
  return { from: first.toISOString(), to: last.toISOString() };
}

/* ------------------------------------------------------------------ helpers */

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function strOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

function rec(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function list<T>(value: unknown, parse: (raw: unknown) => T | null): T[] {
  return Array.isArray(value) ? value.map(parse).filter((x): x is T => x !== null) : [];
}

/* ------------------------------------------------------------------ summary */

export interface Metric {
  current: number;
  changePct: number | null;
}

export interface FinanceSummary {
  from: string;
  revenue: Metric;
  expenses: Metric;
  netProfit: Metric;
  netCashFlow: Metric;
  balance: number;
  receivable: number;
  receivableCount: number;
  payable: number;
  payableCount: number;
}

function metric(raw: unknown): Metric {
  const r = rec(raw);
  return { current: num(r?.current), changePct: typeof r?.changePct === 'number' ? r.changePct : null };
}

export function parseSummary(raw: unknown): FinanceSummary | null {
  const r = rec(raw);
  const position = rec(r?.position);
  const period = rec(r?.period);
  if (!r || !position || !period) return null;
  return {
    from: str(period.from),
    revenue: metric(r.revenue),
    expenses: metric(r.expenses),
    netProfit: metric(r.netProfit),
    netCashFlow: metric(r.netCashFlow),
    balance: num(position.availableBalance),
    receivable: num(position.totalReceivable),
    receivableCount: num(position.receivableCount),
    payable: num(position.totalPayable),
    payableCount: num(position.payableCount),
  };
}

export type ChangeTone = 'good' | 'bad' | 'quiet';

/** A negative amount as "-৳222". `money` formats a non-negative one; an amount that rounds to zero gets no sign. */
export function signedMoney(amount: number, money: (n: number) => string): string {
  if (!(amount < 0)) return money(amount);
  const text = money(-amount);
  return text === money(0) ? text : `-${text}`;
}

/** Direction and judgement of a change (null without an earlier figure): for expenses, going down is the good one. */
export function changeOf(changePct: number | null, isCost: boolean): { key: MessageKey; pct: number; tone: ChangeTone } | null {
  if (changePct === null) return null;
  if (changePct === 0) return { key: 'finance.change.same', pct: 0, tone: 'quiet' };
  const up = changePct > 0;
  return { key: up ? 'finance.change.up' : 'finance.change.down', pct: Math.abs(changePct), tone: up !== isCost ? 'good' : 'bad' };
}

/* ------------------------------------------------------------------ transactions */

export const TRANSACTION_TYPES = [
  'SALE',
  'PURCHASE',
  'EXPENSE',
  'FINANCE_PAYMENT',
  'OTHER_INCOME',
  'FINANCE_TRANSFER',
  'FINANCIAL_ACCOUNT_OPENING_BALANCE',
  'FEED_MIXTURE_FINALIZE',
  'FEED_CONCENTRATE_FINALIZE',
] as const;

const TYPE_KEY: Record<string, MessageKey> = {
  SALE: 'finance.type.sale',
  PURCHASE: 'finance.type.purchase',
  EXPENSE: 'finance.type.expense',
  FINANCE_PAYMENT: 'finance.type.payment',
  OTHER_INCOME: 'finance.type.otherIncome',
  FINANCE_TRANSFER: 'finance.type.transfer',
  FINANCIAL_ACCOUNT_OPENING_BALANCE: 'finance.type.openingBalance',
  FEED_MIXTURE_FINALIZE: 'finance.type.feedMixture',
  FEED_CONCENTRATE_FINALIZE: 'finance.type.concentrateMix',
};

/** Named on the phone: the server's `typeLabel` is English only. */
export function typeKey(type: string): MessageKey {
  return TYPE_KEY[type] ?? 'finance.type.other';
}

export interface TransactionRow {
  id: string;
  /** Instant; the screen shows the farm day of it. */
  at: string;
  type: string;
  reference: string | null;
  party: string | null;
  accounts: string[];
  amount: number;
  /** Signed: money that moved in (+) or out (-) of an account; 0 for a credit sale or a transfer. */
  cash: number;
  reversed: boolean;
  createdBy: string | null;
}

export function parseTransaction(raw: unknown): TransactionRow | null {
  const r = rec(raw);
  if (!r || typeof r.id !== 'string' || Number.isNaN(Date.parse(str(r.transactionDate)))) return null;
  return {
    id: r.id,
    at: str(r.transactionDate),
    type: str(r.type),
    reference: strOrNull(r.reference),
    party: strOrNull(rec(r.party)?.name),
    accounts: list(r.accounts, strOrNull),
    amount: num(r.amount),
    cash: num(r.cashAmount),
    reversed: r.status === 'REVERSED',
    createdBy: strOrNull(r.createdBy),
  };
}

export function cashKey(cash: number): MessageKey {
  return cash > 0.004 ? 'finance.cash.in' : cash < -0.004 ? 'finance.cash.out' : 'finance.cash.none';
}

export interface TransactionFilters {
  type: string | null;
  period: TransactionPeriod;
}
export const DEFAULT_TRANSACTION_FILTERS: TransactionFilters = { type: null, period: 'all' };

export function transactionQuery(_search: string, f: TransactionFilters, cursor: string | null): Record<string, string | number | undefined> {
  const range = f.period === 'all' ? null : periodRange(f.period, new Date());
  return { limit: 20, sortOrder: 'desc', cursor: cursor ?? undefined, type: f.type ?? undefined, from: range?.from, to: range?.to };
}

/* ------------------------------------------------------------------ reports */

/** The seeded chart of accounts (`default-chart-of-accounts.ts`); a farm's own account keeps its name. */
const LEDGER_KEY: Record<string, MessageKey> = {
  '4000': 'finance.ledger.milkSales',
  '4100': 'finance.ledger.animalSales',
  '4200': 'finance.ledger.manureSales',
  '4300': 'finance.ledger.inventorySales',
  '4900': 'finance.type.otherIncome',
  '5000': 'finance.ledger.feed',
  '5100': 'finance.ledger.medicine',
  '5200': 'purchasing.expense.cat.salary',
  '5300': 'purchasing.expense.cat.breeding',
  '5400': 'purchasing.expense.cat.utilities',
  '5500': 'purchasing.expense.cat.transferFee',
  '5600': 'purchasing.expense.cat.depreciation',
  '5900': 'finance.ledger.otherExpense',
};
export function ledgerKey(code: string): MessageKey | null {
  return LEDGER_KEY[code] ?? null;
}

export interface LedgerLine {
  code: string;
  name: string;
  amount: number;
}

export interface ProfitLoss {
  from: string;
  revenue: LedgerLine[];
  revenueTotal: number;
  expenses: LedgerLine[];
  expensesTotal: number;
  netProfit: number;
}

function ledgerLine(raw: unknown): LedgerLine | null {
  const r = rec(raw);
  return r ? { code: str(r.code), name: str(r.name), amount: num(r.amount) } : null;
}

export function parseProfitLoss(raw: unknown): ProfitLoss | null {
  const r = rec(raw);
  const revenue = rec(r?.revenue);
  const expenses = rec(r?.expenses);
  if (!r || !revenue || !expenses) return null;
  return {
    from: str(rec(r.period)?.from),
    revenue: list(revenue.lines, ledgerLine),
    revenueTotal: num(revenue.total),
    expenses: list(expenses.lines, ledgerLine),
    expensesTotal: num(expenses.total),
    netProfit: num(r.netProfit),
  };
}

export interface CashFigures {
  opening: number;
  inflow: number;
  outflow: number;
  closing: number;
}

export interface CashFlowLine extends CashFigures {
  id: string;
  name: string;
}

export interface CashFlow {
  from: string;
  totals: CashFigures;
  /** Only accounts that held or moved money: a row of zeroes says nothing. */
  accounts: CashFlowLine[];
}

function cashFigures(r: Record<string, unknown>): CashFigures {
  return { opening: num(r.openingBalance), inflow: num(r.inflow), outflow: num(r.outflow), closing: num(r.closingBalance) };
}

export function parseCashFlow(raw: unknown): CashFlow | null {
  const r = rec(raw);
  const totals = rec(r?.totals);
  if (!r || !totals) return null;
  const accounts = list(r.accounts, (entry): CashFlowLine | null => {
    const a = rec(entry);
    return a && typeof a.id === 'string' ? { id: a.id, name: str(a.name), ...cashFigures(a) } : null;
  });
  return {
    from: str(rec(r.period)?.from),
    totals: cashFigures(totals),
    accounts: accounts.filter((a) => a.opening !== 0 || a.inflow !== 0 || a.outflow !== 0 || a.closing !== 0),
  };
}

export type AgingKey = 'CURRENT' | 'OVERDUE_8_30' | 'OVERDUE_31_PLUS';
export const AGING_KEY: Record<AgingKey, MessageKey> = {
  CURRENT: 'finance.aging.current',
  OVERDUE_8_30: 'finance.aging.days8to30',
  OVERDUE_31_PLUS: 'finance.aging.days31',
};

export interface Aging {
  total: number;
  count: number;
  buckets: { key: AgingKey; amount: number; count: number }[];
}

export function parseAging(raw: unknown): Aging | null {
  const r = rec(raw);
  if (!r || !Array.isArray(r.buckets)) return null;
  return {
    total: num(r.totalOutstanding),
    count: num(r.totalCount),
    buckets: list(r.buckets, (entry) => {
      const b = rec(entry);
      const key = str(b?.key);
      return b && key in AGING_KEY ? { key: key as AgingKey, amount: num(b.amount), count: num(b.invoiceCount) } : null;
    }),
  };
}

/* ------------------------------------------------------------------ wallet */

export type AccountType = 'CASH' | 'BANK' | 'MFS';
export const ACCOUNT_TYPE_KEY: Record<AccountType, MessageKey> = {
  CASH: 'purchasing.method.cash',
  BANK: 'finance.wallet.bank',
  MFS: 'purchasing.method.mfs',
};

export type MfsProvider = 'BKASH' | 'NAGAD' | 'ROCKET' | 'UPAY' | 'OTHER';
export const MFS_PROVIDERS: readonly { key: MfsProvider; labelKey: MessageKey }[] = [
  { key: 'BKASH', labelKey: 'finance.wallet.mfs.bkash' },
  { key: 'NAGAD', labelKey: 'finance.wallet.mfs.nagad' },
  { key: 'ROCKET', labelKey: 'finance.wallet.mfs.rocket' },
  { key: 'UPAY', labelKey: 'finance.wallet.mfs.upay' },
  { key: 'OTHER', labelKey: 'finance.wallet.mfs.other' },
];

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  bank: { bankName: string; accountNumber: string; branch: string } | null;
  mfs: { provider: MfsProvider; phoneNumber: string; accountType: string } | null;
}

export function parseAccount(raw: unknown): Account | null {
  const r = rec(raw);
  if (!r || typeof r.id !== 'string') return null;
  const bank = rec(r.bankDetail);
  const mfs = rec(r.mfsDetail);
  return {
    id: r.id,
    name: str(r.name),
    type: r.type === 'BANK' || r.type === 'MFS' ? r.type : 'CASH',
    bank: bank ? { bankName: str(bank.bankName), accountNumber: str(bank.accountNumber), branch: str(bank.branch) } : null,
    mfs: mfs
      ? {
          provider: MFS_PROVIDERS.some((p) => p.key === mfs.provider) ? (mfs.provider as MfsProvider) : 'OTHER',
          phoneNumber: str(mfs.phoneNumber),
          accountType: str(mfs.accountType),
        }
      : null,
  };
}

export interface Balances {
  total: number;
  byId: Record<string, number>;
  accountCount: number;
}

export function parseBalances(raw: unknown): Balances | null {
  const r = rec(raw);
  if (!r || !Array.isArray(r.accounts)) return null;
  const byId: Record<string, number> = {};
  for (const entry of r.accounts) {
    const a = rec(entry);
    if (a && typeof a.id === 'string') byId[a.id] = num(a.balance);
  }
  return { total: num(r.rakhalBalance), byId, accountCount: r.accounts.length };
}

export interface AccountDraft {
  name: string;
  bankName: string;
  accountNumber: string;
  branch: string;
  provider: MfsProvider;
  phoneNumber: string;
  accountType: string;
}

export function draftOf(a: Account): AccountDraft {
  return {
    name: a.name,
    bankName: a.bank?.bankName ?? '',
    accountNumber: a.bank?.accountNumber ?? '',
    branch: a.bank?.branch ?? '',
    provider: a.mfs?.provider ?? 'BKASH',
    phoneNumber: a.mfs?.phoneNumber ?? '',
    accountType: a.mfs?.accountType ?? '',
  };
}

export type AccountErrors = Partial<Record<'name' | 'bankName' | 'accountNumber' | 'phoneNumber', MessageKey>>;

export function validateAccount(a: Account, d: AccountDraft): AccountErrors {
  const errors: AccountErrors = {};
  const need = (field: keyof AccountErrors) => {
    if (d[field].trim() === '') errors[field] = 'finance.wallet.required';
  };
  need('name');
  if (a.bank) {
    need('bankName');
    need('accountNumber');
  }
  if (a.mfs) need('phoneNumber');
  return errors;
}

/** `PATCH /finance/accounts/:id`. The detail block is only sent for the account's own type (the server rejects others). */
export function accountBody(a: Account, d: AccountDraft): Record<string, unknown> {
  return {
    name: d.name.trim(),
    ...(a.bank ? { bankDetail: { bankName: d.bankName.trim(), accountNumber: d.accountNumber.trim(), branch: d.branch.trim() } } : {}),
    ...(a.mfs ? { mfsDetail: { provider: d.provider, phoneNumber: d.phoneNumber.trim(), accountType: d.accountType.trim() } } : {}),
  };
}
