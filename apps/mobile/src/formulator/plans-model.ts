/**
 * Feed plans data model (T-20261222-galib-10). Pure TypeScript, no React Native imports, so `node --test` runs it.
 *
 * A feed plan is a named daily ration per head (bought feed items and prepared recipes, kg as fed per head per day). It does
 * nothing until it is applied to cows, a group or the whole herd. Parses the real shapes of `GET /feed/plans` (snake_case),
 * `POST /feed/plans/preview-fit` (`nutrients`, `fit`, `supply`) and `POST /feed/plans/:id/apply`. Every field is checked
 * before use, so one odd row never blanks a list. Server values are never re-derived here: the fit of a plan comes from the
 * server's preview (it knows the lots, prices and the farm's tolerance bands).
 */
import type { FitRow, FitState } from './fit.ts';
import { NUTRIENT_ORDER, type NutrientId } from './formula-math.ts';
import { validAnimal } from './formulator-model.ts';

export type PlanKind = 'PLAN' | 'TMR_SHORTCUT' | 'CONCENTRATE_SHORTCUT';
export type PlanLineType = 'FEED_ITEM' | 'PREPARED';

export const PLAN_NAME_MAX = 80;
export const PLAN_NOTES_MAX = 1000;
export const PLAN_MAX_LINES = 30;
/** The server's limit of one line (kg as fed, per head per day). */
export const PLAN_MAX_KG = 500;

function rec(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}
function text(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}
function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/* ------------------------------------------------------------------ plans */

export interface PlanLine {
  id: string;
  lineType: PlanLineType;
  feedItemId: string | null;
  concentrationId: string | null;
  name: string;
  kgPerDay: number;
}

export interface PlanRow {
  id: string;
  name: string;
  kind: PlanKind;
  notes: string | null;
  madeForCattleId: string | null;
  madeForGroupId: string | null;
  /** False = archived. */
  active: boolean;
  appliedCows: number;
  appliedGroups: number;
  appliedHerd: boolean;
  lines: PlanLine[];
  totalKgPerDay: number;
}

const KINDS: readonly PlanKind[] = ['PLAN', 'TMR_SHORTCUT', 'CONCENTRATE_SHORTCUT'];

export function toPlanRow(raw: Record<string, unknown>): PlanRow | null {
  const id = text(raw.id);
  const name = typeof raw.name === 'string' ? raw.name : null;
  if (!id || name === null) return null;
  const kind = KINDS.find((k) => k === raw.kind) ?? 'PLAN';
  const applied = rec(raw.applied_to);
  const lines: PlanLine[] = [];
  for (const entry of Array.isArray(raw.lines) ? raw.lines : []) {
    const l = rec(entry);
    if (!l) continue;
    const lineId = text(l.id);
    const lineType = l.line_type === 'FEED_ITEM' || l.line_type === 'PREPARED' ? l.line_type : null;
    const kg = num(l.kg_per_day) ?? (typeof l.kg_per_day === 'string' ? Number(l.kg_per_day) : null);
    if (!lineId || !lineType || kg === null || !Number.isFinite(kg)) continue;
    lines.push({
      id: lineId,
      lineType,
      feedItemId: text(l.feed_item_id),
      concentrationId: text(l.concentration_id),
      name: text(l.name) ?? '\u2026',
      kgPerDay: kg,
    });
  }
  const total = num(raw.total_kg_per_day) ?? lines.reduce((a, l) => a + l.kgPerDay, 0);
  return {
    id,
    name,
    kind,
    notes: text(raw.notes),
    madeForCattleId: text(raw.made_for_cattle_id),
    madeForGroupId: text(raw.made_for_animal_group_id),
    active: raw.is_active !== false,
    appliedCows: applied && Array.isArray(applied.cattle_ids) ? applied.cattle_ids.length : 0,
    appliedGroups: applied && Array.isArray(applied.group_ids) ? applied.group_ids.length : 0,
    appliedHerd: applied?.herd === true,
    lines,
    totalKgPerDay: Math.round(total * 100) / 100,
  };
}

/** True when the plan is applied to at least one cow, group or the herd. */
export function isApplied(plan: Pick<PlanRow, 'appliedCows' | 'appliedGroups' | 'appliedHerd'>): boolean {
  return plan.appliedCows > 0 || plan.appliedGroups > 0 || plan.appliedHerd;
}

/** Query of `GET /feed/plans`: cursor-paged, name search on the server. */
export function buildPlanQuery(search: string, includeArchived: boolean, cursor: string | null, limit = 20): Record<string, string | number | boolean> {
  const q: Record<string, string | number | boolean> = { limit };
  const s = search.trim();
  if (s) q.search = s.slice(0, PLAN_NAME_MAX);
  if (includeArchived) q.includeArchived = true;
  if (cursor) q.cursor = cursor;
  return q;
}

/* ------------------------------------------------------------------ the draft being edited */

export interface DraftPlanLine {
  /** `FEED_ITEM:<id>` or `PREPARED:<id>`: one line per source. */
  key: string;
  lineType: PlanLineType;
  /** The feed item id, or the recipe (concentration) id. */
  refId: string;
  name: string;
  /** null = empty field. */
  kgPerDay: number | null;
}

/** What the live fit is judged against: an average animal typed by hand, or one saved cow. */
export type PlanReference =
  | { mode: 'average'; weightKg: number | null; milkLitres: number | null }
  | { mode: 'cow'; cattleId: string; label: string };

export interface PlanDraft {
  name: string;
  notes: string;
  lines: DraftPlanLine[];
  reference: PlanReference;
}

export const DEFAULT_REFERENCE: PlanReference = { mode: 'average', weightKg: 550, milkLitres: 20 };

export function emptyPlanDraft(): PlanDraft {
  return { name: '', notes: '', lines: [], reference: DEFAULT_REFERENCE };
}

export const lineKey = (lineType: PlanLineType, refId: string): string => `${lineType}:${refId}`;

/** A saved plan as an editable draft. Lines with no source (a deleted feed item) cannot be edited and are dropped. */
export function draftFromPlan(plan: PlanRow): PlanDraft {
  const lines: DraftPlanLine[] = [];
  for (const l of plan.lines) {
    const refId = l.lineType === 'FEED_ITEM' ? l.feedItemId : l.concentrationId;
    if (!refId) continue;
    lines.push({ key: lineKey(l.lineType, refId), lineType: l.lineType, refId, name: l.name, kgPerDay: l.kgPerDay });
  }
  return { name: plan.name, notes: plan.notes ?? '', lines, reference: DEFAULT_REFERENCE };
}

/** Adds a source; one line per source, so adding it again changes nothing. */
export function addPlanLine(lines: readonly DraftPlanLine[], lineType: PlanLineType, refId: string, name: string): DraftPlanLine[] {
  const key = lineKey(lineType, refId);
  if (lines.some((l) => l.key === key)) return [...lines];
  return [...lines, { key, lineType, refId, name, kgPerDay: null }];
}

export function removePlanLine(lines: readonly DraftPlanLine[], key: string): DraftPlanLine[] {
  return lines.filter((l) => l.key !== key);
}

export function setPlanLineKg(lines: readonly DraftPlanLine[], key: string, kgPerDay: number | null): DraftPlanLine[] {
  return lines.map((l) => (l.key === key ? { ...l, kgPerDay } : l));
}

const validKg = (kg: number | null): kg is number => kg !== null && kg >= 0.01 && kg <= PLAN_MAX_KG;

export type PlanDraftError = 'name' | 'noLines' | 'tooMany' | 'amount';

/** First problem that blocks saving, or null. Order matches the form, top to bottom. */
export function planDraftError(draft: PlanDraft): PlanDraftError | null {
  if (draft.name.trim() === '') return 'name';
  if (draft.lines.length === 0) return 'noLines';
  if (draft.lines.length > PLAN_MAX_LINES) return 'tooMany';
  if (draft.lines.some((l) => !validKg(l.kgPerDay))) return 'amount';
  return null;
}

function lineBody(l: DraftPlanLine): Record<string, unknown> {
  return l.lineType === 'FEED_ITEM'
    ? { lineType: 'FEED_ITEM', feedItemId: l.refId, kgPerDay: l.kgPerDay }
    : { lineType: 'PREPARED', concentrationId: l.refId, kgPerDay: l.kgPerDay };
}

/** Body of `POST /feed/plans`. No farm id: the farm comes from the token. */
export function buildCreatePlanBody(draft: PlanDraft): Record<string, unknown> {
  const body: Record<string, unknown> = { name: draft.name.trim(), lines: draft.lines.map(lineBody) };
  const notes = draft.notes.trim();
  if (notes) body.notes = notes;
  return body;
}

/** Body of `PATCH /feed/plans/:id`: the full line list replaces the old one; empty notes clear them. */
export function buildUpdatePlanBody(draft: PlanDraft): Record<string, unknown> {
  return { name: draft.name.trim(), notes: draft.notes.trim(), lines: draft.lines.map(lineBody) };
}

/* ------------------------------------------------------------------ fit (server preview) */

/**
 * Body of `POST /feed/plans/preview-fit`: the lines with an amount, against one cow or an average animal. Null while there
 * is nothing to ask (no valid line, or the animal figures are out of range). Read-only on the server.
 */
export function buildPreviewBody(lines: readonly DraftPlanLine[], reference: PlanReference): Record<string, unknown> | null {
  const usable = lines.filter((l) => validKg(l.kgPerDay)).map(lineBody);
  if (usable.length === 0) return null;
  if (reference.mode === 'cow') return reference.cattleId ? { lines: usable, cattleId: reference.cattleId } : null;
  const animal = validAnimal(reference.weightKg, reference.milkLitres);
  return animal ? { lines: usable, manual: { weightKg: animal.weightKg, milkTargetL: animal.milkLitres } } : null;
}

export interface PlanFit {
  rows: FitRow[];
  asFedKg: number;
  /** False when a line has no resolvable lot: the totals are then a floor. */
  complete: boolean;
  /** The server's one-word verdict of the three core nutrients. */
  severity: 'ok' | 'warn' | 'bad' | null;
  /** The server's data-quality notes (assumed weight, missing milk record...). */
  flags: string[];
}

const ROW_ID: Readonly<Record<string, NutrientId>> = {
  dm: 'dm',
  cp: 'cp',
  me: 'me',
  fat: 'fat',
  ndf: 'ndf',
  adf: 'adf',
  tdn: 'tdn',
  starch: 'starch',
  calcium: 'calcium',
  phosphorus: 'phosphorus',
};
const KG_TO_G = (v: number): number => Math.round(v * 1000 * 10) / 10;

/** `nutrients` and `fit` of a preview-fit response as grid rows (minerals in grams). Ratios and % of CP are not shown. */
export function parsePlanFit(data: unknown): PlanFit | null {
  const d = rec(data);
  if (!d || !Array.isArray(d.nutrients)) return null;
  const byId = new Map<NutrientId, FitRow>();
  for (const entry of d.nutrients) {
    const n = rec(entry);
    const id = n && typeof n.key === 'string' ? ROW_ID[n.key] : undefined;
    if (!n || !id) continue;
    const scale = id === 'calcium' || id === 'phosphorus' ? KG_TO_G : (v: number) => v;
    const supply = num(n.supply);
    const need = num(n.requirement);
    const max = num(n.max);
    const delta = num(n.delta_pct);
    let state: FitState;
    if (need === null || !(need > 0)) state = 'none';
    else if (n.measured === false || n.severity === 'unknown' || supply === null) state = 'unknown';
    else state = n.severity === 'warn' || n.severity === 'bad' ? n.severity : 'ok';
    byId.set(id, {
      id,
      supply: supply === null ? 0 : scale(supply),
      need: need !== null && need > 0 ? scale(need) : null,
      max: max === null ? null : scale(max),
      deltaPct: state === 'unknown' ? null : delta,
      state,
    });
  }
  const rows = NUTRIENT_ORDER.flatMap((id) => {
    const r = byId.get(id);
    return r ? [r] : [];
  });
  const supply = rec(d.supply);
  const fit = rec(d.fit);
  const sev = fit && (fit.severity === 'ok' || fit.severity === 'warn' || fit.severity === 'bad') ? fit.severity : null;
  return {
    rows,
    asFedKg: supply ? (num(supply.as_fed_kg) ?? 0) : 0,
    complete: d.supply_complete !== false,
    severity: sev,
    flags: Array.isArray(d.flags) ? d.flags.filter((f): f is string => typeof f === 'string') : [],
  };
}

/* ------------------------------------------------------------------ apply */

export type ApplyTarget =
  | { mode: 'cows'; cattleIds: string[] }
  | { mode: 'group'; groupId: string }
  | { mode: 'herd' };

/** Why an apply cannot be sent yet, or null. */
export function applyError(target: ApplyTarget): 'cows' | 'group' | null {
  if (target.mode === 'cows' && target.cattleIds.length === 0) return 'cows';
  if (target.mode === 'group' && !target.groupId) return 'group';
  return null;
}

/** Body of `POST /feed/plans/:id/apply`. Applying replaces the target's active program in one transaction. */
export function buildApplyBody(target: ApplyTarget): Record<string, unknown> {
  if (target.mode === 'cows') return { targetType: 'INDIVIDUAL', cattleIds: target.cattleIds };
  if (target.mode === 'group') return { targetType: 'GROUP', animalGroupId: target.groupId };
  return { targetType: 'HERD' };
}

export interface ApplyResult {
  assigned: number;
  /** Names of the programs this apply ended on the same targets. */
  replaced: string[];
  /** Cows that were on a group program and now sit on their own individual one. */
  leftGroup: number;
}

export function parseApplyResult(data: unknown): ApplyResult | null {
  const d = rec(data);
  if (!d || !Array.isArray(d.assignments)) return null;
  const replaced: string[] = [];
  for (const entry of Array.isArray(d.replaced) ? d.replaced : []) {
    const r = rec(entry);
    const name = r ? text(r.plan_name) : null;
    if (name && !replaced.includes(name)) replaced.push(name);
  }
  return { assigned: d.assignments.length, replaced, leftGroup: Array.isArray(d.leaves_group_program) ? d.leaves_group_program.length : 0 };
}
