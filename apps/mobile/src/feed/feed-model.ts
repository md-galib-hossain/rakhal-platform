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
}

export interface FeedGrid {
  date: string;
  sections: FeedSection[];
  cows: FeedCow[];
}

/** One line of a confirm entry (`FeedEntryLineDto`). */
export interface ConfirmLine {
  planLineId: string;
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
