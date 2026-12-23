/**
 * Feed Formulator data model (T-20261221-galib-01). Pure TypeScript, no React Native imports, so `node --test` runs it.
 *
 * Parses the real API shapes (read from the running API, 2026-12-21; the OpenAPI has no typed response for the list):
 *  - `GET /feed/concentrations/page` and `GET /feed/concentrations/:id` (snake_case, totals rounded by the server),
 *  - `POST /feed/plans/preview-fit` (`requirement_full`, used as the requirement of a cow or of an average animal),
 *  - `GET /feed/requirement-settings` (`effective.alert*Pct`, the farm's tolerance bands),
 *  - `GET /feed/concentrations/:id/inventory-check`.
 * Every field is checked before use, so one odd row never blanks a list. Server values are never re-derived here except
 * the nutrient totals of a DRAFT, which the user is still editing (see `formula-math.ts`).
 */
import { toFeedRow, type FeedNutrition, type FeedRow } from '../inventory/inventory-model.ts';
import type { FitBands, NeedMap } from './fit.ts';
import { DEFAULT_BANDS } from './fit.ts';
import type { MathLine } from './formula-math.ts';
import type { MessageKey } from '../i18n/messages.ts';

export type RecipeKind = 'CONCENTRATE_TEMPLATE' | 'FEED_MIXTURE';
export const RECIPE_KINDS: readonly RecipeKind[] = ['CONCENTRATE_TEMPLATE', 'FEED_MIXTURE'];

export const RECIPE_KIND_LABEL: Readonly<Record<RecipeKind, MessageKey>> = {
  CONCENTRATE_TEMPLATE: 'formulator.kind.mixer',
  FEED_MIXTURE: 'formulator.kind.tmr',
};

/** The server's limit on a recipe name is none; the list and the sheet title stay readable below this. */
export const RECIPE_NAME_MAX = 80;
/** Largest amount of one ingredient the form accepts (kg, as fed). A typo guard, not a business rule. */
export const MAX_AMOUNT_KG = 100000;

/* ------------------------------------------------------------------ tolerant readers */

function rec(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}
function text(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}
function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/* ------------------------------------------------------------------ recipes */

export interface RecipeTotals {
  dmKg: number;
  cpKg: number;
  meMj: number;
  costTk: number;
}

/** Warning only: the average ration may underfeed the hungriest members of a mixed group. */
export interface MixedGroupWarning {
  nutrient: 'dm' | 'cp' | 'me';
  maxOverMeanPct: number;
  underfedMembers: number;
  memberCount: number;
}

export function parseMixedWarning(raw: unknown): MixedGroupWarning | null {
  const w = rec(raw);
  if (!w) return null;
  const nutrient = w.nutrient === 'dm' || w.nutrient === 'cp' || w.nutrient === 'me' ? w.nutrient : null;
  const pct = num(w.max_over_mean_pct);
  const under = num(w.underfed_members);
  const count = num(w.member_count);
  if (!nutrient || pct === null || under === null || count === null) return null;
  return { nutrient, maxOverMeanPct: pct, underfedMembers: under, memberCount: count };
}

export interface RecipeRow {
  id: string;
  kind: RecipeKind;
  name: string;
  /** 'INDIVIDUAL' (one cow), 'GROUP' (an Animal Group) or 'HERD' (an average animal); null for a Concentrate Mixer. */
  targetType: string | null;
  cattleId: string | null;
  /** W1: set for a GROUP recipe. The requirement is the mean of the group's current members, read live. */
  animalGroupId: string | null;
  groupName: string | null;
  groupMemberCount: number | null;
  /** The group was deleted: the recipe has no requirement until a new group is chosen. */
  groupRemoved: boolean;
  mixedWarning: MixedGroupWarning | null;
  targetWeightKg: number | null;
  targetMilkL: number | null;
  totals: RecipeTotals;
  /** The server's 0-100 score; null for a mixer (no requirement). */
  balanceScore: number | null;
  /** The requirement the server scored it against. */
  requirement: { dmKg: number; cpKg: number; meMj: number } | null;
  finalized: boolean;
  createdAt: string | null;
}

export interface RecipeLineRow {
  name: string;
  amountKg: number;
  dmKg: number;
  cpKg: number;
  meMj: number;
  costTk: number;
  feedItemId: string | null;
  feedStockId: string | null;
}

export interface RecipeDetail extends RecipeRow {
  lines: RecipeLineRow[];
}

export function toRecipeRow(raw: Record<string, unknown>): RecipeRow | null {
  const id = text(raw.id);
  const name = typeof raw.name === 'string' ? raw.name : null;
  const kind = raw.kind === 'CONCENTRATE_TEMPLATE' || raw.kind === 'FEED_MIXTURE' ? raw.kind : null;
  if (!id || name === null || kind === null) return null;
  const totals = rec(raw.totals) ?? {};
  const req = rec(raw.requirements);
  const reqDm = req ? num(req.dm_kg) : null;
  const reqCp = req ? num(req.cp_kg) : null;
  const reqMe = req ? num(req.me_mj) : null;
  return {
    id,
    kind,
    name,
    targetType: text(raw.target_type),
    cattleId: text(raw.cattle_id),
    animalGroupId: text(raw.animal_group_id),
    groupName: text(raw.animal_group_name),
    groupMemberCount: num(raw.group_member_count),
    groupRemoved: raw.group_removed === true,
    mixedWarning: parseMixedWarning(raw.mixed_group_warning),
    targetWeightKg: num(raw.target_weight_kg),
    targetMilkL: num(raw.target_milk_l),
    totals: {
      dmKg: num(totals.dm_kg) ?? 0,
      cpKg: num(totals.cp_kg) ?? 0,
      meMj: num(totals.me_mj) ?? 0,
      costTk: num(totals.total_cost_tk) ?? 0,
    },
    balanceScore: num(raw.balance_score),
    requirement: reqDm !== null && reqCp !== null && reqMe !== null ? { dmKg: reqDm, cpKg: reqCp, meMj: reqMe } : null,
    finalized: raw.is_finalized === true,
    createdAt: text(raw.created_at),
  };
}

export function toRecipeDetail(raw: unknown): RecipeDetail | null {
  const r = rec(raw);
  if (!r) return null;
  const row = toRecipeRow(r);
  if (!row) return null;
  const lines: RecipeLineRow[] = [];
  for (const entry of Array.isArray(r.lines) ? r.lines : []) {
    const l = rec(entry);
    if (!l) continue;
    const name = typeof l.name === 'string' ? l.name : null;
    const amount = num(l.amount_kg);
    if (name === null || amount === null) continue;
    lines.push({
      name,
      amountKg: amount,
      dmKg: num(l.dm_kg) ?? 0,
      cpKg: num(l.cp_kg) ?? 0,
      meMj: num(l.me_mj) ?? 0,
      costTk: num(l.cost_tk) ?? 0,
      feedItemId: text(l.feed_item_id),
      feedStockId: text(l.feed_stock_id),
    });
  }
  return { ...row, lines };
}

/** Query of `GET /feed/concentrations/page`. */
export function buildRecipeQuery(
  kind: RecipeKind | 'ALL',
  search: string,
  cursor: string | null,
  limit = 20,
): Record<string, string | number | boolean> {
  const q: Record<string, string | number | boolean> = { limit };
  if (kind !== 'ALL') q.kind = kind;
  const s = search.trim();
  if (s) q.search = s.slice(0, 80);
  if (cursor) q.cursor = cursor;
  return q;
}

/* ------------------------------------------------------------------ feed items (the picker) */

export interface PickItem {
  id: string;
  name: string;
  feedClass: string;
  nutrition: FeedNutrition | null;
  /** Tk per kg as fed (the item's effective price); null when unknown. */
  pricePerKg: number | null;
  /** Kilograms in stock now (0 when none): informational, stock never gates formulation. */
  stockKg: number;
}

export function toPickItem(raw: Record<string, unknown>): PickItem | null {
  const row: FeedRow | null = toFeedRow(raw);
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    feedClass: row.feedClass,
    nutrition: row.nutrition,
    pricePerKg: row.effectivePricePerKg,
    stockKg: row.kgEquivalent ?? row.currentStock,
  };
}

/** Query of `GET /inventory/feed-items/formulation` (cursor-paged, server-side search). */
export function buildPickerQuery(search: string, feedClass: string, cursor: string | null): Record<string, string | number> {
  const q: Record<string, string | number> = { limit: 30 };
  const s = search.trim();
  if (s) q.search = s.slice(0, 80);
  if (feedClass) q.feedClass = feedClass;
  if (cursor) q.cursor = cursor;
  return q;
}

/* ------------------------------------------------------------------ requirement of an animal */

export interface AnimalInput {
  weightKg: number;
  milkLitres: number;
}

export interface Requirement {
  needs: NeedMap;
  /** The numbers the server computed it from (for the "based on" line). */
  weightKg: number | null;
  milkLitres: number | null;
  /** Server warnings, e.g. "weight estimated". */
  flags: string[];
}

const kgToG = (v: number): number => Math.round(v * 1000 * 10) / 10;

/** `requirement_full` of a preview-fit response as a map of per-nutrient needs (minerals in grams). */
export function parseRequirement(data: unknown): Requirement | null {
  const d = rec(data);
  const full = d ? rec(d.requirement_full) : null;
  if (!d || !full) return null;
  const dm = num(full.dm_kg);
  const cp = num(full.cp_kg);
  const me = num(full.me_mj);
  if (dm === null || cp === null || me === null) return null;
  const needs: NeedMap = {
    dm: { need: dm, max: null },
    cp: { need: cp, max: null },
    me: { need: me, max: null },
  };
  const put = (id: keyof NeedMap, value: number | null, max: number | null = null, scale: (v: number) => number = (v) => v) => {
    if (value !== null && value > 0) needs[id] = { need: scale(value), max: max === null ? null : scale(max) };
  };
  put('ndf', num(full.ndf_kg), num(full.ndf_max_kg));
  put('fat', num(full.fat_kg));
  put('adf', num(full.adf_kg));
  put('tdn', num(full.tdn_kg));
  put('calcium', num(full.calcium_kg), null, kgToG);
  put('phosphorus', num(full.phosphorus_kg), null, kgToG);
  const inputs = rec(d.inputs);
  const flags = Array.isArray(d.flags) ? d.flags.filter((f): f is string => typeof f === 'string') : [];
  return { needs, weightKg: inputs ? num(inputs.weight_kg) : null, milkLitres: inputs ? num(inputs.milk_target_l) : null, flags };
}

/** Body of `POST /feed/plans/preview-fit` for an empty ration: a cow, or an average animal typed by hand. */
/** `GET /feed/requirements?animalGroupId=`: the group's mean requirement plus who is in it. */
export interface GroupRequirement {
  requirement: Requirement | null;
  name: string | null;
  memberCount: number | null;
  removed: boolean;
  warning: MixedGroupWarning | null;
}

export function parseGroupRequirement(data: unknown): GroupRequirement | null {
  const d = rec(data);
  if (!d) return null;
  const removed = d.group_removed === true;
  const requirement = parseRequirement({ requirement_full: d.requirements, inputs: null, flags: [] });
  // A live group must carry a requirement; a removed one legitimately has none.
  if (!removed && !requirement) return null;
  return {
    requirement,
    name: text(d.animal_group_name),
    memberCount: num(d.group_member_count),
    removed,
    warning: parseMixedWarning(d.mixed_group_warning),
  };
}

export function buildRequirementBody(target: { cattleId: string } | { animal: AnimalInput }): Record<string, unknown> {
  if ('cattleId' in target) return { lines: [], cattleId: target.cattleId };
  return { lines: [], manual: { weightKg: target.animal.weightKg, milkTargetL: target.animal.milkLitres } };
}

/** Farm tolerance bands from `GET /feed/requirement-settings`; the server defaults when they cannot be read. */
export function parseBands(data: unknown): FitBands {
  const d = rec(data);
  const eff = d ? rec(d.effective) : null;
  if (!eff) return DEFAULT_BANDS;
  const pick = (key: string, fallback: number): number => {
    const v = num(eff[key]);
    return v !== null && v >= 0 ? v : fallback;
  };
  return {
    dmBelowPct: pick('alertDryMatterBelowPct', DEFAULT_BANDS.dmBelowPct),
    dmAbovePct: pick('alertDryMatterAbovePct', DEFAULT_BANDS.dmAbovePct),
    cpBelowPct: pick('alertProteinBelowPct', DEFAULT_BANDS.cpBelowPct),
    cpAbovePct: pick('alertProteinAbovePct', DEFAULT_BANDS.cpAbovePct),
    meBelowPct: pick('alertEnergyBelowPct', DEFAULT_BANDS.meBelowPct),
    meAbovePct: pick('alertEnergyAbovePct', DEFAULT_BANDS.meAbovePct),
  };
}

/** Limits of the manual animal inputs (the API accepts more; these catch typos). */
export const ANIMAL_LIMITS = { weightKg: { min: 50, max: 1500 }, milkLitres: { min: 0, max: 100 } } as const;

export function validAnimal(weightKg: number | null, milkLitres: number | null): AnimalInput | null {
  if (weightKg === null || milkLitres === null) return null;
  if (weightKg < ANIMAL_LIMITS.weightKg.min || weightKg > ANIMAL_LIMITS.weightKg.max) return null;
  if (milkLitres < ANIMAL_LIMITS.milkLitres.min || milkLitres > ANIMAL_LIMITS.milkLitres.max) return null;
  return { weightKg, milkLitres };
}

/* ------------------------------------------------------------------ the draft being built */

export interface DraftLine {
  /** The feed item: one line per item. */
  item: PickItem;
  /** null = empty field. */
  amountKg: number | null;
}

export type DraftTarget =
  | { mode: 'cow'; cattleId: string; label: string }
  | { mode: 'group'; groupId: string; label: string }
  | { mode: 'average'; weightKg: number | null; milkLitres: number | null }
  | { mode: 'none' };

export interface Draft {
  kind: RecipeKind;
  name: string;
  lines: DraftLine[];
  target: DraftTarget;
}

const DEFAULT_AVERAGE: DraftTarget = { mode: 'average', weightKg: 550, milkLitres: 20 };

export function emptyDraft(kind: RecipeKind = 'CONCENTRATE_TEMPLATE'): Draft {
  return { kind, name: '', lines: [], target: kind === 'FEED_MIXTURE' ? DEFAULT_AVERAGE : { mode: 'none' } };
}

export function withKind(draft: Draft, kind: RecipeKind): Draft {
  if (draft.kind === kind) return draft;
  return { ...draft, kind, target: kind === 'FEED_MIXTURE' ? DEFAULT_AVERAGE : { mode: 'none' } };
}

/** Add an item; one line per item, so adding it again changes nothing. */
export function addItem(lines: readonly DraftLine[], item: PickItem): DraftLine[] {
  return lines.some((l) => l.item.id === item.id) ? [...lines] : [...lines, { item, amountKg: null }];
}

export function removeItem(lines: readonly DraftLine[], itemId: string): DraftLine[] {
  return lines.filter((l) => l.item.id !== itemId);
}

export function setAmount(lines: readonly DraftLine[], itemId: string, amountKg: number | null): DraftLine[] {
  return lines.map((l) => (l.item.id === itemId ? { ...l, amountKg } : l));
}

export function toMathLines(lines: readonly DraftLine[]): MathLine[] {
  return lines.map((l) => ({ amountKg: l.amountKg ?? 0, nutrition: l.item.nutrition, pricePerKg: l.item.pricePerKg }));
}

export type DraftError = 'name' | 'noLines' | 'amount' | 'target';

/** First problem that blocks saving, or null. Order matches the form, top to bottom. */
export function draftError(draft: Draft): DraftError | null {
  if (draft.name.trim() === '') return 'name';
  if (draft.kind === 'FEED_MIXTURE') {
    const t = draft.target;
    if (t.mode === 'cow' && !t.cattleId) return 'target';
    if (t.mode === 'group' && !t.groupId) return 'target';
    if (t.mode === 'average' && validAnimal(t.weightKg, t.milkLitres) === null) return 'target';
    if (t.mode === 'none') return 'target';
  }
  if (draft.lines.length === 0) return 'noLines';
  if (draft.lines.some((l) => l.amountKg === null || !(l.amountKg > 0) || l.amountKg > MAX_AMOUNT_KG)) return 'amount';
  return null;
}

/** Body of `POST /feed/concentrations`. No farm id: the farm comes from the token. */
export function buildCreateBody(draft: Draft): Record<string, unknown> {
  const body: Record<string, unknown> = {
    kind: draft.kind,
    name: draft.name.trim(),
    items: draft.lines.map((l) => ({ feedItemId: l.item.id, amountKg: l.amountKg ?? 0 })),
  };
  if (draft.kind === 'FEED_MIXTURE') {
    const t = draft.target;
    if (t.mode === 'cow') {
      body.targetType = 'INDIVIDUAL';
      body.cattleId = t.cattleId;
    } else if (t.mode === 'group') {
      // No cow and no weight: the server scores it against the mean of the group's current members.
      body.targetType = 'GROUP';
      body.animalGroupId = t.groupId;
    } else if (t.mode === 'average') {
      body.targetType = 'HERD';
      body.targetWeightKg = t.weightKg;
      body.targetMilkL = t.milkLitres;
    }
  }
  return body;
}

/* ------------------------------------------------------------------ finalize */

export interface InventoryShortfall {
  name: string;
  neededKg: number;
  availableKg: number;
}

export interface InventoryCheck {
  canFinalize: boolean;
  shortfalls: InventoryShortfall[];
  /** Lines that are not in inventory at all. */
  missing: string[];
}

export function parseInventoryCheck(data: unknown): InventoryCheck | null {
  const d = rec(data);
  if (!d || typeof d.can_finalize !== 'boolean') return null;
  const shortfalls: InventoryShortfall[] = [];
  for (const entry of Array.isArray(d.shortfalls) ? d.shortfalls : []) {
    const s = rec(entry);
    const name = s && typeof s.name === 'string' ? s.name : null;
    const needed = s ? num(s.needed_kg) : null;
    const available = s ? num(s.available_kg) : null;
    if (name !== null && needed !== null && available !== null) shortfalls.push({ name, neededKg: needed, availableKg: available });
  }
  const missing: string[] = [];
  for (const entry of Array.isArray(d.missing) ? d.missing : []) {
    const m = rec(entry);
    if (m && typeof m.name === 'string') missing.push(m.name);
    else if (typeof entry === 'string') missing.push(entry);
  }
  return { canFinalize: d.can_finalize, shortfalls, missing };
}

/** Kilograms a finalize produces: what the server defaults to (the sum of the lines). */
export function producedKg(detail: RecipeDetail): number {
  return Math.round(detail.lines.reduce((a, l) => a + l.amountKg, 0) * 100) / 100;
}

/** A fresh `Idempotency-Key` for one finalize attempt; a retry of the same attempt reuses it (ADR-006). */
export function newIdempotencyKey(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}
