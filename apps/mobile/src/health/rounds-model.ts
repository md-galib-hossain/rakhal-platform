/**
 * Protocol rounds (T4-S3): `GET /health/rounds`, `/rounds/:key/grid`, `/tasks`. A round is one application of a
 * protocol on one farm day; its grid is animal x step and the server decides each cell's state. Plain TypeScript.
 */
type Raw = Record<string, unknown>;

const obj = (v: unknown): Raw => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
/** Prisma Decimals arrive as strings. */
const num = (v: unknown): number => {
  const n = typeof v === 'string' && v !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : 0;
};

export interface Round {
  key: string;
  planId: string;
  planName: string;
  startDate: string;
  animals: number;
  total: number;
  done: number;
  overdue: number;
  dueToday: number;
  nextDue: string | null;
  finished: boolean;
}

export function parseRound(v: unknown): Round {
  const r = obj(v);
  const plan = obj(r.healthPlan);
  return {
    key: str(r.roundKey),
    planId: str(plan.id),
    planName: str(plan.name),
    startDate: str(r.startDate),
    animals: num(r.animalCount),
    total: num(r.stepsTotal),
    done: num(r.stepsDone),
    overdue: num(r.stepsOverdue),
    dueToday: num(r.stepsDueToday),
    nextDue: str(r.nextDueDate) || null,
    finished: r.status === 'FINISHED',
  };
}

export const parseRounds = (data: unknown): Round[] => arr(data).map(parseRound).filter((r) => r.key !== '');

export const ROUND_FILTERS = ['needs', 'upcoming', 'finished'] as const;
export type RoundFilter = (typeof ROUND_FILTERS)[number];

export const needsAttention = (r: Round): boolean => r.overdue > 0 || r.dueToday > 0;

/** What to do first: most late steps, then most due today, then the soonest next step (none last). */
export function byUrgency(a: Round, b: Round): number {
  if (a.overdue !== b.overdue) return b.overdue - a.overdue;
  if (a.dueToday !== b.dueToday) return b.dueToday - a.dueToday;
  return (a.nextDue ?? '9999').localeCompare(b.nextDue ?? '9999');
}

export const CELL_STATES = ['done', 'skipped', 'inactive', 'overdue', 'today', 'upcoming'] as const;
export type CellState = (typeof CELL_STATES)[number];

export interface Cell {
  taskId: string;
  state: CellState;
  title: string;
  dueDate: string;
}

export interface Column {
  key: string;
  day: number | null;
  title: string;
}

export interface Row {
  key: string;
  caseId: string | null;
  cattle: { id: string; name: string; tag: string };
  overdue: number;
  cells: Record<string, Cell>;
}

export interface Grid {
  round: Round;
  columns: Column[];
  rows: Row[];
  nextCursor: string | null;
}

export function parseGrid(data: unknown, meta: unknown): Grid {
  const d = obj(data);
  const m = obj(meta);
  return {
    round: parseRound(d.round),
    columns: arr(d.columns).map((v) => {
      const c = obj(v);
      return { key: str(c.key), day: c.dayNumber == null ? null : num(c.dayNumber), title: str(c.title) };
    }),
    rows: arr(d.rows).map((v) => {
      const r = obj(v);
      const cattle = obj(r.cattle);
      const cells: Record<string, Cell> = {};
      for (const [key, raw] of Object.entries(obj(r.cells))) {
        const c = obj(raw);
        const state = CELL_STATES.includes(c.state as CellState) ? (c.state as CellState) : 'inactive';
        cells[key] = { taskId: str(c.taskId), state, title: str(c.title), dueDate: str(c.dueDate) };
      }
      return {
        key: str(r.runKey),
        caseId: str(r.healthCaseId) || null,
        cattle: { id: str(cattle.id), name: str(cattle.name), tag: str(cattle.tagNumber) },
        overdue: num(r.overdueCount),
        cells,
      };
    }),
    nextCursor: m.hasNextPage === true ? str(m.endCursor) || null : null,
  };
}

/** Open = can still be moved or skipped. */
export const isOpen = (s: CellState): boolean => s === 'overdue' || s === 'today' || s === 'upcoming';
/** Due = can be recorded; a future step is moved, not recorded early. */
export const isDue = (s: CellState): boolean => s === 'overdue' || s === 'today';

export const OPEN_STATUSES = 'PENDING,RESCHEDULED,OVERDUE';

export interface StepTask {
  id: string;
  caseId: string | null;
  medicine: string | null;
  dose: string | null;
}

export function parseTask(v: unknown): StepTask {
  const t = obj(v);
  const dose = num(t.doseAmount);
  return {
    id: str(t.id),
    caseId: str(t.healthCaseId) || null,
    medicine: str(t.medicineName) || (str(t.medicineId) ? str(obj(t.medicine).name) || '' : null),
    dose: dose > 0 ? `${dose} ${str(t.doseUnit)}`.trim() : null,
  };
}

/**
 * The write that records one step. The server takes medicine, dose, unit and route from the step itself (and draws the
 * stock in the step's unit), so none of them is sent. A step with no medicine is only marked complete.
 */
export function recordRequest(task: StepTask, now: number): { path: string; body: Raw } {
  const id = encodeURIComponent(task.id);
  if (task.medicine === null) return { path: `/health/tasks/${id}/complete`, body: {} };
  const administeredAt = new Date(now).toISOString();
  return task.caseId
    ? { path: `/health/cases/${encodeURIComponent(task.caseId)}/log-treatment`, body: { healthTaskId: task.id, administeredAt } }
    : { path: `/health/tasks/${id}/log-treatment`, body: { administeredAt } };
}

/** A picked `YYYY-MM-DD` as noon local time, so the farm day does not slip across time zones. */
export function dayToIso(ymd: string): string {
  const [y = 0, m = 1, d = 1] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d, 12).toISOString();
}
