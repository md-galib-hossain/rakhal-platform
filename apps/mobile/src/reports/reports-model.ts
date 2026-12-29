/**
 * Monthly farm report, pure part (T-20261229-galib-06): parsers for `/reports/months` and `/reports/:id`, the reading
 * order, and how a figure is worded. API contract: docs/work/claims/RPTM1.md; rules mirror apps/web/features/reports.
 * A figure that was not recorded is never shown as 0. No React Native imports: node --test imports this file.
 */
import { en, type MessageKey } from '../i18n/messages.ts';
import type { Formatters } from '../i18n/formatters.ts';

export type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

export const POLL_MS = 3_000;
/** Polling gives up after this and offers "Check again". */
export const POLL_MAX_MS = 10 * 60_000;

export type ReportStatus = 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export interface ReportSummary {
  id: string;
  status: ReportStatus;
  hasPdf: boolean;
  errorCategory: string | null;
}

export interface ReportMonth {
  /** "YYYY-MM" */
  month: string;
  report: ReportSummary | null;
}

export type MetricValue =
  | { state: 'value'; value: number; unit: string }
  | { state: 'missing' | 'not_calculated' | 'not_applicable' };

export interface Comparison {
  previous: MetricValue;
  current: MetricValue;
  percentChange: number | null;
}

export interface MetricRow {
  key: string;
  label: string | null;
  value: MetricValue;
}

export interface Metric {
  id: string;
  value: MetricValue;
  source: string | null;
  comparison: Comparison | null;
  series: { day: string; value: MetricValue }[];
  rows: MetricRow[];
}

export interface Section {
  id: string;
  domain: string;
  titleKey: string;
  metrics: Metric[];
}

export interface ReportDocumentData {
  farmName: string;
  generatedAt: string;
  previousMonth: string | null;
  includesFinance: boolean;
  sections: Section[];
  exceptions: { code: string; messageKey: string; cattleIds: string[] }[];
  coverage: { expected: number; recorded: number };
  notes: string[];
}

export interface ReportDetail extends ReportSummary {
  document: ReportDocumentData | null;
}

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Raw) : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const present = <T>(v: T | null): v is T => v !== null;

const STATUSES: readonly string[] = ['QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED'];

export function parseReport(raw: unknown): ReportSummary | null {
  const o = obj(raw);
  const id = str(o?.id);
  const status = str(o?.status);
  if (!o || !id || !status || !STATUSES.includes(status)) return null;
  return { id, status: status as ReportStatus, hasPdf: o.hasPdf === true, errorCategory: str(o.errorCategory) };
}

export function parseMonths(raw: unknown): ReportMonth[] | null {
  const items = obj(raw)?.items;
  if (!Array.isArray(items)) return null;
  return items
    .map((item) => {
      const o = obj(item);
      const month = str(o?.month);
      return o && month && /^\d{4}-\d{2}$/.test(month) ? { month, report: parseReport(o.report) } : null;
    })
    .filter(present);
}

export const isPending = (status: ReportStatus | undefined): boolean => status === 'QUEUED' || status === 'PROCESSING';

function parseValue(raw: unknown): MetricValue {
  const o = obj(raw);
  if (o?.state === 'value') {
    const value = num(o.value);
    return value === null ? { state: 'not_calculated' } : { state: 'value', value, unit: str(o.unit) ?? '' };
  }
  return { state: o?.state === 'not_applicable' ? 'not_applicable' : o?.state === 'not_calculated' ? 'not_calculated' : 'missing' };
}

function parseMetric(raw: unknown): Metric | null {
  const o = obj(raw);
  const id = str(o?.metricId);
  if (!o || !id) return null;
  const c = obj(o.comparison);
  return {
    id,
    value: parseValue(o.value),
    source: str(o.source),
    comparison: c ? { previous: parseValue(c.previous), current: parseValue(c.current), percentChange: num(c.percentChange) } : null,
    series: list(o.series).map((p) => ({ day: str(obj(p)?.key) ?? '', value: parseValue(obj(p)?.value) })),
    rows: list(o.rows).map((r) => ({ key: str(obj(r)?.key) ?? '', label: str(obj(r)?.label), value: parseValue(obj(r)?.value) })),
  };
}

/** Reading order, whatever order the payload has. */
const DOMAIN_ORDER = ['milk', 'finance', 'health', 'reproduction', 'feed', 'cow_profile'];
/** Money reads as a statement. Ids not listed keep their order, after these. */
const MONEY_ORDER = [
  'finance.opening_cash_balance',
  'finance.cash_received',
  'finance.cash_paid',
  'finance.net_cash_flow',
  'finance.closing_cash_balance',
  'finance.expenses_total',
];
const rank = (order: readonly string[], value: string): number => {
  const i = order.indexOf(value);
  return i === -1 ? order.length : i;
};

export function parseDocument(raw: unknown): ReportDocumentData | null {
  const o = obj(raw);
  if (!o || !Array.isArray(o.sections)) return null;
  const sections = o.sections
    .map((item) => {
      const s = obj(item);
      const domain = str(s?.domain);
      if (!s || !domain) return null;
      const metrics = list(s.metrics).map(parseMetric).filter(present);
      if (domain === 'finance') metrics.sort((a, b) => rank(MONEY_ORDER, a.id) - rank(MONEY_ORDER, b.id));
      return metrics.length > 0 ? { id: str(s.id) ?? domain, domain, titleKey: str(s.titleKey) ?? '', metrics } : null;
    })
    .filter(present)
    .sort((a, b) => rank(DOMAIN_ORDER, a.domain) - rank(DOMAIN_ORDER, b.domain));
  const quality = obj(o.dataQuality);
  const coverage = obj(quality?.coverage);
  return {
    farmName: str(obj(o.farm)?.name) ?? '',
    generatedAt: str(o.generatedAt) ?? '',
    previousMonth: str(obj(o.previousPeriod)?.startDate)?.slice(0, 7) ?? null,
    includesFinance: o.includesFinance === true,
    sections,
    exceptions: list(o.exceptions).map((item) => {
      const e = obj(item);
      return {
        code: str(e?.code) ?? '',
        messageKey: str(e?.messageKey) ?? '',
        cattleIds: list(e?.cattleIds).filter((id): id is string => typeof id === 'string'),
      };
    }),
    coverage: { expected: num(coverage?.expected) ?? 0, recorded: num(coverage?.recorded) ?? 0 },
    notes: list(quality?.notes).filter((n): n is string => typeof n === 'string'),
  };
}

export function parseDetail(raw: unknown): ReportDetail | null {
  const summary = parseReport(raw);
  return summary ? { ...summary, document: parseDocument(obj(raw)?.payload) } : null;
}

/** Sections the account may read: money needs `finance.read`. */
export const visibleSections = (doc: ReportDocumentData, finance: boolean): Section[] =>
  doc.sections.filter((s) => s.domain !== 'finance' || finance);

/* ------------------------------------------------------------------ headline */

const LEAD_ID = 'milk.total_yield';
const HEADLINE_IDS = [
  'finance.net_cash_flow',
  'health.cases_opened',
  'reproduction.calvings',
  'milk.avg_daily_yield',
  'milk.cows_with_data',
];

/** The big figure (milk, or the first one there is) and up to three more beside it. */
export function headline(sections: readonly Section[]): { lead: Metric | null; rest: Metric[] } {
  const byId = new Map(sections.flatMap((s) => s.metrics.map((m) => [m.id, m] as const)));
  const picked = [LEAD_ID, ...HEADLINE_IDS].flatMap((id) => byId.get(id) ?? []);
  return { lead: picked[0] ?? null, rest: picked.slice(1, 4) };
}

/* ------------------------------------------------------------------ words */

const camel = (part: string): string => {
  const [head = '', ...tail] = (part === part.toUpperCase() ? part.toLowerCase() : part).split('_');
  return head + tail.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('');
};
const dotted = (id: string): string => id.split('.').map(camel).join('.');

/** `milk.brand_new` -> "Brand new": an id this app has no text for is readable, never a raw key. */
export function humanize(id: string): string {
  const words = id.slice(id.lastIndexOf('.') + 1).replace(/[_-]+/g, ' ').trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function lookup(t: Translate, key: string, fallback: string): string {
  return key in en ? t(key as MessageKey) : fallback;
}

export const metricLabel = (t: Translate, id: string): string => lookup(t, `report.metric.${dotted(id)}`, humanize(id));
/** Sources the figure's name already says ("Cash received" from the cash ledger): naming them is noise. */
const PLAIN_SOURCES = new Set(['cash_ledger', 'expense_accrual', 'recordedActual', 'recordedRefusal', 'distributionCost', 'vet_fee']);
/** The note under a figure: only where it changes how the figure should be read. */
export const sourceLabel = (t: Translate, source: string | null): string | null =>
  source === null || PLAIN_SOURCES.has(source) ? null : lookup(t, `report.source.${camel(source)}`, humanize(source));
export const sectionLabel = (t: Translate, section: Section): string =>
  lookup(t, `report.section.${camel(section.titleKey.slice(section.titleKey.lastIndexOf('.') + 1) || section.domain)}`, humanize(section.domain));
export const noteLabel = (t: Translate, key: string): string => lookup(t, `report.dq.${camel(key.slice(key.lastIndexOf('.') + 1))}`, humanize(key));
export const exceptionLabel = (t: Translate, code: string): string => lookup(t, `report.exception.${dotted(code)}`, humanize(code));
export const failureLabel = (t: Translate, category: string | null): string =>
  lookup(t, `report.failure.${camel(category ?? 'GENERATION_FAILED')}`, t('report.failure.generationFailed'));

const UNIT_KEYS: Record<string, MessageKey> = {
  L: 'report.unit.l',
  kg: 'report.unit.kg',
  'cow-days': 'report.unit.cowDays',
  days: 'report.unit.days',
  tasks: 'report.unit.tasks',
  treatments: 'report.unit.treatments',
  'BDT/cow-day': 'report.unit.perCowDay',
  'BDT/L': 'report.unit.perLitre',
};
/** Units the metric's name already says ("Low stock feed items"): the number alone, so no "1 items". */
const SAID_BY_LABEL = new Set(['count', '', 'cows', 'items', 'cases', 'withdrawals']);

const round2 = (n: number): number => Math.round(n * 100) / 100;
/** Up to two decimals, none when there are none. */
const decimals = (n: number): number => {
  const r = round2(n);
  return Number.isInteger(r) ? 0 : Number.isInteger(round2(r * 10)) ? 1 : 2;
};

export function figure(t: Translate, format: Formatters, value: MetricValue): string {
  if (value.state === 'not_applicable') return '—';
  if (value.state !== 'value') return t(value.state === 'missing' ? 'report.state.missing' : 'report.state.notCalculated');
  const amount = round2(value.value);
  const opts = { fractionDigits: decimals(amount) };
  if (value.unit.startsWith('BDT')) {
    const money = `${amount < 0 ? '−' : ''}${format.moneySafe(Math.abs(amount), opts)}`;
    const per = UNIT_KEYS[value.unit];
    return per ? `${money} ${t(per)}` : money;
  }
  const text = `${amount < 0 ? '−' : ''}${format.numberSafe(Math.abs(amount), opts)}`;
  if (value.unit === '%') return `${text}%`;
  if (SAID_BY_LABEL.has(value.unit)) return text;
  const key = UNIT_KEYS[value.unit];
  return `${text} ${key ? t(key) : value.unit}`;
}

/** "+12.5%" / "−3%". Null when there is no honest percentage: nothing to compare with, or a sign flip. */
export function changeText(format: Formatters, comparison: Comparison | null): string | null {
  if (!comparison || comparison.percentChange === null) return null;
  const { current, previous } = comparison;
  if (current.state === 'value' && previous.state === 'value' && current.value * previous.value < 0) return null;
  const n = Math.round(comparison.percentChange * 10) / 10;
  const text = format.numberSafe(Math.abs(n), { fractionDigits: Number.isInteger(n) ? 0 : 1 });
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${text}%`;
}

const ID_LIKE = /^(?:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|c[a-z0-9]{20,})$/i;

/** A database id as a row name means an animal that no longer resolves. */
export const rowName = (t: Translate, row: MetricRow): string =>
  row.label ?? (ID_LIKE.test(row.key) ? t('report.removed') : humanize(row.key));

/* ------------------------------------------------------------------ errors */

const reasonOf = (error: unknown): string | null => str(obj(obj((error as { body?: unknown } | null)?.body)?.details)?.reason);

/** Why "Prepare" or "Update" did not work, in the app's words. */
export function makeErrorKey(error: unknown): MessageKey {
  const e = error as { name?: string; status?: number } | null;
  if (e?.name === 'NetworkError') return 'report.error.offline';
  if (reasonOf(error) === 'REPORT_TOO_MANY_IN_FLIGHT') return 'report.error.busy';
  return e?.status === 403 ? 'report.error.forbidden' : 'report.error.make';
}
