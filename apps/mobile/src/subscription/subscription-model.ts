/**
 * Billing and subscription (T-20261227-galib-01): pure parsing and rules, no React. The server owns prices, totals and
 * entitlement; this only decides what to show and which billing route a plan button should call.
 */
import type { MessageKey } from '../i18n/messages.ts';

export type Period = 'MONTHLY' | 'YEARLY';

export interface Plan {
  id: string;
  name: string;
  monthlyPrice: number;
  yearlyPrice: number | null;
  maxCattle: number | null;
  maxMembers: number | null;
  features: string[];
}

export interface Subscription {
  status: string;
  planId: string | null;
  planName: string | null;
  expiresAt: string | null;
  usageCattle: number;
  usageMembers: number;
  maxCattle: number | null;
  maxMembers: number | null;
  pendingPlanName: string | null;
  pendingAt: string | null;
}

export interface Invoice {
  id: string;
  number: string | null;
  planId: string;
  period: Period;
  total: number;
  status: string;
  createdAt: string;
}

export interface LegalDocument {
  id: string;
  title: string;
  content: string;
}

export interface Preview {
  subtotal: number;
  discount: number;
  credit: number;
  tax: number;
  total: number;
}

export interface CheckoutOutcome {
  invoiceId: string;
  invoiceStatus: string;
  redirectUrl: string | null;
  /** False when the server has no payment gateway configured. */
  gatewayReady: boolean;
  /** The server already had this attempt: it returns the invoice, not a new payment page. */
  replayed: boolean;
}

type Raw = Record<string, unknown>;

const obj = (v: unknown): Raw | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Raw) : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
/** Prisma decimals may arrive as strings (LESSONS 2026-12-24), so accept both. */
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

function parsePlan(raw: unknown): Plan | null {
  const o = obj(raw);
  const id = str(o?.id);
  const name = str(o?.name);
  const monthlyPrice = num(o?.monthly_price);
  if (!o || !id || !name || monthlyPrice === null) return null;
  const limits = obj(o.limits);
  return {
    id,
    name,
    monthlyPrice,
    yearlyPrice: num(o.yearly_price),
    maxCattle: num(limits?.max_cattle),
    maxMembers: num(limits?.max_farm_members),
    features: Array.isArray(o.features) ? o.features.filter((f): f is string => typeof f === 'string') : [],
  };
}

export function parsePlans(raw: unknown): Plan[] | null {
  if (!Array.isArray(raw)) return null;
  return raw
    .map(parsePlan)
    .filter((p): p is Plan => p !== null)
    .sort((a, b) => a.monthlyPrice - b.monthlyPrice);
}

export function parseSubscription(raw: unknown): Subscription | null {
  const o = obj(raw);
  const status = str(o?.status);
  if (!o || !status) return null;
  const limits = obj(o.limits);
  const usage = obj(o.usage);
  return {
    status,
    planId: str(o.plan_id),
    planName: str(o.plan_name),
    expiresAt: str(o.expires_at),
    usageCattle: num(usage?.cattle) ?? 0,
    usageMembers: num(usage?.farm_members) ?? 0,
    maxCattle: num(limits?.max_cattle),
    maxMembers: num(limits?.max_farm_members),
    pendingPlanName: str(o.pending_plan_name),
    pendingAt: str(o.pending_effective_at),
  };
}

export function parseInvoice(raw: unknown): Invoice | null {
  const o = obj(raw);
  const id = str(o?.id);
  const total = num(o?.total);
  const status = str(o?.status);
  if (!o || !id || total === null || !status) return null;
  return {
    id,
    number: str(o.invoice_number),
    planId: str(o.plan_id) ?? '',
    period: o.billing_period === 'YEARLY' ? 'YEARLY' : 'MONTHLY',
    total,
    status,
    createdAt: str(o.created_at) ?? '',
  };
}

export function parseInvoices(raw: unknown): Invoice[] | null {
  return Array.isArray(raw) ? raw.map(parseInvoice).filter((i): i is Invoice => i !== null) : null;
}

export function parseCheckout(raw: unknown): CheckoutOutcome | null {
  const o = obj(raw);
  const invoice = parseInvoice(o?.invoice);
  if (!o || !invoice) return null;
  const checkout = obj(o.checkout);
  return {
    invoiceId: invoice.id,
    invoiceStatus: invoice.status,
    redirectUrl: str(checkout?.redirect_url),
    gatewayReady: checkout?.provider_configured !== false,
    replayed: o.idempotent === true,
  };
}

export function parseConsent(raw: unknown): boolean | null {
  const o = obj(raw);
  return typeof o?.all_accepted === 'boolean' ? o.all_accepted : null;
}

export function parseDocuments(raw: unknown): LegalDocument[] | null {
  if (!Array.isArray(raw)) return null;
  return raw.flatMap((item) => {
    const o = obj(item);
    const id = str(o?.id);
    const title = str(o?.title);
    return id && title ? [{ id, title, content: str(o?.content) ?? '' }] : [];
  });
}

export function parsePreview(raw: unknown): Preview | null {
  const o = obj(raw);
  const subtotal = num(o?.subtotal);
  const total = num(o?.total);
  if (!o || subtotal === null || total === null) return null;
  return {
    subtotal,
    total,
    discount: num(o.discount_total) ?? 0,
    credit: num(o.estimated_credit_applied) ?? 0,
    tax: num(o.tax_amount) ?? 0,
  };
}

export function parseFarmProfile(raw: unknown): { phone: string; address: string } | null {
  const o = obj(raw);
  return o ? { phone: str(o.phone) ?? '', address: str(o.address) ?? '' } : null;
}

/** Statuses in which the farm may still use its plan. */
export const isUsable = (status: string): boolean => status === 'ACTIVE' || status === 'TRIALING' || status === 'PAST_DUE';

export const isFree = (plan: Plan): boolean => plan.monthlyPrice === 0;

/** What a price button does. `schedule` never charges; `activate` is the free plan; `pay` and `renew` go to bKash. */
export type PlanAction = 'pay' | 'renew' | 'schedule' | 'activate' | 'none';

export function planAction(plan: Plan, sub: Subscription, plans: readonly Plan[]): PlanAction {
  const current = isUsable(sub.status) ? plans.find((p) => p.id === sub.planId) : undefined;
  const isCurrent = current?.id === plan.id;
  if (isCurrent && isFree(plan)) return 'none';
  // The server schedules a cheaper plan only on a paid-up (ACTIVE) subscription, and rejects anything else.
  if (sub.status === 'ACTIVE' && current && plan.monthlyPrice < current.monthlyPrice) return 'schedule';
  if (isFree(plan)) return 'activate';
  return isCurrent && sub.status === 'ACTIVE' ? 'renew' : 'pay';
}

export const priceFor = (plan: Plan, period: Period): number =>
  period === 'YEARLY' ? (plan.yearlyPrice ?? plan.monthlyPrice * 12) : plan.monthlyPrice;

/** Whole percent saved by paying yearly, or 0 when it saves nothing. */
export function yearlySaving(plan: Plan): number {
  const full = plan.monthlyPrice * 12;
  if (full <= 0 || plan.yearlyPrice === null) return 0;
  return Math.max(0, Math.round((1 - plan.yearlyPrice / full) * 100));
}

export interface FeatureRow {
  key: MessageKey;
  /** The plan shows the row as included when it has any of these. */
  features: readonly string[];
}

export const FEATURE_ROWS: readonly FeatureRow[] = [
  { key: 'billing.feature.herd', features: ['cattle.module', 'milk.module', 'tasks.module'] },
  { key: 'billing.feature.health', features: ['healthcare.module', 'reproduction.module'] },
  { key: 'billing.feature.feed', features: ['feed.formulator'] },
  { key: 'billing.feature.money', features: ['inventory.module', 'finance.module'] },
  { key: 'billing.feature.buyers', features: ['buyers.dispatch'] },
  { key: 'billing.feature.sms', features: ['sms.notifications'] },
  { key: 'billing.feature.reports', features: ['reports.generate', 'reports.scheduled'] },
  { key: 'billing.feature.analytics', features: ['dashboard.advanced', 'scoreboard.read'] },
];

export const hasRow = (plan: Plan, row: FeatureRow): boolean => row.features.some((f) => plan.features.includes(f));

/** Which card the carousel opens on: the farm's plan, else the first paid one. */
export function startIndex(plans: readonly Plan[], sub: Subscription): number {
  const current = plans.findIndex((p) => p.id === sub.planId);
  if (current >= 0 && isUsable(sub.status)) return current;
  return Math.max(0, plans.findIndex((p) => !isFree(p)));
}

const STATUS_KEYS: Readonly<Record<string, MessageKey>> = {
  ACTIVE: 'billing.status.active',
  TRIALING: 'billing.status.trial',
  PAST_DUE: 'billing.status.pastDue',
  EXPIRED: 'billing.status.expired',
  CANCELLED: 'billing.status.cancelled',
  NONE: 'billing.status.none',
};
export const statusKey = (status: string): MessageKey => STATUS_KEYS[status] ?? 'billing.status.none';

export type InvoiceTone = 'success' | 'warning' | 'destructive' | 'info' | 'neutral';
const INVOICE_STATUS: Readonly<Record<string, { key: MessageKey; tone: InvoiceTone }>> = {
  PAID: { key: 'billing.invoice.paid', tone: 'success' },
  PENDING: { key: 'billing.invoice.pending', tone: 'warning' },
  FAILED: { key: 'billing.invoice.failed', tone: 'destructive' },
  REFUNDED: { key: 'billing.invoice.refunded', tone: 'info' },
  VOID: { key: 'billing.invoice.void', tone: 'neutral' },
};
export const invoiceStatus = (status: string): { key: MessageKey; tone: InvoiceTone } =>
  INVOICE_STATUS[status] ?? { key: 'billing.invoice.pending', tone: 'neutral' };

/** Whole days until the plan ends, counting a part day as one; never negative. */
export function daysLeft(expiresAt: string, now: Date): number {
  const ms = new Date(expiresAt).getTime() - now.getTime();
  return Number.isFinite(ms) ? Math.max(0, Math.ceil(ms / 86_400_000)) : 0;
}
