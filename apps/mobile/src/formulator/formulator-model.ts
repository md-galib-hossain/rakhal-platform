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
import { NUTRIENT_KEYS, toFeedRow, type FeedNutrition, type FeedRow } from '../inventory/inventory-model.ts';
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
  /** The line is pinned to this lot of the feed item (set on the web); null = whichever lot is next. */
  feedItemBatchId: string | null;
  feedStockId: string | null;
  /** Nutrition worked back from the server's figures for this line; the edit form's fallback when the item is not readable. */
  nutrition: FeedNutrition | null;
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

/**
 * Percentages worked back from a saved line's kilograms. The server writes 0 for a nutrient nobody measured, so a 0 outside
 * DM, CP and ME reads as "not measured" (null), never as a real zero. Null when the line has no amount or no dry matter.
 */
function nutritionFromLine(l: Record<string, unknown>, amountKg: number): FeedNutrition | null {
  const dm = num(l.dm_kg) ?? 0;
  if (!(amountKg > 0) || !(dm > 0)) return null;
  const cp = num(l.cp_kg) ?? 0;
  const pct = (value: unknown, base: number): number | null => {
    const kg = num(value);
    return kg === null || kg <= 0 || base <= 0 ? null : (kg / base) * 100;
  };
  const out = Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, null])) as FeedNutrition;
  out.dmPct = (dm / amountKg) * 100;
  out.cpPct = (cp / dm) * 100;
  out.meMjPerKgDm = (num(l.me_mj) ?? 0) / dm;
  out.fatPct = pct(l.fat_kg, dm);
  out.ndfPct = pct(l.ndf_kg, dm);
  out.adfPct = pct(l.adf_kg, dm);
  out.tdnPct = pct(l.tdn_kg, dm);
  out.starchPct = pct(l.starch_kg, dm);
  out.calciumPct = pct(l.calcium_kg, dm);
  out.phosphorusPct = pct(l.phosphorus_kg, dm);
  out.rdpPct = pct(l.rdp_kg, cp);
  out.rupPct = pct(l.rup_kg, cp);
  return out;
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
    const amount = num(l.amount_kg);
    if (amount === null) continue;
    // A line whose feed has no name any more still belongs to the recipe: dropping it would delete it on the next edit.
    const name = text(l.name) ?? '\u2026';
    lines.push({
      name,
      amountKg: amount,
      dmKg: num(l.dm_kg) ?? 0,
      cpKg: num(l.cp_kg) ?? 0,
      meMj: num(l.me_mj) ?? 0,
      costTk: num(l.cost_tk) ?? 0,
      feedItemId: text(l.feed_item_id),
      feedItemBatchId: text(l.feed_item_batch_id),
      feedStockId: text(l.feed_stock_id),
      nutrition: nutritionFromLine(l, amount),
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
  /** The feed item: one line per item. On a saved line that is not a plain feed item, `item.id` is only the row's key. */
  item: PickItem;
  /** null = empty field. */
  amountKg: number | null;
  /** What a saved line points at when it is a pinned lot or a prepared batch; absent = the feed item `item.id`. */
  source?: { feedItemId?: string; feedItemBatchId?: string; feedStockId?: string };
  /** The feed was archived: the server refuses a changed ingredient list that still holds it. */
  archived?: boolean;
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

export type DraftError = 'name' | 'noLines' | 'amount' | 'target' | 'archivedFeed';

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

function itemsBody(lines: readonly DraftLine[]): Record<string, unknown>[] {
  return lines.map((l) => ({ ...(l.source ?? { feedItemId: l.item.id }), amountKg: l.amountKg ?? 0 }));
}

function targetBody(draft: Draft): Record<string, unknown> {
  if (draft.kind !== 'FEED_MIXTURE') return {};
  const t = draft.target;
  if (t.mode === 'cow') return { targetType: 'INDIVIDUAL', cattleId: t.cattleId };
  // No cow and no weight: the server scores it against the mean of the group's current members.
  if (t.mode === 'group') return { targetType: 'GROUP', animalGroupId: t.groupId };
  if (t.mode === 'average') return { targetType: 'HERD', targetWeightKg: t.weightKg, targetMilkL: t.milkLitres };
  return {};
}

/** Body of `POST /feed/concentrations`. No farm id: the farm comes from the token. */
export function buildCreateBody(draft: Draft): Record<string, unknown> {
  return { kind: draft.kind, name: draft.name.trim(), items: itemsBody(draft.lines), ...targetBody(draft) };
}

/* ------------------------------------------------------------------ editing a saved recipe */

/** What the edit form looked up about one feed item of the recipe. `item` null = it could not be read (offline, no permission). */
export interface RecipeFeedLookup {
  item: PickItem | null;
  archived: boolean;
}

/** `GET /inventory/feed-items/:id` answers for an archived item too; `deletedAt` tells them apart. */
export function toFeedLookup(raw: unknown): RecipeFeedLookup {
  const r = rec(raw);
  return { item: r ? toPickItem(r) : null, archived: r !== null && text(r.deletedAt) !== null };
}

/** The feed items to look up for the edit form. A pinned lot or a prepared batch has its own nutrition, but its item can still be archived. */
export function feedItemIdsOf(detail: RecipeDetail): string[] {
  return [...new Set(detail.lines.map((l) => l.feedItemId).filter((id): id is string => id !== null))];
}

/** The draft of a saved recipe. Two lines of the same source become one (the form has one row per feed): amounts add up. */
export function draftFromRecipe(detail: RecipeDetail, feeds: ReadonlyMap<string, RecipeFeedLookup>, cowLabel: string): Draft {
  const lines: DraftLine[] = [];
  for (const l of detail.lines) {
    const found = l.feedItemId !== null ? feeds.get(l.feedItemId) : undefined;
    const plain = l.feedItemId !== null && l.feedItemBatchId === null;
    const key = plain ? (l.feedItemId as string) : l.feedItemId !== null ? `${l.feedItemId}#${l.feedItemBatchId}` : `stock:${l.feedStockId}`;
    const same = lines.findIndex((x) => x.item.id === key);
    if (same >= 0) {
      const prev = lines[same]!;
      lines[same] = { ...prev, amountKg: Math.round(((prev.amountKg ?? 0) + l.amountKg) * 100) / 100 };
      continue;
    }
    // A plain line takes the item's own figures (null = not measured); a lot or a batch keeps what the server used for it.
    const item: PickItem =
      plain && found?.item
        ? found.item
        : { id: key, name: l.name, feedClass: found?.item?.feedClass ?? 'OTHER', nutrition: l.nutrition, pricePerKg: l.amountKg > 0 ? l.costTk / l.amountKg : null, stockKg: 0 };
    const line: DraftLine = { item, amountKg: l.amountKg };
    if (!plain) {
      line.source =
        l.feedItemId !== null
          ? { feedItemId: l.feedItemId, feedItemBatchId: l.feedItemBatchId as string }
          : { feedStockId: l.feedStockId ?? '' };
    }
    if (found?.archived) line.archived = true;
    lines.push(line);
  }
  let target: DraftTarget = { mode: 'none' };
  if (detail.kind === 'FEED_MIXTURE') {
    if (detail.targetType === 'INDIVIDUAL') target = { mode: 'cow', cattleId: detail.cattleId ?? '', label: cowLabel };
    else if (detail.targetType === 'GROUP') {
      target = { mode: 'group', groupId: detail.groupRemoved ? '' : (detail.animalGroupId ?? ''), label: detail.groupName ?? '' };
    } else target = { mode: 'average', weightKg: detail.targetWeightKg, milkLitres: detail.targetMilkL };
  }
  return { kind: detail.kind, name: detail.name, lines, target };
}

/**
 * Body of `PATCH /feed/concentrations/:id`: only what changed. Ingredients left alone are not sent, so renaming a recipe
 * never rewrites its amounts and is not refused because one of its feeds was archived since. Empty = nothing changed.
 */
export function buildUpdateBody(original: Draft, draft: Draft): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (draft.name.trim() !== original.name.trim()) body.name = draft.name.trim();
  const items = itemsBody(draft.lines);
  if (JSON.stringify(items) !== JSON.stringify(itemsBody(original.lines))) body.items = items;
  const target = targetBody(draft);
  if (JSON.stringify(target) !== JSON.stringify(targetBody(original))) {
    Object.assign(body, target);
    // The server clears the cow itself only when the recipe moves to a group.
    if (original.target.mode === 'cow' && draft.target.mode === 'average') body.cattleId = null;
  }
  return body;
}

/** `draftError` plus the one rule of an edit: a changed ingredient list cannot keep an archived feed. */
export function editError(original: Draft, draft: Draft): DraftError | null {
  const base = draftError(draft);
  if (base !== null) return base;
  return 'items' in buildUpdateBody(original, draft) && draft.lines.some((l) => l.archived) ? 'archivedFeed' : null;
}

/* ------------------------------------------------------------------ where a recipe is used */

export interface RecipeUsage {
  /** Names of the active plans and live recipes that use it, plans first. */
  names: string[];
  /** At least one of those plans is applied to animals now. */
  applied: boolean;
}

/** `GET /feed/concentrations/:id/usage`; null when the answer cannot be read, which the app says instead of "not used". */
export function parseUsage(data: unknown): RecipeUsage | null {
  const d = rec(data);
  if (!d || !Array.isArray(d.plans) || !Array.isArray(d.recipes)) return null;
  const rows = [...d.plans, ...d.recipes].map(rec);
  return {
    names: rows.map((r) => (r ? text(r.name) : null)).filter((n): n is string => n !== null),
    applied: d.plans.some((p) => rec(p)?.applied === true),
  };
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
