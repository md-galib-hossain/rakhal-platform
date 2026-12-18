/**
 * Tasks hub model (WP12, T2). Pure: node --test imports this file (no React Native imports).
 *
 * Mirrors the web Task Hub (`apps/web/features/tasks`) over `GET /tasks`: view tabs (`filter=`), a due-date preset
 * (`dueFrom` inclusive / `dueTo` exclusive, local-day boundaries like the backend `highlights()`), category and
 * priority, server-side search and cursor pagination. Rows are parsed by `parseCowTasks` (the same defensive
 * parser the animal workspace uses), so a task looks identical in both places.
 */
import {
  parseCowTasks,
  type CowTaskCattleRef,
  type CowTaskItem,
  type TaskCategory,
  type TaskPriority,
  type TaskRecurrence,
  taskDueDayDiff,
  todayIso,
} from '../cattle/cattle-detail-model.ts';
import type { MessageKey } from '../i18n/messages.ts';

export const TASK_PAGE_LIMIT = 20;

/** `All` = open work (pending, in progress, blocked); `done` = completed + cancelled, newest first. */
export type TaskTab = 'all' | 'mine' | 'overdue' | 'blocked' | 'done';

export const TASK_TABS: readonly { key: TaskTab; labelKey: MessageKey }[] = [
  { key: 'all', labelKey: 'tasks.tab.all' },
  { key: 'mine', labelKey: 'tasks.tab.mine' },
  { key: 'overdue', labelKey: 'tasks.tab.overdue' },
  { key: 'blocked', labelKey: 'tasks.tab.blocked' },
  { key: 'done', labelKey: 'tasks.tab.done' },
];

/** `custom` = a picked day or range (`TaskFilters.customFrom` / `customTo`, "YYYY-MM-DD"); not in `TASK_DATE_PRESETS`: the sheet has its own chip. */
export type TaskDatePreset = 'all' | 'today' | 'tomorrow' | 'next7' | 'month' | 'custom';

export const TASK_DATE_PRESETS: readonly { key: TaskDatePreset; labelKey: MessageKey }[] = [
  { key: 'all', labelKey: 'tasks.date.all' },
  { key: 'today', labelKey: 'tasks.date.today' },
  { key: 'tomorrow', labelKey: 'tasks.date.tomorrow' },
  { key: 'next7', labelKey: 'tasks.date.next7' },
  { key: 'month', labelKey: 'tasks.date.month' },
];

export const TASK_CATEGORIES: readonly TaskCategory[] = [
  'FEEDING',
  'HEALTHCARE',
  'BREEDING',
  'MAINTENANCE',
  'MILKING',
  'CALF_CARE',
  'GENERAL',
];

export const TASK_PRIORITIES: readonly TaskPriority[] = ['HIGH', 'MEDIUM', 'LOW'];

export interface TaskFilters {
  datePreset: TaskDatePreset;
  /** First day picked with the date picker, used when `datePreset` is `custom`. */
  customFrom: string | null;
  /** Last day (inclusive) of a picked range; null = the single day `customFrom`. */
  customTo: string | null;
  category: TaskCategory | null;
  priority: TaskPriority | null;
}

export const EMPTY_TASK_FILTERS: TaskFilters = { datePreset: 'all', customFrom: null, customTo: null, category: null, priority: null };

export function activeTaskFilterCount(filters: TaskFilters): number {
  return (filters.datePreset !== 'all' ? 1 : 0) + (filters.category ? 1 : 0) + (filters.priority ? 1 : 0);
}

/** "YYYY-MM-DD" to a local-midnight Date, or null when it is not a day. */
export function parseIsoDay(iso: string | null): Date | null {
  const [y, m, d] = (iso ?? '').split('-').map(Number);
  return y && m && d ? new Date(y, m - 1, d) : null;
}

function startOfLocalDay(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function addLocalDays(day: Date, days: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + days);
}

/** `dueAt` range for a preset: inclusive start, exclusive end, local-day boundaries. `all` = no range. */
export function taskDateRange(
  preset: TaskDatePreset,
  now: Date,
  customFrom: string | null = null,
  customTo: string | null = null,
): { dueFrom: string; dueTo: string } | null {
  const today = startOfLocalDay(now);
  switch (preset) {
    case 'all':
      return null;
    case 'today':
      return { dueFrom: today.toISOString(), dueTo: addLocalDays(today, 1).toISOString() };
    case 'tomorrow':
      return { dueFrom: addLocalDays(today, 1).toISOString(), dueTo: addLocalDays(today, 2).toISOString() };
    case 'next7':
      return { dueFrom: today.toISOString(), dueTo: addLocalDays(today, 7).toISOString() };
    case 'custom': {
      const from = parseIsoDay(customFrom);
      if (!from) return null;
      const to = parseIsoDay(customTo) ?? from;
      const [first, last] = to.getTime() < from.getTime() ? [to, from] : [from, to];
      return { dueFrom: first.toISOString(), dueTo: addLocalDays(last, 1).toISOString() };
    }
    case 'month':
      return {
        dueFrom: new Date(now.getFullYear(), now.getMonth(), 1).toISOString(),
        dueTo: new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString(),
      };
  }
}

/** Query params for `GET /tasks`. Empty values are omitted. */
export function buildTaskQuery(
  tab: TaskTab,
  search: string,
  filters: TaskFilters,
  cursor: string | null,
  now: Date,
): Record<string, string> {
  const q: Record<string, string> = { limit: String(TASK_PAGE_LIMIT) };
  if (tab === 'done') {
    q.status = 'COMPLETED,CANCELLED';
    q.sortOrder = 'desc';
  } else {
    q.sortOrder = 'asc';
    if (tab === 'all') q.status = 'PENDING,IN_PROGRESS,BLOCKED';
    else q.filter = tab === 'mine' ? 'my_tasks' : tab;
  }
  const term = search.trim();
  if (term) q.search = term;
  if (filters.category) q.category = filters.category;
  if (filters.priority) q.priority = filters.priority;
  const range = taskDateRange(filters.datePreset, now, filters.customFrom, filters.customTo);
  if (range) {
    q.dueFrom = range.dueFrom;
    q.dueTo = range.dueTo;
  }
  if (cursor) q.cursor = cursor;
  return q;
}

/** `meta.highlights` of the first page (farm-wide counters). */
export interface TaskHighlights {
  dueToday: number;
  overdue: number;
  blocked: number;
  lateCompletionRatePct: number;
}

function rec(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function parseTaskHighlights(meta: unknown): TaskHighlights | null {
  const h = rec(rec(meta)?.highlights);
  if (!h) return null;
  const dueToday = finite(h.dueToday);
  const overdue = finite(h.overdue);
  const blocked = finite(h.blocked);
  if (dueToday === null || overdue === null || blocked === null) return null;
  return { dueToday, overdue, blocked, lateCompletionRatePct: finite(h.lateCompletionRatePct) ?? 0 };
}

export interface TasksPage {
  items: CowTaskItem[];
  nextCursor: string | null;
  hasMore: boolean;
  highlights: TaskHighlights | null;
}

export function parseTasksPage(raw: unknown, metaArg?: unknown): TasksPage {
  const obj = rec(raw);
  const meta = rec(metaArg) ?? rec(obj?.meta) ?? {};
  const nextCursor = typeof meta.endCursor === 'string' && meta.endCursor ? meta.endCursor : null;
  const hasMore = typeof meta.hasNextPage === 'boolean' ? meta.hasNextPage : nextCursor !== null;
  return {
    items: parseCowTasks(raw),
    nextCursor,
    hasMore: hasMore && nextCursor !== null,
    highlights: parseTaskHighlights(meta),
  };
}

/** Cow label, the tag/name convention of the rest of the app. */
export function cowLabel(c: CowTaskCattleRef): string {
  return c.name ? `${c.tagNumber} — ${c.name}` : c.tagNumber;
}

/** "A-101 — Lakshmi", or "A-101 — Lakshmi +2" for several cows; null when the task has no cow. */
export function taskCowSummary(task: Pick<CowTaskItem, 'relatedCattle' | 'cattleTags'>): string | null {
  if (task.relatedCattle) return cowLabel(task.relatedCattle);
  const [first, ...rest] = task.cattleTags;
  if (!first) return null;
  return rest.length > 0 ? `${cowLabel(first)} +${rest.length}` : cowLabel(first);
}

/** Short animal label for a slim row: the name (or the tag when she has none), "+2" for several; null without a cow. */
export function taskCowShort(task: Pick<CowTaskItem, 'relatedCattle' | 'cattleTags'>): string | null {
  const short = (c: CowTaskCattleRef) => c.name || c.tagNumber;
  if (task.relatedCattle) return short(task.relatedCattle);
  const [first, ...rest] = task.cattleTags;
  if (!first) return null;
  return rest.length > 0 ? `${short(first)} +${rest.length}` : short(first);
}

// ---- Create ---------------------------------------------------------------------------------------------------

export type CreateRecurrence = 'NONE' | Exclude<TaskRecurrence, 'EVERY_N_DAYS'>;

export const CREATE_RECURRENCES: readonly CreateRecurrence[] = ['NONE', 'DAILY', 'WEEKLY', 'MONTHLY'];

export interface CreateTaskValues {
  name: string;
  details: string;
  category: TaskCategory;
  priority: TaskPriority;
  /** Local day, `YYYY-MM-DD`; empty until picked. */
  dueDate: string;
  assignedToId: string | null;
  cattleIds: string[];
  recurrence: CreateRecurrence;
}

export function emptyCreateValues(todayIso: string): CreateTaskValues {
  return {
    name: '',
    details: '',
    category: 'GENERAL',
    priority: 'MEDIUM',
    dueDate: todayIso,
    assignedToId: null,
    cattleIds: [],
    recurrence: 'NONE',
  };
}

export interface CreateTaskErrors {
  name?: MessageKey;
  dueDate?: MessageKey;
}

export const TASK_NAME_MAX = 120;

export function validateCreateTask(values: CreateTaskValues): CreateTaskErrors {
  const errors: CreateTaskErrors = {};
  const name = values.name.trim();
  if (!name) errors.name = 'tasks.create.nameRequired';
  else if (name.length > TASK_NAME_MAX) errors.name = 'tasks.create.nameTooLong';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.dueDate)) errors.dueDate = 'tasks.create.dueRequired';
  return errors;
}

/** Same 09:00 local convention as the web create sheet. */
export function dueAtFromDate(dueDate: string): string {
  const [y, m, d] = dueDate.split('-').map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1, 9, 0, 0).toISOString();
}

/** Body for `POST /tasks`. No `farmId` (it comes from the token); one cow = `relatedCattleId`, several = `cattleIds`. */
export function buildCreateTaskPayload(values: CreateTaskValues): Record<string, unknown> {
  const body: Record<string, unknown> = {
    name: values.name.trim(),
    category: values.category,
    priority: values.priority,
    dueAt: dueAtFromDate(values.dueDate),
  };
  const details = values.details.trim();
  if (details) body.details = details;
  if (values.assignedToId) body.assignedToId = values.assignedToId;
  if (values.cattleIds.length === 1) body.relatedCattleId = values.cattleIds[0];
  else if (values.cattleIds.length > 1) body.cattleIds = values.cattleIds;
  if (values.recurrence !== 'NONE') {
    body.recurring = true;
    body.recurrenceType = values.recurrence;
  }
  return body;
}

export interface TeamMemberOption {
  id: string;
  name: string;
}

/** `GET /settings/team` -> active members only (a pending invite has no usable assignee id). */
export function parseTeamMembers(raw: unknown): TeamMemberOption[] {
  const list = rec(raw)?.members;
  if (!Array.isArray(list)) return [];
  const out: TeamMemberOption[] = [];
  for (const entry of list) {
    const m = rec(entry);
    if (!m || typeof m.id !== 'string' || typeof m.name !== 'string' || !m.name.trim()) continue;
    if (typeof m.status === 'string' && m.status !== 'active') continue;
    out.push({ id: m.id, name: m.name.trim() });
  }
  return out;
}

// ---- Grouping (the list is read by time: what is late, what is today, what comes next) ----

export type TaskGroupKind = 'overdue' | 'today' | 'tomorrow' | 'next7' | 'later' | 'yesterday' | 'date';

export interface TaskGroup {
  /** Stable key: the kind, or `date:<iso>` for a Done-tab day. */
  key: string;
  kind: TaskGroupKind;
  /** Local day, only for kind `date`. */
  dateIso?: string;
  items: CowTaskItem[];
}

const OPEN_GROUP_ORDER: readonly TaskGroupKind[] = ['overdue', 'today', 'tomorrow', 'next7', 'later'];

/** `iso` (YYYY-MM-DD) plus `days` calendar days, in local time (month and year rollover included). */
export function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return todayIso(new Date(y!, m! - 1, d! + days));
}

function openGroupKind(task: CowTaskItem, today: string): TaskGroupKind {
  const diff = taskDueDayDiff(task.dueAt, today);
  if (task.displayStatus === 'overdue' || (diff !== null && diff < 0)) return 'overdue';
  if (diff === null) return 'later';
  if (diff === 0) return 'today';
  if (diff === 1) return 'tomorrow';
  if (diff <= 7) return 'next7';
  return 'later';
}

/**
 * Splits the loaded rows into time groups, keeping the server order inside each group. Open tabs: Overdue / Today /
 * Tomorrow / Next 7 days / Later (empty groups are dropped). Done tab: one group per local day of completion (or
 * cancellation, or the due day), newest first, labelled Today / Yesterday / the date.
 */
export function groupTasks(items: readonly CowTaskItem[], tab: TaskTab, today: string = todayIso()): TaskGroup[] {
  if (tab === 'done') {
    const yesterday = addDaysIso(today, -1);
    const groups: TaskGroup[] = [];
    for (const task of items) {
      const stamp = task.completedAt ?? task.cancelledAt ?? task.dueAt;
      const parsed = stamp ? new Date(stamp) : null;
      const day = parsed && !Number.isNaN(parsed.getTime()) ? todayIso(parsed) : (stamp ?? '').slice(0, 10);
      const kind: TaskGroupKind = day === today ? 'today' : day === yesterday ? 'yesterday' : 'date';
      const key = kind === 'date' ? `date:${day}` : kind;
      let group = groups.find((g) => g.key === key);
      if (!group) {
        group = { key, kind, ...(kind === 'date' ? { dateIso: day } : {}), items: [] };
        groups.push(group);
      }
      group.items.push(task);
    }
    return groups;
  }
  const buckets = new Map<TaskGroupKind, CowTaskItem[]>();
  for (const task of items) {
    const kind = openGroupKind(task, today);
    const list = buckets.get(kind);
    if (list) list.push(task);
    else buckets.set(kind, [task]);
  }
  return OPEN_GROUP_ORDER.filter((kind) => buckets.has(kind)).map((kind) => ({ key: kind, kind, items: buckets.get(kind)! }));
}
