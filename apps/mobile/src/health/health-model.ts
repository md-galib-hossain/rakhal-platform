/**
 * Healthcare (T4, PR 1): pure parsing, rules and request shapes. Data and behaviour follow the web
 * `features/health` (stat strip, sick bay, case overview timeline, report sickness). No React Native imports, so
 * `node --test` runs it.
 */
import { farmDayKey } from '@rakhal/domain';
import { parseDecimalInput } from '../components/forms/decimal-input.ts';
import { can } from '../permissions/can.ts';
import type { MessageKey } from '../i18n/messages.ts';

export const HEALTH_PAGE_SIZE = 20;

export const CONDITIONS = ['MASTITIS', 'LAMENESS', 'METRITIS', 'KETOSIS', 'MILK_FEVER', 'FEVER', 'INJURY', 'OTHER'] as const;
export type HealthCondition = (typeof CONDITIONS)[number];

export const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type HealthPriority = (typeof PRIORITIES)[number];


export type CaseStatus = 'ACTIVE' | 'IMPROVING' | 'WORSENING' | 'STABLE' | 'RECOVERED' | 'MORTALITY' | 'CLOSED';
/** `ALL` = no status param: the server then returns every open case. */
export const STATUS_FILTERS = ['ALL', 'ACTIVE', 'IMPROVING', 'WORSENING', 'STABLE', 'RECOVERED'] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];

/** The web's preset symptoms; `value` is what the server stores (free text), so it stays English. */
export const SYMPTOMS: readonly { value: string; labelKey: MessageKey }[] = [
  { value: 'Limping/Lameness', labelKey: 'health.symptom.limping' },
  { value: 'Coughing', labelKey: 'health.symptom.coughing' },
  { value: 'Diarrhea', labelKey: 'health.symptom.diarrhea' },
  { value: 'Eye Discharge', labelKey: 'health.symptom.eyeDischarge' },
  { value: 'Udder Swelling', labelKey: 'health.symptom.udderSwelling' },
  { value: 'Nasal Discharge', labelKey: 'health.symptom.nasalDischarge' },
  { value: 'Fever', labelKey: 'health.symptom.fever' },
];

export const CONDITION_KEYS: Record<HealthCondition, MessageKey> = {
  MASTITIS: 'health.condition.mastitis',
  LAMENESS: 'health.condition.lameness',
  METRITIS: 'health.condition.metritis',
  KETOSIS: 'health.condition.ketosis',
  MILK_FEVER: 'health.condition.milkFever',
  FEVER: 'health.condition.fever',
  INJURY: 'health.condition.injury',
  OTHER: 'health.condition.other',
};

export const PRIORITY_KEYS: Record<HealthPriority, MessageKey> = {
  LOW: 'health.priority.low',
  MEDIUM: 'health.priority.medium',
  HIGH: 'health.priority.high',
  CRITICAL: 'health.priority.critical',
};

export const PRIORITY_HINT_KEYS: Record<HealthPriority, MessageKey> = {
  LOW: 'health.priorityHint.low',
  MEDIUM: 'health.priorityHint.medium',
  HIGH: 'health.priorityHint.high',
  CRITICAL: 'health.priorityHint.critical',
};

export const PRIORITY_TONES = { LOW: 'neutral', MEDIUM: 'info', HIGH: 'warning', CRITICAL: 'destructive' } as const;


export const STATUS_FILTER_KEYS: Record<StatusFilter, MessageKey> = {
  ALL: 'health.filter.allOpen',
  ACTIVE: 'health.filter.awaiting',
  IMPROVING: 'health.filter.improving',
  WORSENING: 'health.filter.worsening',
  STABLE: 'health.filter.stable',
  RECOVERED: 'health.filter.recovered',
};

export const STATUS_KEYS: Record<CaseStatus, MessageKey> = {
  ACTIVE: 'health.status.awaiting',
  IMPROVING: 'health.status.improving',
  WORSENING: 'health.status.worsening',
  STABLE: 'health.status.stable',
  RECOVERED: 'health.status.recovered',
  MORTALITY: 'health.status.mortality',
  CLOSED: 'health.status.closed',
};

export const STATUS_TONES_BY_CASE = {
  ACTIVE: 'warning',
  IMPROVING: 'success',
  WORSENING: 'destructive',
  STABLE: 'info',
  RECOVERED: 'success',
  MORTALITY: 'neutral',
  CLOSED: 'neutral',
} as const;

// ---- parsing ----

type Raw = Record<string, unknown>;

const obj = (v: unknown): Raw => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | null => (list.includes(v as T) ? (v as T) : null);
const CASE_STATUSES = Object.keys(STATUS_KEYS) as CaseStatus[];

/** `GET /health/summary`: the tab badges and the "do not sell" line. */
export interface HealthSummary {
  sickCases: number;
  /** Late plus due today. */
  workDue: number;
  heldAnimals: number;
  sickAnimals: number;
  /** Animals with a vaccination or deworming late or due within a week. */
  dueAnimals: number;
  herd: { animals: number; healthy: number; healthyPct: number | null };
}

export function parseSummary(data: unknown): HealthSummary {
  const d = obj(data);
  const work = obj(d.work);
  return {
    sickCases: num(obj(d.sick).cases) ?? 0,
    workDue: (num(work.late) ?? 0) + (num(work.today) ?? 0),
    heldAnimals: num(obj(d.withholding).animals) ?? 0,
    sickAnimals: num(obj(d.sick).animals) ?? 0,
    dueAnimals: num(obj(d.due).animals) ?? 0,
    herd: {
      animals: num(obj(d.herd).animals) ?? 0,
      healthy: num(obj(d.herd).healthy) ?? 0,
      healthyPct: num(obj(d.herd).healthyPct),
    },
  };
}

/** `GET /health/dashboard`, the "Herd health" sheet. */
export interface HerdHealth {
  healthyPct: number;
  healthy: number;
  total: number;
  medicineExpense: number;
  month: { newCases: number; recovered: number; deaths: number; cost: number };
}

export function parseHerdHealth(data: unknown): HerdHealth {
  const d = obj(data);
  return {
    healthyPct: num(d.herdHealthScore) ?? 0,
    healthy: num(d.healthyAnimalCount) ?? 0,
    total: num(d.totalAnimalCount) ?? 0,
    medicineExpense: num(d.medicineExpense) ?? 0,
    month: {
      newCases: num(obj(d.month).newCases) ?? 0,
      recovered: num(obj(d.month).recovered) ?? 0,
      deaths: num(obj(d.month).deaths) ?? 0,
      cost: num(obj(d.month).cost) ?? 0,
    },
  };
}

export interface HeldAnimal {
  cow: Cow;
  /** `null` = that product is not held. */
  milkUntil: string | null;
  meatUntil: string | null;
  releasable: boolean;
  /** Every hold behind the row; releasing the animal releases each one. */
  withdrawalIds: string[];
}

/** `GET /health/withholding`, one row per animal. */
export function parseHeldPage(data: unknown, meta: unknown): { items: HeldAnimal[]; nextCursor: string | null } {
  const m = obj(meta);
  return {
    items: arr(data).map((raw) => {
      const r = obj(raw);
      return {
        cow: parseCow(r.cattle, ''),
        milkUntil: r.milkHeld === true ? str(r.milkUntil) : null,
        meatUntil: r.meatHeld === true ? str(r.meatUntil) : null,
        releasable: r.releasable === true,
        withdrawalIds: arr(r.withdrawalIds).filter((id): id is string => typeof id === 'string'),
      };
    }),
    nextCursor: m.hasNextPage === true ? str(m.endCursor) : null,
  };
}

export interface Cow {
  id: string;
  tagNumber: string;
  name: string | null;
}

export const cowName = (cow: Cow): string => cow.name ?? cow.tagNumber;

function parseCow(raw: unknown, fallbackId: unknown): Cow {
  const c = obj(raw);
  return { id: str(c.id) ?? str(fallbackId) ?? '', tagNumber: str(c.tagNumber) ?? '—', name: str(c.name) };
}

export interface CaseTask {
  id: string;
  title: string;
  dueDateTime: string;
  status: string;
  stepNumber: number | null;
  totalSteps: number | null;
  completedAt: string | null;
}

function parseTask(raw: unknown): CaseTask {
  const t = obj(raw);
  return {
    id: str(t.id) ?? '',
    title: str(t.title) ?? '—',
    dueDateTime: str(t.dueDateTime) ?? '',
    status: str(t.status) ?? 'PENDING',
    stepNumber: num(t.stepNumber),
    totalSteps: num(t.totalSteps),
    completedAt: str(t.completedAt),
  };
}

export interface SickCase {
  id: string;
  caseCode: string;
  cow: Cow;
  condition: HealthCondition | null;
  note: string | null;
  priority: HealthPriority;
  status: CaseStatus;
  shedName: string | null;
  startDate: string;
  planName: string | null;
  currentStep: number;
  totalSteps: number;
  nextTask: CaseTask | null;
  withdrawalDaysLeft: number | null;
  withholding: boolean;
}

export function parseSickCase(raw: unknown): SickCase {
  const r = obj(raw);
  const task = arr(r.tasks)[0];
  return {
    id: str(r.id) ?? '',
    caseCode: str(r.caseCode) ?? '',
    cow: parseCow(r.cattle, r.cattleId),
    condition: oneOf(CONDITIONS, r.condition),
    note: str(r.note),
    priority: oneOf(PRIORITIES, r.priority) ?? 'MEDIUM',
    status: oneOf(CASE_STATUSES, r.status) ?? 'ACTIVE',
    shedName: str(r.shedName),
    startDate: str(r.startDate) ?? '',
    planName: str(obj(r.healthPlan).name),
    currentStep: num(r.currentStep) ?? 0,
    totalSteps: num(r.totalSteps) ?? 0,
    nextTask: task ? parseTask(task) : null,
    withdrawalDaysLeft: num(r.withdrawalDaysLeft),
    withholding: r.isSafetyWithholdingActive === true,
  };
}

export function parseSickBayPage(data: unknown, meta: unknown): { items: SickCase[]; nextCursor: string | null; hasMore: boolean } {
  const m = obj(meta);
  const nextCursor = str(m.endCursor);
  return { items: arr(data).map(parseSickCase), nextCursor, hasMore: m.hasNextPage === true && nextCursor !== null };
}

export function buildSickBayQuery(
  status: StatusFilter,
  priority: HealthPriority | null,
  search: string,
  cursor: string | null,
): Record<string, string | number> {
  const query: Record<string, string | number> = { limit: HEALTH_PAGE_SIZE };
  if (status !== 'ALL') query.status = status;
  if (priority) query.priority = priority;
  if (search.trim()) query.search = search.trim();
  if (cursor) query.cursor = cursor;
  return query;
}

// ---- days ----

const DAY_MS = 86_400_000;

/** Whole farm-local days from `from` to `to`; 0 = the same day. NaN when a date is unreadable. */
export function farmDaysBetween(from: string, to: number): number {
  const start = Date.parse(from);
  if (Number.isNaN(start)) return Number.NaN;
  return Math.round((Date.parse(farmDayKey(to)) - Date.parse(farmDayKey(start))) / DAY_MS);
}

/** Which day of the illness it is; the report day is day 1. */
export function dayOfIllness(startDate: string, now: number): number {
  const days = farmDaysBetween(startDate, now);
  return Number.isNaN(days) ? 1 : Math.max(1, days + 1);
}

export interface NextStep {
  key: MessageKey;
  days: number;
  overdue: boolean;
}

/** How the next protocol step relates to today, worded like the web reminder. */
export function nextStepWhen(dueDateTime: string, now: number): NextStep {
  const passed = farmDaysBetween(dueDateTime, now);
  const days = Number.isNaN(passed) ? 0 : passed === 0 ? 0 : -passed;
  if (days === 0) return { key: 'health.step.today', days, overdue: false };
  if (days === 1) return { key: 'health.step.tomorrow', days, overdue: false };
  if (days > 1) return { key: 'health.step.inDays', days, overdue: false };
  return { key: 'health.step.overdue', days: -days, overdue: true };
}

// ---- case detail ----

export type CaseEvent =
  | { kind: 'opened'; id: string; at: string; priority: HealthPriority; actor: string | null }
  | { kind: 'update'; id: string; at: string; progress: string; temperature: number | null; observation: string | null; actor: string | null }
  | { kind: 'treatment'; id: string; at: string; medicine: string | null; dose: string | null; route: string | null; actor: string | null }
  | { kind: 'stepDone'; id: string; at: string; title: string }
  | { kind: 'step'; id: string; at: string; status: string; title: string }
  | { kind: 'closed'; id: string; at: string; status: CaseStatus; reason: string | null }
  | { kind: 'mortality'; id: string; at: string; cause: string | null };

export interface CaseDetail extends SickCase {
  symptoms: string[];
  progressPercentage: number;
  lastDoseAt: string | null;
  nextDoseAt: string | null;
  safeDate: string | null;
  summary: { daysSick: number; treatmentCount: number; stepsDone: number; stepsTotal: number; totalCost: number } | null;
  events: CaseEvent[];
}

/** A person's name is shown; a raw user id (cuid / uuid) is not. */
export function readableActor(actor: unknown): string | null {
  const a = str(actor);
  if (!a) return null;
  return /^c[a-z0-9]{20,}$/.test(a) || /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(a) ? null : a;
}

function caseEvents(r: Raw, base: SickCase, tasks: CaseTask[]): CaseEvent[] {
  const events: CaseEvent[] = [
    { kind: 'opened', id: `opened-${base.id}`, at: base.startDate, priority: base.priority, actor: readableActor(r.reportedBy) },
  ];
  for (const raw of arr(r.healthUpdates)) {
    const u = obj(raw);
    events.push({
      kind: 'update',
      id: `update-${String(u.id)}`,
      at: str(u.recordedAt) ?? '',
      progress: str(u.clinicalProgress) ?? 'STABLE',
      // A Prisma Decimal: it arrives as a string.
      temperature: num(typeof u.temperature === 'string' && u.temperature !== '' ? Number(u.temperature) : u.temperature),
      observation: str(u.observation),
      actor: readableActor(u.recordedBy),
    });
  }
  // A step recorded through a treatment shows once, as the treatment.
  const logged = new Set<string>();
  for (const raw of arr(r.treatmentLogs)) {
    const log = obj(raw);
    const taskId = str(log.healthTaskId);
    if (taskId) logged.add(taskId);
    const amount = num(log.doseAmount) ?? str(log.doseAmount);
    events.push({
      kind: 'treatment',
      id: `treatment-${String(log.id)}`,
      at: str(log.administeredAt) ?? '',
      medicine: str(log.medicineName),
      dose: amount !== null ? `${amount} ${str(log.doseUnit) ?? ''}`.trim() : null,
      route: str(log.route),
      actor: readableActor(log.administeredBy),
    });
  }
  for (const task of tasks) {
    if (task.status === 'PENDING') continue; // the future, not history
    if (task.status === 'COMPLETED') {
      if (!logged.has(task.id)) events.push({ kind: 'stepDone', id: `step-${task.id}`, at: task.completedAt ?? task.dueDateTime, title: task.title });
      continue;
    }
    events.push({ kind: 'step', id: `step-${task.id}`, at: task.dueDateTime, status: task.status, title: task.title });
  }
  const mortality = r.mortalityRecord ? obj(r.mortalityRecord) : null;
  const closedDate = str(r.closedDate);
  if (mortality) {
    events.push({ kind: 'mortality', id: `mortality-${base.id}`, at: str(mortality.deathDate) ?? '', cause: str(mortality.primaryCauseOfDeath) });
  } else if (closedDate) {
    events.push({ kind: 'closed', id: `closed-${base.id}`, at: closedDate, status: base.status, reason: str(r.closeReason) });
  }
  // Newest first; the opening stays last when timestamps tie.
  return events.sort((a, b) => b.at.localeCompare(a.at) || (a.kind === 'opened' ? 1 : b.kind === 'opened' ? -1 : 0));
}

export function parseCaseDetail(data: unknown): CaseDetail {
  const r = obj(data);
  const tasks = arr(r.tasks).map(parseTask);
  const base = parseSickCase({ ...r, tasks: tasks.length ? arr(r.tasks).filter((t) => obj(t).status === 'PENDING') : [] });
  const summary = r.summary ? obj(r.summary) : null;
  const withdrawal = obj(r.activeSafetyWithdrawal);
  return {
    ...base,
    symptoms: arr(r.symptoms).filter((s): s is string => typeof s === 'string'),
    progressPercentage: num(r.progressPercentage) ?? 0,
    lastDoseAt: str(obj(r.lastDose).administeredAt),
    nextDoseAt: str(obj(r.nextDose).dueDateTime),
    safeDate: str(withdrawal.safeMilkDate) ?? str(withdrawal.safeMeatDate),
    summary: summary
      ? {
          daysSick: num(summary.daysSick) ?? 0,
          treatmentCount: num(summary.treatmentCount) ?? 0,
          stepsDone: num(summary.stepsDone) ?? 0,
          stepsTotal: num(summary.stepsTotal) ?? 0,
          totalCost: num(summary.totalCost) ?? 0,
        }
      : null,
    events: caseEvents(r, base, tasks),
  };
}

// ---- report sickness ----

export const TEMPERATURE_MIN = 35;
export const TEMPERATURE_MAX = 45;
export const FEVER_ABOVE = 39.5;

export interface ReportForm {
  cow: Cow | null;
  condition: HealthCondition | null;
  priority: HealthPriority;
  symptoms: readonly string[];
  otherSymptoms: string;
  temperature: string;
  note: string;
  /** When the sickness was seen, as picked by the worker. `null` = the moment of saving. */
  seenAt: number | null;
}

export function emptyReportForm(cow: Cow | null): ReportForm {
  return { cow, condition: null, priority: 'MEDIUM', symptoms: [], otherSymptoms: '', temperature: '', note: '', seenAt: null };
}

/** `empty` is fine (not measured); `invalid` blocks the save. */
export function readTemperature(text: string): { state: 'empty' } | { state: 'invalid' } | { state: 'ok'; value: number } {
  const parsed = parseDecimalInput(text, { decimals: 1 });
  if (parsed.kind === 'empty') return { state: 'empty' };
  if (parsed.value === null || parsed.value < TEMPERATURE_MIN || parsed.value > TEMPERATURE_MAX) return { state: 'invalid' };
  return { state: 'ok', value: parsed.value };
}

export interface ReportErrors {
  cow?: MessageKey;
  condition?: MessageKey;
  temperature?: MessageKey;
  seenAt?: MessageKey;
}

/** The picker's day and clock time, read on the phone's clock (as the event form does). */
export function seenAtFrom(day: string, hour: number, minute: number): number {
  const [y = 0, m = 1, d = 1] = day.split('-').map(Number);
  return new Date(y, m - 1, d, hour, minute).getTime();
}

export function validateReport(form: ReportForm, now: number = Date.now()): ReportErrors {
  const errors: ReportErrors = {};
  if (!form.cow) errors.cow = 'health.report.error.cow';
  if (!form.condition) errors.condition = 'health.report.error.condition';
  if (readTemperature(form.temperature).state === 'invalid') errors.temperature = 'health.report.error.temperature';
  if (form.seenAt !== null && form.seenAt > now) errors.seenAt = 'health.report.error.future';
  return errors;
}

/**
 * The event API refuses without both (route guard `cattle.event`, then the ILLNESS type's own permission).
 */
export function canReportSickness(permissions: Parameters<typeof can>[0]): boolean {
  return can(permissions, 'cattle.event') && can(permissions, 'healthcare.report-sickness');
}

/**
 * `POST /cattle/{id}/events`, type ILLNESS, as web records it: the case AND the animal's timeline entry.
 * `eventAt` is stamped when the worker saves, so a report that waits on the phone keeps the day it was seen.
 * `payload.animalLabel` is only for the phone's sync list; the server drops fields the case does not know.
 * Call only when `validateReport` returned no error.
 */
export function buildReportWrite(form: ReportForm, now: number): { path: string; body: Record<string, unknown> } {
  const temperature = readTemperature(form.temperature);
  const typed = form.otherSymptoms
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const symptoms = [...new Set([...form.symptoms, ...typed])];
  const note = form.note.trim();
  return {
    path: `/cattle/${encodeURIComponent(form.cow?.id ?? '')}/events`,
    body: {
      type: 'ILLNESS',
      eventAt: new Date(form.seenAt ?? now).toISOString(),
      payload: {
        condition: form.condition,
        severity: form.priority,
        // A sickness report is always treatment; preventive care goes through health plans.
        careType: 'CURATIVE',
        ...(symptoms.length ? { symptoms } : null),
        ...(temperature.state === 'ok' ? { temperature: temperature.value } : null),
        ...(form.cow ? { animalLabel: [form.cow.tagNumber, form.cow.name].filter(Boolean).join(' · ') } : null),
      },
      ...(note ? { notes: note } : null),
    },
  };
}

/** An open case with the same condition. The event API would still save a second one (warning only), so the form blocks. */
export function findBlockingCase(cases: readonly SickCase[], condition: HealthCondition | null): SickCase | undefined {
  return condition ? cases.find((c) => c.condition === condition) : undefined;
}

/** The next page without the rows already shown: a list that changed between two requests repeats some. */
export function appendNew<T>(shown: readonly T[], more: readonly T[], keyOf: (row: T) => string): T[] {
  const seen = new Set(shown.map(keyOf));
  return [...shown, ...more.filter((row) => !seen.has(keyOf(row)))];
}
