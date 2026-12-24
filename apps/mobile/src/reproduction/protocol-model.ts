/**
 * Breeding protocols (web `features/reproduction/components/protocols`): parsers for `/reproduction/protocols*` and the
 * day-by-day plan, which joins a protocol's steps to the tasks the instance created.
 */
export type InstanceStatus = 'DRAFT' | 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | 'FAILED';
export type Outcome = 'PREGNANT' | 'OPEN' | 'PREGNANCY_LOSS';

export const INSTANCE_TABS = ['active', 'COMPLETED', 'CANCELLED', 'FAILED'] as const;
export type InstanceTab = (typeof INSTANCE_TABS)[number];
export const OUTCOMES: readonly Outcome[] = ['PREGNANT', 'OPEN', 'PREGNANCY_LOSS'];

export interface Protocol {
  id: string;
  name: string;
  description: string | null;
  durationDays: number;
  stepCount: number;
  applied: number;
  running: number;
  conceptionRate: number | null;
  /** The farm's own template. System defaults can be applied but never changed. */
  editable: boolean;
}

export interface ProtocolStep {
  day: number;
  title: string;
  type: string;
  instruction: string | null;
  required: boolean;
}

export interface Instance {
  id: string;
  protocolId: string;
  protocolName: string;
  cattleId: string;
  startDate: string;
  status: InstanceStatus;
  currentDay: number;
  aiDoneAt: string | null;
  outcome: string | null;
  outcomeAt: string | null;
}

export interface InstanceTask {
  id: string;
  title: string;
  status: string;
  overdue: boolean;
  dueAt: string | null;
}

export interface PlanRow {
  step: ProtocolStep;
  /** `YYYY-MM-DD` the step falls on. */
  date: string;
  task: InstanceTask | null;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === 'object' && v !== null ? (v as Obj) : {});
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);

export const isActive = (status: InstanceStatus): boolean => status === 'IN_PROGRESS' || status === 'SCHEDULED' || status === 'DRAFT';

export function parseProtocols(data: unknown): Protocol[] {
  return list(data).map((p) => {
    const m = obj(p.metrics);
    return {
      id: str(p.id),
      name: str(p.name),
      description: strOrNull(p.description),
      durationDays: num(p.duration_days),
      stepCount: num(p.step_count),
      applied: num(m.applied),
      running: num(m.in_progress),
      conceptionRate: typeof m.conception_rate === 'number' ? m.conception_rate : null,
      editable: p.editable === true && p.is_system_default !== true,
    };
  });
}

export function parseSteps(data: unknown): ProtocolStep[] {
  return list(obj(data).steps).map((s) => ({
    day: num(s.day_number),
    title: str(s.title),
    type: str(s.step_type),
    instruction: strOrNull(s.instruction),
    required: s.is_required !== false,
  }));
}

export function parseInstances(data: unknown): Instance[] {
  return list(data).map((i) => ({
    id: str(i.id),
    protocolId: str(i.protocol_id),
    protocolName: str(i.protocol_name),
    cattleId: str(i.cattle_id),
    startDate: str(i.start_date),
    status: str(i.status) as InstanceStatus,
    currentDay: num(i.current_step_day),
    aiDoneAt: strOrNull(i.ai_completed_at),
    outcome: strOrNull(i.pregnancy_outcome),
    outcomeAt: strOrNull(i.outcome_recorded_at),
  }));
}

export function parseInstanceTasks(data: unknown, instanceId: string): InstanceTask[] {
  return list(data)
    .filter((t) => t.sourceEventType === 'REPRO_PROTOCOL_INSTANCE' && t.sourceEventId === instanceId)
    .map((t) => ({
      id: str(t.id),
      title: str(t.title),
      status: str(t.status),
      overdue: t.displayStatus === 'overdue',
      dueAt: strOrNull(t.dueAt),
    }));
}

/** `YYYY-MM-DD` of a moment in local time; '' when it cannot be read. */
function localDay(input: string | null, addDays = 0): string {
  const d = new Date(input ?? '');
  if (Number.isNaN(d.getTime())) return '';
  d.setDate(d.getDate() + addDays);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/**
 * One row per step. As on the web, a step takes a task due on its day (a task can be rescheduled, so order is not
 * enough); two steps on one day prefer the task whose title names the step.
 */
export function buildPlan(steps: ProtocolStep[], tasks: InstanceTask[], startDate: string): PlanRow[] {
  const free = [...tasks];
  return steps.map((step) => {
    const date = localDay(startDate, step.day);
    const sameDay = (t: InstanceTask) => localDay(t.dueAt) === date;
    let at = free.findIndex((t) => sameDay(t) && t.title.includes(step.title));
    if (at < 0) at = free.findIndex(sameDay);
    const task = at >= 0 ? (free.splice(at, 1)[0] ?? null) : null;
    return { step, date, task };
  });
}

export const STATUS_KEY = {
  DRAFT: 'draft',
  SCHEDULED: 'scheduled',
  IN_PROGRESS: 'inProgress',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled',
  FAILED: 'failed',
} as const satisfies Record<InstanceStatus, string>;

export const STEP_TYPES = ['GNRH', 'PGF2ALPHA', 'CIDR_INSERT', 'CIDR_REMOVE', 'AI', 'PREGNANCY_CHECK', 'OTHER'] as const;
export type StepType = (typeof STEP_TYPES)[number];

export interface DraftStep {
  /** Stable list key; not sent. */
  key: number;
  day: number | null;
  title: string;
  type: StepType;
  instruction: string;
  required: boolean;
}

export interface ProtocolDraft {
  name: string;
  description: string;
  steps: DraftStep[];
}

export const newStep = (key: number, day: number, type: StepType): DraftStep => ({ key, day, title: '', type, instruction: '', required: true });

/** The form's starting values from `GET /reproduction/protocols/:id`. */
export function draftFrom(data: unknown): ProtocolDraft {
  const p = obj(data);
  return {
    name: str(p.name),
    description: str(p.description),
    steps: parseSteps(data).map((s, key) => ({
      key,
      day: s.day,
      title: s.title,
      type: (STEP_TYPES as readonly string[]).includes(s.type) ? (s.type as StepType) : 'OTHER',
      instruction: s.instruction ?? '',
      required: s.required,
    })),
  };
}

export const isDraftValid = (d: ProtocolDraft): boolean =>
  d.name.trim() !== '' && d.steps.length > 0 && d.steps.every((s) => s.day !== null && s.title.trim() !== '');

/**
 * `POST` / `PATCH` body. A patch replaces the whole step list, so every step is sent; it also sends an empty
 * description, because leaving the field out would keep the old one.
 */
export function toProtocolBody(d: ProtocolDraft, editing: boolean): Record<string, unknown> {
  const description = d.description.trim();
  return {
    name: d.name.trim(),
    description: editing ? description : description || undefined,
    steps: d.steps.map((s) => ({
      dayNumber: s.day,
      title: s.title.trim(),
      stepType: s.type,
      instruction: s.instruction.trim() || undefined,
      isRequired: s.required,
    })),
  };
}
