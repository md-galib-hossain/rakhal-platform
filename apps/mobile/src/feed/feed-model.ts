/**
 * Feed grid model (WP11 / T3). Pure: no React or React Native imports (runs under `node --test`).
 *
 * Shapes below mirror `FeedGridResponseDto` (apps/api/openapi/customer-api.json) and were checked against the real
 * `GET /api/v1/feed/grid?date=` payload on the local API (2026-12-16): `{ date, sections[], cows[] }`, where a section
 * is a feeding program (plan) with its `lines` and the `cattle_ids` it covers, and a cow carries `planned_kg_by_line`
 * keyed by the section line id. The server owns every nutrient, cost and stock figure: this file never computes one.
 * It only builds the `entries` for `POST /feed/grid/confirm` from what the server planned.
 */

export type FeedSourceType = 'FEED_ITEM' | 'FEED_STOCK' | (string & {});

export interface FeedSourceRef {
  source_type: FeedSourceType;
  feed_item_id: string | null;
  feed_stock_id: string | null;
}

export interface FeedSectionLine {
  line_id: string;
  name: string;
  kg_per_day: number;
  prefill_kg: number;
  source: FeedSourceRef | null;
  stock_ok: boolean;
}

export interface FeedSection {
  id: string;
  plan_id: string;
  plan_name: string;
  conflict: boolean;
  cattle_ids: string[];
  lines: FeedSectionLine[];
}

export type FitSeverity = 'ok' | 'warn' | 'bad';

export interface FeedCow {
  cattle_id: string;
  name: string | null;
  tag_number: string;
  /** Total kg already confirmed today (null = nothing confirmed yet). */
  confirmed_offered_kg: number | null;
  fit: { severity: FitSeverity; estimated: boolean } | null;
  program_conflict: boolean;
  planned_kg_by_line: Record<string, number>;
  /** What she needs today (server figures, kg DM / kg CP / MJ ME). Absent or null when the server cannot say. */
  requirement?: (NutrientTriple & NutrientExtras) | null;
  /** Her need minus what was confirmed today, never below 0. Null until she has been fed once. */
  remaining_requirement?: (NutrientTriple & NutrientExtras) | null;
  /**
   * What today's confirmed feedings supplied; `complete` is false when a feed had no nutrient data. `fat_measured` /
   * `ndf_measured` false = no fed feed carried that figure (unknown, not 0 kg).
   */
  confirmed_supply?: (NutrientTriple & NutrientExtras & { complete: boolean; fat_measured?: boolean; ndf_measured?: boolean }) | null;
}

export interface NutrientTriple {
  dm_kg: number;
  cp_kg: number;
  me_mj: number;
}

/** Fat and fibre (NDF), kg. Absent from an older server: the card then simply shows the three it knows. */
export interface NutrientExtras {
  fat_kg?: number;
  ndf_kg?: number;
}

export interface FeedGrid {
  date: string;
  sections: FeedSection[];
  cows: FeedCow[];
}

/** One line of a confirm entry (`FeedEntryLineDto`). */
export interface ConfirmLine {
  /** Set for a line that came from a plan; absent for anything added by hand (an "extra"). */
  planLineId?: string;
  sourceType: string;
  feedItemId?: string;
  feedStockId?: string;
  offeredKg: number;
}

/** One cow of a confirm call (`FeedDraftEntryDto` with `lines`). `refusalKg` is a cow total the server splits. */
export interface ConfirmEntry {
  cattleId: string;
  lines: ConfirmLine[];
  refusalKg?: number;
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Lines that can actually be fed: a resolvable source and a kg for this cow. */
export function feedableLines(section: FeedSection, cow: FeedCow): ConfirmLine[] {
  const lines: ConfirmLine[] = [];
  for (const line of section.lines) {
    const kg = round2(cow.planned_kg_by_line[line.line_id] ?? 0);
    const src = line.source;
    if (kg <= 0 || !src) continue;
    const entry: ConfirmLine = { planLineId: line.line_id, sourceType: src.source_type, offeredKg: kg };
    if (src.source_type === 'FEED_ITEM' && src.feed_item_id) entry.feedItemId = src.feed_item_id;
    else if (src.source_type === 'FEED_STOCK' && src.feed_stock_id) entry.feedStockId = src.feed_stock_id;
    else continue; // a source without its id cannot be sent
    lines.push(entry);
  }
  return lines;
}

export function plannedKg(section: FeedSection, cow: FeedCow): number {
  return round2(feedableLines(section, cow).reduce((sum, l) => sum + l.offeredKg, 0));
}

/** Already fed today: skipped by "as planned" so a second tap or a second phone cannot double-feed (ADR-006 proposal). */
export function isConfirmedToday(cow: FeedCow): boolean {
  return cow.confirmed_offered_kg !== null && cow.confirmed_offered_kg > 0;
}

export type FeedStatus = 'unfed' | 'partial' | 'met';
export type ShortNutrient = 'cp' | 'dm' | 'me';

export interface Shortfall {
  nutrient: ShortNutrient;
  /** kg for `cp` / `dm`, MJ for `me`. */
  amount: number;
  /** Share of her daily need still missing, 0..1. */
  share: number;
}

/** Up to this share of her daily need may be missing and she still counts as complete (rounding, measurement noise). */
export const NEED_TOLERANCE = 0.05;

/** How far past her need she was fed (same unit), or 0 when it is within the met tolerance. Drives "+0.4 kg over". */
export function surplusOf(fed: number, need: number | null): number {
  if (need === null || !(need > 0)) return 0;
  const over = fed - need;
  return over > need * NEED_TOLERANCE ? round2(over) : 0;
}

/**
 * Where an animal stands today. Counting "fed once" is wrong for a cow fed twice or fed too little: what matters is
 * whether her nutrient need is met. `unfed` = nothing confirmed; `partial` = fed, but the server says she still needs
 * more than the tolerance of DM, CP or ME (the biggest gap is returned); `met` = fed and nothing material is missing.
 * Without requirement figures (no profile, old data) a fed animal counts as `met`: we never claim a gap we cannot see.
 * The figures are the server's (`remaining_requirement`); this only compares them.
 */
export function feedStatus(cow: FeedCow): { status: FeedStatus; shortfall: Shortfall | null } {
  if (!isConfirmedToday(cow)) return { status: 'unfed', shortfall: null };
  const need = cow.requirement;
  const left = cow.remaining_requirement;
  if (!need || !left) return { status: 'met', shortfall: null };
  const pairs: Array<[ShortNutrient, number, number]> = [
    ['cp', need.cp_kg, left.cp_kg],
    ['dm', need.dm_kg, left.dm_kg],
    ['me', need.me_mj, left.me_mj],
  ];
  let worst: Shortfall | null = null;
  for (const [nutrient, required, remaining] of pairs) {
    if (!(required > 0) || !(remaining > 0)) continue;
    const share = remaining / required;
    if (share > NEED_TOLERANCE && (worst === null || share > worst.share)) {
      worst = { nutrient, amount: round2(remaining), share };
    }
  }
  return worst ? { status: 'partial', shortfall: worst } : { status: 'met', shortfall: null };
}

export type VitalNutrient = ShortNutrient | 'fat' | 'ndf';
/** The five vital nutrients on every card, in this order: dry matter, protein, energy, fat, fibre (NDF). */
export const VITAL_NUTRIENTS: readonly VitalNutrient[] = ['dm', 'cp', 'me', 'fat', 'ndf'];

/**
 * `none` = nothing of it supplied yet; `short` = some, but more than the tolerance still missing; `met` = covered;
 * `nodata` = fed, but no fed feed carries this figure (unknown: never shown as "0 kg").
 */
export type NutrientState = 'none' | 'short' | 'met' | 'nodata';

export interface NutrientProgress {
  nutrient: VitalNutrient;
  /** `kg` for everything but energy, `MJ` for energy. */
  unit: 'kg' | 'MJ';
  need: number;
  fed: number;
  left: number;
  /** Share of the day's need that is covered, 0..1 (what the meter fills to). */
  covered: number;
  state: NutrientState;
}

type Amounts = NutrientTriple & NutrientExtras;

function read(a: Amounts, nutrient: VitalNutrient): number | null {
  switch (nutrient) {
    case 'dm':
      return a.dm_kg;
    case 'cp':
      return a.cp_kg;
    case 'me':
      return a.me_mj;
    case 'fat':
      return typeof a.fat_kg === 'number' ? a.fat_kg : null;
    case 'ndf':
      return typeof a.ndf_kg === 'number' ? a.ndf_kg : null;
  }
}

/**
 * Per vital nutrient: need, supplied so far and still missing today, for the card meters. Null when the server gave no
 * requirement, or she is fed but it gave no remaining figure (we never invent a gap). A nutrient the server did not send
 * (fat / fibre from an older server) is left out. Server figures only; this compares and rounds them, with the same
 * tolerance as `feedStatus`.
 */
export function nutrientProgress(cow: FeedCow): NutrientProgress[] | null {
  const need = cow.requirement;
  if (!need) return null;
  const fedToday = isConfirmedToday(cow);
  const left = cow.remaining_requirement ?? null;
  if (fedToday && !left) return null;
  const out: NutrientProgress[] = [];
  for (const nutrient of VITAL_NUTRIENTS) {
    const required = read(need, nutrient);
    if (required === null) continue;
    const leftRaw = left ? read(left, nutrient) : required;
    if (leftRaw === null) continue;
    const remaining = Math.min(leftRaw, required);
    const suppliedRaw = cow.confirmed_supply ? read(cow.confirmed_supply, nutrient) : null;
    const supplied = suppliedRaw ?? Math.max(0, required - remaining);
    const measured =
      nutrient === 'fat' ? cow.confirmed_supply?.fat_measured : nutrient === 'ndf' ? cow.confirmed_supply?.ndf_measured : true;
    const covered = required > 0 ? Math.min(1, Math.max(0, supplied / required)) : 1;
    const share = required > 0 ? remaining / required : 0;
    const state: NutrientState =
      fedToday && measured === false && share > NEED_TOLERANCE ? 'nodata' : share <= NEED_TOLERANCE ? 'met' : supplied > 0 ? 'short' : 'none';
    out.push({
      nutrient,
      unit: nutrient === 'me' ? 'MJ' : 'kg',
      need: round2(required),
      fed: round2(supplied),
      left: round2(remaining),
      covered,
      state,
    });
  }
  return out;
}

// ---- the full picture for the nutrition sheet (GET /feed/grid/cattle/:id/history) -------------------------------------

export type DetailKey = 'dm' | 'cp' | 'rdp' | 'rup' | 'me' | 'fat' | 'starch' | 'tdn' | 'ndf' | 'adf' | 'calcium' | 'phosphorus';
export type DetailGroupKey = 'dm' | 'protein' | 'energy' | 'fibers' | 'minerals';

export interface DetailRow {
  key: DetailKey;
  unit: 'kg' | 'MJ';
  /** Her daily target; null when the server has none for this nutrient (starch). */
  need: number | null;
  fed: number;
  /** need − fed, never below 0; null when there is no target. */
  left: number | null;
  covered: number | null;
  /** False: no fed feed carried this figure, so `fed` is unknown rather than 0. */
  measured: boolean;
  state: NutrientState;
}

export interface DetailGroup {
  key: DetailGroupKey;
  rows: DetailRow[];
}

/** Rows of the sheet, grouped as on the web profile table (dry matter, protein, energy, fibres, minerals). */
const DETAIL_LAYOUT: ReadonlyArray<readonly [DetailGroupKey, readonly DetailKey[]]> = [
  ['dm', ['dm']],
  ['protein', ['cp', 'rdp', 'rup']],
  ['energy', ['me', 'fat', 'starch', 'tdn']],
  ['fibers', ['ndf', 'adf']],
  ['minerals', ['calcium', 'phosphorus']],
];

function num(o: Record<string, unknown> | null, key: string): number | null {
  const v = o?.[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/**
 * Builds the sheet's groups from the `history` payload (`requirement`, `totals`, `measured`). RDP / RUP targets arrive as a
 * share of crude protein, so their kg target is CP kg × share. Null when the payload has no totals at all.
 */
export function detailGroups(history: unknown): DetailGroup[] | null {
  const root = rec(history);
  const totals = rec(root?.totals);
  if (!totals) return null;
  const req = rec(root?.requirement);
  const measuredMap = rec(root?.measured);
  const cpNeed = num(req, 'cp_kg');
  const needOf = (key: DetailKey): number | null => {
    switch (key) {
      case 'dm':
        return num(req, 'dm_kg');
      case 'cp':
        return cpNeed;
      case 'rdp': {
        const pct = num(req, 'rdp_pct');
        return cpNeed !== null && pct !== null ? round2((cpNeed * pct) / 100) : null;
      }
      case 'rup': {
        const pct = num(req, 'rup_pct');
        return cpNeed !== null && pct !== null ? round2((cpNeed * pct) / 100) : null;
      }
      case 'me':
        return num(req, 'me_mj');
      case 'fat':
        return num(req, 'fat_kg');
      case 'starch':
        return null; // the engine sets no daily starch target
      case 'tdn':
        return num(req, 'tdn_kg');
      case 'ndf':
        return num(req, 'ndf_kg');
      case 'adf':
        return num(req, 'adf_kg');
      case 'calcium':
        return num(req, 'calcium_kg');
      case 'phosphorus':
        return num(req, 'phosphorus_kg');
    }
  };
  const totalKey = (key: DetailKey): string => (key === 'me' ? 'me_mj' : `${key}_kg`);
  const groups: DetailGroup[] = [];
  for (const [groupKey, keys] of DETAIL_LAYOUT) {
    const rows: DetailRow[] = [];
    for (const key of keys) {
      const fed = num(totals, totalKey(key)) ?? 0;
      const measured = measuredMap?.[totalKey(key)] !== false;
      const need = needOf(key);
      const left = need === null ? null : round2(Math.max(0, need - fed));
      const covered = need === null ? null : need > 0 ? Math.min(1, Math.max(0, fed / need)) : 1;
      const share = need !== null && need > 0 ? Math.max(0, need - fed) / need : 0;
      const state: NutrientState =
        need === null ? (fed > 0 ? 'short' : 'none') : !measured && share > NEED_TOLERANCE ? 'nodata' : share <= NEED_TOLERANCE ? 'met' : fed > 0 ? 'short' : 'none';
      rows.push({ key, unit: key === 'me' ? 'MJ' : 'kg', need: need === null ? null : round2(need), fed: round2(fed), left, covered, measured, state });
    }
    groups.push({ key: groupKey, rows });
  }
  return groups;
}

/** Animals whose need is not met yet: not fed at all, or fed too little. */
export function needsFeed(cow: FeedCow): boolean {
  return feedStatus(cow).status !== 'met';
}

export function cowsOfSection(grid: FeedGrid, sectionId: string): FeedCow[] {
  const section = grid.sections.find((s) => s.id === sectionId);
  if (!section) return [];
  const wanted = new Set(section.cattle_ids);
  return grid.cows.filter((c) => wanted.has(c.cattle_id));
}

/** Cows the confirm button would feed: not fed today and with at least one feedable line. */
export function pendingCows(section: FeedSection, cows: readonly FeedCow[]): FeedCow[] {
  return cows.filter((c) => !isConfirmedToday(c) && feedableLines(section, c).length > 0);
}

/** Section lines whose stock the server flags as insufficient (`stock_ok: false`): shown as a warning, never blocking. */
export function lowStockLines(section: FeedSection): FeedSectionLine[] {
  return section.lines.filter((l) => !l.stock_ok);
}

/** Parse a kg the user typed; null when empty or not a non-negative number. */
export function parseKg(text: string): number | null {
  const cleaned = text.trim().replace(',', '.');
  if (cleaned === '') return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? round2(n) : null;
}

/**
 * Entries for `POST /feed/grid/confirm`: every pending cow of the section, planned kg per line, plus the refusal the
 * user weighed back for that cow (clamped to what was offered; 0 or empty = none). Never a `cost_tk`: cost is the server's.
 */
export function buildConfirmEntries(
  section: FeedSection,
  cows: readonly FeedCow[],
  refusals: Readonly<Record<string, number | null>>,
): ConfirmEntry[] {
  const entries: ConfirmEntry[] = [];
  for (const cow of pendingCows(section, cows)) {
    const lines = feedableLines(section, cow);
    const offered = round2(lines.reduce((sum, l) => sum + l.offeredKg, 0));
    const entry: ConfirmEntry = { cattleId: cow.cattle_id, lines };
    const refusal = refusals[cow.cattle_id];
    if (refusal !== null && refusal !== undefined && refusal > 0) entry.refusalKg = Math.min(round2(refusal), offered);
    entries.push(entry);
  }
  return entries;
}

export function fitTone(severity: FitSeverity): 'success' | 'warning' | 'destructive' {
  if (severity === 'ok') return 'success';
  return severity === 'warn' ? 'warning' : 'destructive';
}

/** Local search over tag and name (case-insensitive). */
export function filterCows(cows: readonly FeedCow[], query: string): FeedCow[] {
  const q = query.trim().toLowerCase();
  if (q === '') return [...cows];
  return cows.filter((c) => c.tag_number.toLowerCase().includes(q) || (c.name ?? '').toLowerCase().includes(q));
}

/** `YYYY-MM-DD` shifted by whole days (UTC arithmetic on the date key: no timezone drift). */
export function shiftDay(day: string, deltaDays: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return date.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------------------------------------------
// Per-animal feed lines (T-20261216-galib-04). A feed plan is only a TEMPLATE: it pre-fills an animal's lines, which the
// user may change, remove, or add to. An animal with no plan is fed from whatever is added. Same rule as the web grid.
// ---------------------------------------------------------------------------------------------------------------

export const MAX_LINE_KG = 300;

export interface LineSource {
  sourceType: 'FEED_ITEM' | 'FEED_STOCK';
  itemId: string;
}

/** One feed line of one animal. `planLineId` set = from her plan ("Plan"); unset = added by hand ("Extra"). */
export interface FeedLine {
  key: string;
  planLineId?: string;
  name: string;
  /** null = a plan line whose recipe has no batch yet: shown, cannot be fed. */
  source: LineSource | null;
  kg: number;
}

/** An animal's plan section, if any. */
export function sectionOfCow(grid: FeedGrid, cattleId: string): FeedSection | null {
  return grid.sections.find((s) => s.cattle_ids.includes(cattleId)) ?? null;
}

function toLineSource(src: FeedSourceRef | null): LineSource | null {
  if (!src) return null;
  if (src.source_type === 'FEED_ITEM' && src.feed_item_id) return { sourceType: 'FEED_ITEM', itemId: src.feed_item_id };
  if (src.source_type === 'FEED_STOCK' && src.feed_stock_id) return { sourceType: 'FEED_STOCK', itemId: src.feed_stock_id };
  return null;
}

export const sourceKey = (s: LineSource): string => `${s.sourceType}:${s.itemId}`;

export function clampKg(kg: number): number {
  if (!Number.isFinite(kg) || kg < 0) return 0;
  return Math.min(round2(kg), MAX_LINE_KG);
}

/**
 * The lines an animal opens with: her plan's lines at her planned kg. An animal already fed today keeps her plan lines
 * listed at 0 kg, so a second feeding is a deliberate act and never silently doubles the day.
 */
export function initialLines(cow: FeedCow, section: FeedSection | null): FeedLine[] {
  if (!section) return [];
  const fed = isConfirmedToday(cow);
  return section.lines.map((line) => ({
    key: `p:${line.line_id}`,
    planLineId: line.line_id,
    name: line.name,
    source: toLineSource(line.source),
    kg: fed ? 0 : clampKg(cow.planned_kg_by_line[line.line_id] ?? line.prefill_kg),
  }));
}

/** Adds `source`, or sets its kg when the animal already has it (`kg` null = leave an existing line alone). */
export function upsertLine(
  lines: readonly FeedLine[],
  source: LineSource,
  name: string,
  kg: number | null,
  planLineId?: string,
): FeedLine[] {
  const key = sourceKey(source);
  const idx = lines.findIndex((l) => l.source !== null && sourceKey(l.source) === key);
  if (idx < 0) {
    return [...lines, { key: `x:${key}`, planLineId, name, source, kg: kg === null ? 0 : clampKg(kg) }];
  }
  if (kg === null) return [...lines];
  return lines.map((l, i) => (i === idx ? { ...l, kg: clampKg(kg) } : l));
}

/**
 * Applies a plan (template) to an animal without losing what was added by hand: the old plan lines are replaced by the
 * new ones, extras stay unless the plan now covers the same source (the plan's kg wins).
 */
export function mergePlanLines(current: readonly FeedLine[], planLines: readonly FeedLine[]): FeedLine[] {
  const planned = new Set(planLines.flatMap((l) => (l.source ? [sourceKey(l.source)] : [])));
  const extras = current.filter((l) => !l.planLineId && !(l.source && planned.has(sourceKey(l.source))));
  return [...planLines, ...extras];
}

/** True for a real calendar day written `YYYY-MM-DD`. */
export function isValidDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

export function hasSource(lines: readonly FeedLine[], source: LineSource): boolean {
  const key = sourceKey(source);
  return lines.some((l) => l.source !== null && sourceKey(l.source) === key);
}

/** The picker's checkbox: adds `source` (0 kg until a quantity is typed) or removes it, whichever line it is. */
export function toggleSourceLine(lines: readonly FeedLine[], source: LineSource, name: string): FeedLine[] {
  if (!hasSource(lines, source)) return upsertLine(lines, source, name, null);
  const key = sourceKey(source);
  return lines.filter((l) => !(l.source !== null && sourceKey(l.source) === key));
}

/** `all`, `plans`, or `class:<FEED_CLASS>` (one feed class, e.g. `class:CONCENTRATE`). */
export type PickerFilter = string;

/** Case-insensitive search of the picker over names (feed class too for items). */
export function matchesQuery(query: string, ...texts: string[]): boolean {
  const q = query.trim().toLowerCase();
  return q === '' || texts.some((t) => t.toLowerCase().includes(q));
}

export function setLineKg(lines: readonly FeedLine[], key: string, kg: number | null): FeedLine[] {
  return lines.map((l) => (l.key === key ? { ...l, kg: kg === null ? 0 : clampKg(kg) } : l));
}

export function removeLine(lines: readonly FeedLine[], key: string): FeedLine[] {
  return lines.filter((l) => l.key !== key);
}

/** Σ kg of the lines that can be fed (a line with no batch counts for nothing). */
export function totalKg(lines: readonly FeedLine[]): number {
  return round2(lines.reduce((sum, l) => sum + (l.source && l.kg > 0 ? l.kg : 0), 0));
}

export function feedableLineEntries(lines: readonly FeedLine[]): ConfirmLine[] {
  const out: ConfirmLine[] = [];
  for (const l of lines) {
    if (!l.source || l.kg <= 0) continue;
    const entry: ConfirmLine = { sourceType: l.source.sourceType, offeredKg: round2(l.kg) };
    if (l.planLineId) entry.planLineId = l.planLineId;
    if (l.source.sourceType === 'FEED_ITEM') entry.feedItemId = l.source.itemId;
    else entry.feedStockId = l.source.itemId;
    out.push(entry);
  }
  return out;
}

/** Animals ticked on open: on a plan and not fed yet (as on the web). Fed animals are never pre-ticked. */
export function defaultSelection(grid: FeedGrid): string[] {
  return grid.cows.filter((c) => !isConfirmedToday(c) && sectionOfCow(grid, c.cattle_id) !== null).map((c) => c.cattle_id);
}

/**
 * Entries for `POST /feed/grid/confirm`: each ticked animal that has at least one feedable line, with the refusal the user
 * weighed back (clamped to what was offered). Never a cost: cost is the server's.
 */
export function buildEntries(
  cattleIds: readonly string[],
  linesByCow: Readonly<Record<string, readonly FeedLine[]>>,
  refusals: Readonly<Record<string, number | null>>,
): ConfirmEntry[] {
  const entries: ConfirmEntry[] = [];
  for (const cattleId of cattleIds) {
    const lines = feedableLineEntries(linesByCow[cattleId] ?? []);
    if (lines.length === 0) continue;
    const offered = round2(lines.reduce((sum, l) => sum + l.offeredKg, 0));
    const entry: ConfirmEntry = { cattleId, lines };
    const refusal = refusals[cattleId];
    if (refusal !== null && refusal !== undefined && refusal > 0) entry.refusalKg = Math.min(round2(refusal), offered);
    entries.push(entry);
  }
  return entries;
}

/** `pending` = need not met (unfed or fed too little); `fed` = need met. */
export type FeedFilter = 'all' | 'pending' | 'fed';

export function filterByStatus(cows: readonly FeedCow[], filter: FeedFilter): FeedCow[] {
  if (filter === 'all') return [...cows];
  return cows.filter((c) => (filter === 'fed' ? !needsFeed(c) : needsFeed(c)));
}

// ---- add-feed sheet options (read from the inventory / plans lists) ---------------------------------------------------

export interface SourceOption {
  id: string;
  name: string;
  /** Kg on hand when the API gave a kg equivalent; null = unknown (the server still checks stock). */
  stockKg: number | null;
  /** `FORAGE` / `CONCENTRATE` / ... as the inventory returns it. */
  feedClass: string;
  /** False = no stock on hand. Never hides or disables the item: formulation uses nutrition and price, not stock. */
  inStock: boolean;
  /** A finalized Concentrate Mixer recipe (the "concentrate mix" tag). */
  concentrateMix: boolean;
}

/** Kg on hand for a feed row: the API's kg equivalent, else the stock itself when the unit is kg, else unknown. */
export function sourceStockKg(row: { kgEquivalent: number | null; unitSymbol: string; currentStock: number }): number | null {
  return row.kgEquivalent ?? (row.unitSymbol === 'kg' ? row.currentStock : null);
}

/** `GET /inventory/feed-items/formulation` row (parsed `FeedRow`) -> picker option. Zero stock stays selectable. */
export function toSourceOption(row: {
  id: string;
  name: string;
  feedClass: string;
  inStock: boolean;
  sourceConcentrationId: string | null;
  kgEquivalent: number | null;
  unitSymbol: string;
  currentStock: number;
}): SourceOption {
  return {
    id: row.id,
    name: row.name,
    stockKg: sourceStockKg(row),
    feedClass: row.feedClass,
    inStock: row.inStock,
    concentrateMix: row.sourceConcentrationId !== null,
  };
}

export interface SourceGroup {
  cls: string;
  items: SourceOption[];
}

/**
 * The picker list: one group per feed class in the order the classes first appear, optionally narrowed to one class
 * (`filter` = `class:<CLASS>`) and by the search text (name or class label). Every item is kept whatever its stock.
 */
export function groupSources(
  sources: readonly SourceOption[],
  filter: string,
  query: string,
  classLabel: (cls: string) => string,
): SourceGroup[] {
  if (filter === 'plans') return [];
  const order: string[] = [];
  for (const s of sources) if (!order.includes(s.feedClass)) order.push(s.feedClass);
  const out: SourceGroup[] = [];
  for (const cls of order) {
    if (filter !== 'all' && filter !== `class:${cls}`) continue;
    const items = sources.filter((s) => s.feedClass === cls && matchesQuery(query, s.name, classLabel(cls)));
    if (items.length > 0) out.push({ cls, items });
  }
  return out;
}

export interface PlanOptionLine {
  id: string;
  name: string;
  feedItemId: string;
  kgPerDay: number;
}

export interface PlanOption {
  id: string;
  name: string;
  /** Lines that can be applied here (bought feed items). Prepared recipes need a batch picked on the web. */
  lines: PlanOptionLine[];
  skippedLines: number;
}

function rec(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** `GET /feed/plans` row → option. Only lines of type FEED_ITEM are applicable on the phone. */
export function toPlanOption(raw: Record<string, unknown>): PlanOption | null {
  const id = typeof raw.id === 'string' ? raw.id : null;
  const name = typeof raw.name === 'string' ? raw.name : null;
  if (!id || !name) return null;
  const lines: PlanOptionLine[] = [];
  let skipped = 0;
  const rawLines = Array.isArray(raw.lines) ? raw.lines : [];
  for (const entry of rawLines) {
    const l = rec(entry);
    if (!l) continue;
    const feedItemId = typeof l.feed_item_id === 'string' ? l.feed_item_id : null;
    const lineId = typeof l.id === 'string' ? l.id : null;
    const kg = typeof l.kg_per_day === 'number' ? l.kg_per_day : Number(l.kg_per_day);
    if (l.line_type !== 'FEED_ITEM' || !feedItemId || !lineId || !Number.isFinite(kg)) {
      skipped += 1;
      continue;
    }
    lines.push({ id: lineId, name: typeof l.name === 'string' && l.name ? l.name : '…', feedItemId, kgPerDay: kg });
  }
  return { id, name, lines, skippedLines: skipped };
}

/** A plan's applicable lines as feed lines at the plan's daily kg, each tagged with its plan line id. */
export function planToLines(plan: PlanOption): FeedLine[] {
  return plan.lines.map((l) => ({
    key: `p:${l.id}`,
    planLineId: l.id,
    name: l.name,
    source: { sourceType: 'FEED_ITEM' as const, itemId: l.feedItemId },
    kg: clampKg(l.kgPerDay),
  }));
}

// ---- calendar dots (feeding date picker) ------------------------------------------------------------------------------

/** One day of `GET /feed/grid/calendar` (`FeedGridCalendarResponseDto`): coverage by animals with a feeding entry. */
export interface FeedCalendarDay {
  date: string;
  status: 'complete' | 'partial' | 'missing' | 'future' | 'before_farm' | (string & {});
}

/**
 * Picker dots from the month summary. The server compares animals with a feeding entry that day: `missing` = none was
 * fed, `partial` = some were fed and some were not. Both mean "at least one animal has nothing fed" = the filled dot.
 * The hollow ring (fed, but the need not met) is not in this payload (it holds coverage, not nutrient need), so no day
 * gets it here; see the claim notes. `complete`, `future` and `before_farm` carry no dot.
 */
export function feedCalendarEntries(days: readonly FeedCalendarDay[]): Array<{ date: string; status: 'missing' | 'none' }> {
  return days.map((d) => ({ date: d.date, status: d.status === 'missing' || d.status === 'partial' ? 'missing' : 'none' }));
}
