/**
 * Activity Log model (T-20261224-galib-04): the `GET /activity-log` row, its parsing, the query and the day grouping.
 * Pure: node --test imports it. Days are Asia/Dhaka farm days (the server's `dateGroup` is a UTC date, so it is unused).
 */
import { farmDayKey } from '@rakhal/domain';
import { parseInventoryPage, type InventoryPage } from '../inventory/inventory-model.ts';
import type { MessageKey } from '../i18n/messages.ts';

export const ACTIVITY_MODULES = [
  'COW_MANAGEMENT',
  'MILK_PRODUCTION',
  'HEALTH_SAFETY',
  'FINANCE',
  'BREEDING',
  'INVENTORY',
  'GENERAL',
] as const;

export type ActivityModule = (typeof ACTIVITY_MODULES)[number];
export type ModuleFilter = ActivityModule | 'ALL';

const MODULE_LABEL_KEYS: Record<ActivityModule, MessageKey> = {
  COW_MANAGEMENT: 'activity.module.cowManagement',
  MILK_PRODUCTION: 'activity.module.milkProduction',
  HEALTH_SAFETY: 'activity.module.healthSafety',
  FINANCE: 'activity.module.finance',
  BREEDING: 'activity.module.breeding',
  INVENTORY: 'activity.module.inventory',
  GENERAL: 'activity.module.general',
};

export function moduleLabelKey(module: ActivityModule): MessageKey {
  return MODULE_LABEL_KEYS[module];
}

export interface ActivityEntry {
  id: string;
  /** Epoch milliseconds. */
  at: number;
  module: ActivityModule;
  eventTitle: string;
  actionDetails: string;
  aqrImpact: number | null;
  financialImpact: number | null;
  /** Null for system entries. */
  actorName: string | null;
  relatedCattleId: string | null;
}

const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Prisma decimals may arrive as strings. */
function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function toActivityEntry(rec: Record<string, unknown>): ActivityEntry | null {
  const id = text(rec.id);
  const at = Date.parse(text(rec.timestamp));
  if (!id || Number.isNaN(at)) return null;
  const actor = (rec.actor ?? {}) as Record<string, unknown>;
  const known = (ACTIVITY_MODULES as readonly string[]).includes(text(rec.module));
  return {
    id,
    at,
    module: known ? (rec.module as ActivityModule) : 'GENERAL',
    eventTitle: text(rec.eventTitle),
    actionDetails: text(rec.actionDetails),
    aqrImpact: num(rec.aqrImpact),
    financialImpact: num(rec.financialImpact),
    actorName: rec.actorType === 'system' ? null : text(actor.name) || null,
    relatedCattleId: text(rec.relatedCattleId) || null,
  };
}

export function parseActivityPage(data: unknown, meta: unknown): InventoryPage<ActivityEntry> {
  return parseInventoryPage(data, meta, toActivityEntry);
}

export function activityQuery(module: ModuleFilter, day: string | null, cursor: string | null) {
  return {
    limit: 20,
    module: module === 'ALL' ? null : module,
    from: day ? `${day}T00:00:00.000+06:00` : null,
    to: day ? `${day}T23:59:59.999+06:00` : null,
    cursor,
  };
}

export interface DayGroup {
  /** "YYYY-MM-DD" farm day. */
  day: string;
  entries: ActivityEntry[];
}

/** Rows arrive newest first; consecutive rows of one farm day share a header. */
export function groupByDay(items: readonly ActivityEntry[]): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const entry of items) {
    const day = farmDayKey(entry.at);
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.entries.push(entry);
    else groups.push({ day, entries: [entry] });
  }
  return groups;
}

export interface DetailPart {
  text: string;
  /** Written as `[token]` by the server: drawn emphasised. */
  token: boolean;
}

export function detailParts(details: string): DetailPart[] {
  return details
    .split(/(\[[^\]]+\])/g)
    .filter(Boolean)
    .map((part) => {
      const match = /^\[([^\]]+)\]$/.exec(part);
      return match ? { text: match[1] as string, token: true } : { text: part, token: false };
    });
}

/** Same scope as the web page: it has no server search, so this narrows the rows already loaded. */
export function searchEntries(items: readonly ActivityEntry[], query: string): ActivityEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...items];
  return items.filter(
    (e) => e.eventTitle.toLowerCase().includes(q) || e.actionDetails.toLowerCase().includes(q),
  );
}

export interface ChainResult {
  valid: boolean;
  entries: number;
}

export function parseChain(data: unknown): ChainResult | null {
  const rec = (data ?? {}) as Record<string, unknown>;
  return typeof rec.valid === 'boolean' ? { valid: rec.valid, entries: num(rec.entries) ?? 0 } : null;
}
