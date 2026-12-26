/**
 * Health plans (web "Protocols" tab): parsers for `/health/plans*`, the form draft and the request bodies.
 * Pure (node --test imports it).
 */
import { parseDecimalInput } from '../../components/forms/decimal-input.ts';
import type { MessageKey } from '../../i18n/messages.ts';

export const PLAN_PAGE_SIZE = 20;
export const PLAN_KINDS = ['ALL', 'TREATMENT', 'PREVENTION', 'BREEDING'] as const;
export type PlanKindFilter = (typeof PLAN_KINDS)[number];
export type PlanKind = Exclude<PlanKindFilter, 'ALL'>;

export const CATEGORIES = ['TREATMENT', 'PREVENTION', 'VACCINATION', 'DEWORMING', 'BREEDING', 'ROUTINE'] as const;
export type PlanCategory = (typeof CATEGORIES)[number];

/** Same mapping as the web wizard: only `category` is asked, `planType` follows from it. */
export const PLAN_TYPE: Record<PlanCategory, 'MEDICAL' | 'PREVENTION' | 'BREEDING' | 'GENERAL'> = {
  TREATMENT: 'MEDICAL',
  PREVENTION: 'PREVENTION',
  VACCINATION: 'PREVENTION',
  DEWORMING: 'PREVENTION',
  BREEDING: 'BREEDING',
  ROUTINE: 'GENERAL',
};

export const CATEGORY_KEYS: Record<PlanCategory, MessageKey> = {
  TREATMENT: 'healthPlans.category.treatment',
  PREVENTION: 'healthPlans.category.prevention',
  VACCINATION: 'healthPlans.category.vaccination',
  DEWORMING: 'healthPlans.category.deworming',
  BREEDING: 'healthPlans.category.breeding',
  ROUTINE: 'healthPlans.category.routine',
};

export const KIND_KEYS: Record<PlanKindFilter, MessageKey> = {
  ALL: 'healthPlans.kind.all',
  TREATMENT: 'healthPlans.category.treatment',
  PREVENTION: 'healthPlans.category.prevention',
  BREEDING: 'healthPlans.category.breeding',
};

const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
/** Prisma Decimals arrive as strings. */
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

export interface PlanStep {
  dayNumber: number;
  title: string;
  actionType: string;
  medicineId: string | null;
  medicineName: string | null;
  doseAmount: number | null;
  doseUnit: string | null;
  doseUnitId: string | null;
  timeOfDay: string | null;
  route: string | null;
  instruction: string | null;
  estimatedTime: string | null;
  milkWithdrawalDays: number | null;
  meatWithdrawalDays: number | null;
  isRequired: boolean | null;
}

export interface HealthPlan {
  id: string;
  name: string;
  category: PlanCategory;
  description: string | null;
  condition: string | null;
  cycleLengthDays: number | null;
  steps: PlanStep[];
  appliedTo: number;
  inProgress: number;
  /** Percent; null until there is something to divide by. */
  rate: number | null;
  kind: PlanKind;
  /** Deleted, but still listed while animals are on it: read only. */
  deleted: boolean;
}

function parseStep(raw: unknown): PlanStep {
  const r = obj(raw);
  return {
    dayNumber: num(r.dayNumber) ?? 1,
    title: str(r.title) ?? '',
    actionType: str(r.actionType) ?? 'MEDICINE',
    medicineId: str(r.medicineId),
    medicineName: str(r.medicineName),
    doseAmount: num(r.doseAmount),
    doseUnit: str(r.doseUnit),
    doseUnitId: str(r.doseUnitId),
    timeOfDay: str(r.timeOfDay),
    route: str(r.route),
    instruction: str(r.instruction),
    estimatedTime: str(r.estimatedTime),
    milkWithdrawalDays: num(r.milkWithdrawalDays),
    meatWithdrawalDays: num(r.meatWithdrawalDays),
    isRequired: typeof r.isRequired === 'boolean' ? r.isRequired : null,
  };
}

export function parsePlan(raw: unknown): HealthPlan {
  const r = obj(raw);
  const stats = obj(r.stats);
  const category = (CATEGORIES as readonly string[]).includes(str(r.category) ?? '') ? (r.category as PlanCategory) : 'ROUTINE';
  const fallback: PlanKind = category === 'TREATMENT' ? 'TREATMENT' : category === 'BREEDING' ? 'BREEDING' : 'PREVENTION';
  const kind = (str(stats.kind) as PlanKind | null) ?? fallback;
  return {
    id: str(r.id) ?? '',
    name: str(r.name) ?? '',
    category,
    description: str(r.description),
    condition: str(r.condition),
    cycleLengthDays: num(r.cycleLengthDays),
    steps: arr(r.steps)
      .map(parseStep)
      .sort((a, b) => a.dayNumber - b.dayNumber),
    appliedTo: num(stats.appliedTo) ?? 0,
    inProgress: num(stats.inProgress) ?? 0,
    rate: num(kind === 'TREATMENT' ? stats.recoveryRate : stats.coverageRate),
    kind,
    deleted: str(r.deletedAt) !== null,
  };
}

export function parsePlanPage(data: unknown, meta: unknown): { items: HealthPlan[]; nextCursor: string | null; hasMore: boolean } {
  const m = obj(meta);
  const nextCursor = str(m.endCursor);
  return { items: arr(data).map(parsePlan), nextCursor, hasMore: m.hasNextPage === true && nextCursor !== null };
}

export function planQuery(kind: PlanKindFilter, search: string, cursor: string | null): Record<string, string | number> {
  return {
    limit: PLAN_PAGE_SIZE,
    ...(kind === 'ALL' ? {} : { kind }),
    ...(search ? { search } : {}),
    ...(cursor ? { cursor } : {}),
  };
}

export interface Shortfall {
  name: string;
  needed: number;
  available: number;
  unit: string;
}

export function parseShortfalls(data: unknown): Shortfall[] {
  const r = obj(data);
  if (r.ok !== false) return [];
  return arr(r.shortfalls).map((raw) => {
    const s = obj(raw);
    return { name: str(s.medicineName) ?? '', needed: num(s.needed) ?? 0, available: num(s.available) ?? 0, unit: str(s.unit) ?? '' };
  });
}

export function parseApplyResult(data: unknown): { applied: number; skipped: number } {
  const r = obj(data);
  return { applied: num(r.appliedCount) ?? 0, skipped: num(r.skippedCount) ?? 0 };
}

/** Day 1 is the start date itself (server rule). `startIso` is a local `YYYY-MM-DD`. */
export function stepDate(startIso: string, dayNumber: number): Date {
  const [y, m, d] = startIso.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + Math.max(0, dayNumber - 1));
}

/* ---- form ---- */

export interface DraftStep {
  key: number;
  day: string;
  medicineId: string | null;
  medicineName: string;
  /** The unit the dose unit must convert to; on edit the saved dose unit stands in for the stock unit. */
  stockUnitId: string | null;
  dose: string;
  unitId: string;
  time: string;
  /** The saved step, so fields the form does not show (route, withdrawal days...) survive an edit. */
  original: PlanStep | null;
}

export interface PlanDraft {
  category: PlanCategory;
  name: string;
  days: string;
  description: string;
  condition: string | null;
  steps: DraftStep[];
}

export function newDraftStep(key: number, day: number): DraftStep {
  return { key, day: String(day), medicineId: null, medicineName: '', stockUnitId: null, dose: '', unitId: '', time: '', original: null };
}

export function emptyDraft(): PlanDraft {
  return { category: 'TREATMENT', name: '', days: '', description: '', condition: null, steps: [newDraftStep(0, 1)] };
}

export function draftFrom(plan: HealthPlan): PlanDraft {
  return {
    category: plan.category,
    name: plan.name,
    days: plan.cycleLengthDays === null ? '' : String(plan.cycleLengthDays),
    description: plan.description ?? '',
    condition: plan.condition,
    steps: plan.steps.map((s, key) => ({
      key,
      day: String(s.dayNumber),
      medicineId: s.medicineId,
      medicineName: s.medicineName ?? s.title,
      stockUnitId: s.doseUnitId,
      dose: s.doseAmount === null ? '' : String(s.doseAmount),
      unitId: s.doseUnitId ?? '',
      time: s.timeOfDay ?? '',
      original: s,
    })),
  };
}

const whole = (text: string): number | null => parseDecimalInput(text, { decimals: 0 }).value;
const amount = (text: string): number | null => parseDecimalInput(text, { decimals: 3 }).value;

/** "8:00" and Bangla digits are accepted; returns "HH:mm", '' for no time, null when unreadable. */
export function readTime(text: string): string | null {
  const latin = text.trim().replace(/[০-৯]/g, (c) => String(c.charCodeAt(0) - 0x09e6));
  if (latin === '') return '';
  const m = /^(\d{1,2}):([0-5]\d)$/.exec(latin);
  if (!m || Number(m[1]) > 23) return null;
  return `${(m[1] ?? '').padStart(2, '0')}:${m[2]}`;
}

/** A step the form can edit. Other kinds (a legacy check-up or note step) are kept as they are. */
export const isMedicineStep = (step: DraftStep): boolean => step.original === null || step.original.actionType === 'MEDICINE';

export function stepProblem(step: DraftStep): MessageKey | null {
  if (!isMedicineStep(step)) return null;
  const day = whole(step.day);
  // An old plan may hold day 0; it is accepted as long as it is left alone.
  if (day === null || (day < 1 && step.original?.dayNumber !== day)) return 'healthPlans.error.day';
  if (!step.medicineId) return 'healthPlans.error.medicine';
  if (!((amount(step.dose) ?? 0) > 0)) return 'healthPlans.error.dose';
  if (!step.unitId) return 'healthPlans.error.unit';
  if (readTime(step.time) === null) return 'healthPlans.error.time';
  return null;
}

export function draftErrors(draft: PlanDraft): { name: MessageKey | null; days: MessageKey | null; steps: (MessageKey | null)[] } {
  return {
    name: draft.name.trim() ? null : 'healthPlans.error.name',
    days: (whole(draft.days) ?? 0) >= 1 ? null : 'healthPlans.error.days',
    steps: draft.steps.map(stepProblem),
  };
}

export function isDraftValid(draft: PlanDraft): boolean {
  const e = draftErrors(draft);
  return draft.steps.length > 0 && !e.name && !e.days && e.steps.every((s) => s === null);
}

/** Drops null fields: the DTO does not take `null` for these. */
function compact<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null && v !== undefined)) as Partial<T>;
}

function stepBody(step: DraftStep) {
  if (!isMedicineStep(step) && step.original) return compact(step.original);
  const time = readTime(step.time) || undefined;
  // Route, withdrawal days and the like describe the saved medicine: a swapped medicine starts clean.
  const kept = step.original && step.original.medicineId === step.medicineId ? step.original : null;
  return {
    ...(kept ? compact({ ...kept, timeOfDay: null }) : {}),
    dayNumber: whole(step.day) ?? 1,
    title: step.medicineName,
    actionType: 'MEDICINE',
    instruction: step.medicineName,
    medicineId: step.medicineId,
    medicineName: step.medicineName,
    doseAmount: amount(step.dose) ?? 0,
    doseUnitId: step.unitId,
    ...(time ? { timeOfDay: time } : {}),
  };
}

export function planBody(draft: PlanDraft, editing: boolean) {
  // Only treatment plans carry a condition. `null` clears it on update; a create leaves it out.
  const condition = draft.category === 'TREATMENT' ? draft.condition : null;
  const description = draft.description.trim();
  return {
    name: draft.name.trim(),
    category: draft.category,
    planType: PLAN_TYPE[draft.category],
    cycleLengthDays: whole(draft.days) ?? 1,
    ...(editing || description ? { description } : {}),
    ...(editing || condition ? { condition } : {}),
    steps: draft.steps.map(stepBody),
  };
}
