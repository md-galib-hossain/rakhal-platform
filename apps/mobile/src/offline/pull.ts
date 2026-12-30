import { ApiError } from '@rakhal/api-client';
import type { SqlDb } from './sql-db.ts';

export type CacheEntity = 'cattle' | 'sheds' | 'milkTanks' | 'tasks' | 'milkLog' | 'animalGroups';

export interface ProjectedRow {
  id: string;
  /** Lower-case text the local search matches against. */
  search: string;
  data: Record<string, unknown>;
}

export interface PullSpec {
  entity: CacheEntity;
  path: string;
  query?: Record<string, string | number | boolean>;
  /** Cursor pagination (`meta.hasNextPage` / `meta.endCursor`); false for routes that return everything. */
  paged: boolean;
  /** Keep only what the offline screens read. Return null to skip a malformed or removed row. */
  project(row: Record<string, unknown>): ProjectedRow | null;
  /** Extract rows if the response data is not an array directly. */
  extractRows?(data: unknown): unknown[] | null;
}

/** The part of `ApiClient` the pull needs, so tests can pass a fake. */
export interface ApiGetter {
  get<T>(path: string, options?: { query?: Record<string, string | number | boolean | null | undefined> }): Promise<{
    data: T;
    meta?: Record<string, unknown>;
  }>;
}

const PAGE_LIMIT = 100;
/** Guard against a cursor that never ends: fail loudly past this many pages (30 000 rows) of one entity. */
const MAX_PAGES = 300;
/** The API allows 100 requests a minute per route, so a farm with over 10 000 rows of one entity must wait and go on. */
const RATE_LIMIT_WAIT_MS = 61_000;
const MAX_RATE_LIMIT_WAITS = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
export const TASK_WINDOW_DAYS = 30;

function str(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}
function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
function lower(...parts: unknown[]): string {
  return parts
    .filter((p): p is string => typeof p === 'string')
    .join(' ')
    .toLowerCase();
}
function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** The working set cached for offline reading (ADR-006 section 7). Tasks use a window of +-30 days around `now`. */
export function buildPullSpecs(now: number): PullSpec[] {
  return [
    {
      entity: 'sheds',
      path: '/sheds',
      paged: false,
      project(row) {
        const id = str(row.id);
        if (!id || row.deletedAt) return null;
        return {
          id,
          search: lower(row.name, row.code),
          data: { id, name: row.name ?? null, code: row.code ?? null, purpose: row.purpose ?? null, capacity: num(row.capacity) },
        };
      },
    },
    {
      entity: 'milkTanks',
      path: '/inventory/milk-tanks',
      paged: false,
      project(row) {
        const id = str(row.id);
        if (!id || row.deletedAt) return null;
        return {
          id,
          search: lower(row.name),
          data: {
            id,
            name: row.name ?? null,
            tankType: row.tankType ?? null,
            totalCapacityL: num(row.totalCapacityL),
            currentVolumeL: num(row.currentVolumeL),
            isPrimary: row.isPrimary === true,
          },
        };
      },
    },
    {
      entity: 'cattle',
      path: '/cattle',
      query: { limit: PAGE_LIMIT, sortOrder: 'asc', includeDeleted: false },
      paged: true,
      project(row) {
        const id = str(row.id);
        if (!id || row.deletedAt) return null;
        const nextEvRaw = record(row.next_event) ?? record(row.nextEvent);
        const photo = record(row.profile_photo);
        const labelParams = nextEvRaw ? record(nextEvRaw.labelParams) : null;
        const nextEvent = nextEvRaw
          ? {
              kind: str(nextEvRaw.kind) ?? 'TASK',
              title: str(labelParams?.title) ?? str(nextEvRaw.title),
              urgency: str(nextEvRaw.urgency),
              actionable: nextEvRaw.actionable !== false,
              daysUntil: num(nextEvRaw.daysUntil),
              dueAt: str(nextEvRaw.dueAt),
              labelKey: str(nextEvRaw.labelKey),
              labelParams,
              upcomingEventCount:
                num(row.upcoming_event_count) ??
                num(row.upcomingEventCount) ??
                num(nextEvRaw.upcomingEventCount) ??
                1,
            }
          : null;
        return {
          id,
          search: lower(row.tagNumber, row.name),
          data: {
            id,
            tagNumber: row.tagNumber ?? null,
            name: row.name ?? null,
            gender: row.gender ?? null,
            herdStatus: row.herdStatus ?? null,
            shedId: row.shedId ?? null,
            productionStatus: row.productionStatus ?? null,
            healthStatus: row.healthStatus ?? null,
            animalCategory: row.animalCategory ?? null,
            reproductiveStatus: row.reproductiveStatus ?? null,
            dateOfBirth: row.dateOfBirth ?? null,
            breedName: str(record(row.breed)?.name),
            aqrScore: num(row.aqrScore),
            lastWeightKg: num(row.lastWeightKg),
            shedName: str(record(row.shed)?.name) ?? str(row.shedName),
            lactationStage: str(row.lactationStage),
            groupIds: Array.isArray(row.animalGroupMemberships)
              ? (row.animalGroupMemberships as Array<{ groupId?: unknown }>).map((m) => str(m.groupId)).filter((g): g is string => g !== null)
              : Array.isArray(row.groupIds)
                ? (row.groupIds as unknown[]).map(str).filter((g): g is string => g !== null)
                : [],
            nextEvent,
            // Signed URLs expire; the asset id keys the image cache so a seen photo still shows offline.
            profile_photo: photo ? { asset_id: str(photo.asset_id), thumb_url: str(photo.thumb_url) } : null,
            badge_codes: Array.isArray(row.badge_codes) ? row.badge_codes.filter((c) => typeof c === 'string') : [],
            badge_times: record(row.badge_times) ?? {},
            updatedAt: row.updatedAt ?? null,
          },
        };
      },
    },
    {
      entity: 'animalGroups',
      path: '/animal-groups',
      query: { limit: PAGE_LIMIT, sortOrder: 'asc' },
      paged: true,
      project(row) {
        const id = str(row.id);
        if (!id || row.deletedAt) return null;
        return {
          id,
          search: lower(row.name, row.description),
          data: {
            id,
            name: str(row.name) ?? '',
            description: str(row.description),
            memberCount: num(row.memberCount) ?? 0,
            createdAt: str(row.createdAt),
            updatedAt: str(row.updatedAt),
          },
        };
      },
    },
    {
      entity: 'tasks',
      path: '/tasks',
      query: {
        limit: PAGE_LIMIT,
        dueFrom: new Date(now - TASK_WINDOW_DAYS * DAY_MS).toISOString(),
        dueTo: new Date(now + TASK_WINDOW_DAYS * DAY_MS).toISOString(),
      },
      paged: true,
      project(row) {
        const id = str(row.id);
        if (!id) return null;
        return {
          id,
          search: lower(row.name, row.reference),
          data: {
            id,
            reference: row.reference ?? null,
            name: row.name ?? null,
            category: row.category ?? null,
            priority: row.priority ?? null,
            status: row.status ?? null,
            dueAt: row.dueAt ?? null,
            assignedToId: row.assignedToId ?? null,
            relatedCattleId: row.relatedCattleId ?? null,
            completedAt: row.completedAt ?? null,
            recurring: row.recurring === true,
          },
        };
      },
    },
    {
      entity: 'milkLog',
      path: '/milk/log',
      query: {
        date: new Date(now).toISOString().slice(0, 10),
      },
      paged: false,
      extractRows(data: unknown) {
        if (Array.isArray(data)) return data;
        const rec = record(data);
        if (rec && Array.isArray(rec.entries)) {
          return rec.entries;
        }
        return null;
      },
      project(row) {
        const id = str(row.cattleId);
        if (!id) return null;
        return {
          id,
          search: lower(row.cattleTag, row.cattleName, row.tag, row.name),
          data: {
            cattleId: id,
            tag: row.cattleTag ?? row.tag ?? null,
            name: row.cattleName ?? row.name ?? null,
            shed: row.shed ?? null,
            avgYield7d: num(row.avgYield7d),
            prevDayYieldL: num(row.prevDayYieldL),
            productionStatus: row.productionStatus ?? 'milking',
            withholding: row.withholding === true,
            withholdingReason: str(row.withholdingReason),
            log: record(row.log) ?? {},
          },
        };
      },
    },
  ];
}

/**
 * Fetch every page of one entity, then replace the farm's cached rows for it inside one transaction. A failure at any
 * page (network, parse) throws before the transaction starts, so the previous cache is kept whole: never a partial wipe.
 * The one exception is a first download with `onPartial`: there is no previous cache to keep, so pages are saved as
 * they arrive and a large herd is usable before the last one.
 * Rows missing from the answer disappear from the cache, which is how a deletion on the server reaches the device.
 */
export interface PullControl {
  /** Wait out a rate limit. Without it a 429 fails the pull like any other error. */
  pause?: (ms: number) => Promise<void>;
  /** True once the caller no longer wants the result (signed out, farm switched): nothing more is fetched or written. */
  cancelled?: () => boolean;
  /** Save pages as they arrive while this entity has never been pulled in full, and call this after each save. */
  onPartial?: () => Promise<void>;
}

/** Re-reading the whole list after every page is too much work on a large herd. */
const PARTIAL_EVERY_PAGES = 10;

const UPSERT_ROW = 'INSERT OR REPLACE INTO cache_rows (farm_id, entity, id, search, data) VALUES (?, ?, ?, ?, ?)';

/** True when the cache holds some rows of an entity that was never pulled in full. */
export async function isPartial(db: SqlDb, farmId: string, entity: CacheEntity): Promise<boolean> {
  const done = await db.all('SELECT value FROM meta WHERE key = ?', [pulledAtKey(farmId, entity)]);
  if (done.length > 0) return false;
  const rows = await db.all('SELECT id FROM cache_rows WHERE farm_id = ? AND entity = ? LIMIT 1', [farmId, entity]);
  return rows.length > 0;
}

export async function pullEntity(
  api: ApiGetter,
  db: SqlDb,
  farmId: string,
  spec: PullSpec,
  now: number,
  control: PullControl = {},
): Promise<number> {
  const stopIfCancelled = () => {
    if (control.cancelled?.()) throw new Error('Pull cancelled');
  };
  let waits = 0;
  const rows: ProjectedRow[] = [];
  let cursor: string | undefined;
  let pages = 0;
  let sessionConfigToStore: string | null = null;
  let more = true;
  let saved = 0;
  const savePartial =
    control.onPartial !== undefined &&
    (await db.all('SELECT value FROM meta WHERE key = ?', [pulledAtKey(farmId, spec.entity)])).length === 0;
  while (more) {
    stopIfCancelled();
    let res;
    try {
      res = await api.get<unknown>(spec.path, { query: { ...spec.query, ...(cursor ? { cursor } : {}) } });
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 429 || !control.pause || waits >= MAX_RATE_LIMIT_WAITS) throw error;
      waits += 1;
      await control.pause(RATE_LIMIT_WAIT_MS);
      continue;
    }
    const items = spec.extractRows ? spec.extractRows(res.data) : res.data;
    if (!Array.isArray(items)) throw new Error(`Unexpected ${spec.entity} response`);
    if (spec.entity === 'milkLog') {
      const rec = record(res.data);
      if (rec?.sessionConfig) {
        sessionConfigToStore = JSON.stringify(rec.sessionConfig);
      }
    }
    for (const item of items) {
      const rec = record(item);
      const projected = rec ? spec.project(rec) : null;
      if (projected) rows.push(projected);
    }
    const hasNext = spec.paged && res.meta?.hasNextPage === true;
    cursor = hasNext ? (str(res.meta?.endCursor) ?? undefined) : undefined;
    pages += 1;
    more = cursor !== undefined;
    if (savePartial && more && pages % PARTIAL_EVERY_PAGES === 1 && rows.length > saved) {
      stopIfCancelled();
      const batch = rows.slice(saved);
      await db.transaction(async (tx) => {
        for (const row of batch) {
          await tx.run(UPSERT_ROW, [farmId, spec.entity, row.id, row.search, JSON.stringify(row.data)]);
        }
      });
      saved = rows.length;
      await control.onPartial?.();
    }
    if (more && pages >= MAX_PAGES) throw new Error(`Too many pages of ${spec.entity}`);
  }
  stopIfCancelled();

  await db.transaction(async (tx) => {
    await tx.run('DELETE FROM cache_rows WHERE farm_id = ? AND entity = ?', [farmId, spec.entity]);
    for (const row of rows) {
      await tx.run(UPSERT_ROW, [farmId, spec.entity, row.id, row.search, JSON.stringify(row.data)]);
    }
    await tx.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [
      pulledAtKey(farmId, spec.entity),
      String(now),
    ]);
    if (sessionConfigToStore) {
      await tx.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [
        sessionConfigKey(farmId),
        sessionConfigToStore,
      ]);
    }
  });
  return rows.length;
}

export function sessionConfigKey(farmId: string): string {
  return `session_config:${farmId}`;
}

export function herdStatusKey(farmId: string): string {
  return `herd_status:${farmId}`;
}

export async function readHerdStatusSnapshot(db: SqlDb, farmId: string): Promise<Record<string, unknown> | null> {
  const rows = await db.all<{ value: string }>('SELECT value FROM meta WHERE key = ?', [herdStatusKey(farmId)]);
  if (!rows[0]) return null;
  try {
    const parsed: unknown = JSON.parse(rows[0].value);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export async function writeHerdStatusSnapshot(
  db: SqlDb,
  farmId: string,
  snapshot: Record<string, unknown>,
): Promise<void> {
  await db.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [
    herdStatusKey(farmId),
    JSON.stringify(snapshot),
  ]);
}

export async function readSessionConfig(db: SqlDb, farmId: string): Promise<Record<string, unknown> | null> {
  const rows = await db.all<{ value: string }>('SELECT value FROM meta WHERE key = ?', [sessionConfigKey(farmId)]);
  return rows[0] ? (JSON.parse(rows[0].value) as Record<string, unknown>) : null;
}

export async function writeSessionConfig(db: SqlDb, farmId: string, sessions: readonly string[]): Promise<void> {
  const normalized = new Set(sessions.map((s) => s.toUpperCase()));
  const payload = {
    morning: normalized.has('MORNING'),
    noon: normalized.has('NOON'),
    evening: normalized.has('EVENING'),
    night: normalized.has('NIGHT'),
  };
  await db.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [
    sessionConfigKey(farmId),
    JSON.stringify(payload),
  ]);
}

export function pulledAtKey(farmId: string, entity: CacheEntity): string {
  return `pulled_at:${farmId}:${entity}`;
}

/** Newest successful pull time for a farm, or null when nothing was ever pulled. */
export async function lastPulledAt(db: SqlDb, farmId: string): Promise<number | null> {
  const rows = await db.all<{ value: string }>('SELECT value FROM meta WHERE key LIKE ?', [`pulled_at:${farmId}:%`]);
  const times = rows.map((r) => Number(r.value)).filter((n) => Number.isFinite(n));
  return times.length ? Math.max(...times) : null;
}

/** Read cached rows for an offline screen. `search` matches the lower-cased search text (tag number, name). */
/** One cached row by id (the detail screen's offline fallback); null when it is not on this phone. */
export async function readCacheRow(
  db: SqlDb,
  farmId: string,
  entity: CacheEntity,
  id: string,
): Promise<Record<string, unknown> | null> {
  const rows = await db.all<{ data: string }>('SELECT data FROM cache_rows WHERE farm_id = ? AND entity = ? AND id = ?', [
    farmId,
    entity,
    id,
  ]);
  return rows[0] ? (JSON.parse(rows[0].data) as Record<string, unknown>) : null;
}

export async function readCache(
  db: SqlDb,
  farmId: string,
  entity: CacheEntity,
  options: { search?: string; limit?: number } = {},
): Promise<Record<string, unknown>[]> {
  const needle = options.search?.trim().toLowerCase();
  const rows = needle
    ? await db.all<{ data: string }>(
        "SELECT data FROM cache_rows WHERE farm_id = ? AND entity = ? AND search LIKE ? ESCAPE '\\' ORDER BY search LIMIT ?",
        [farmId, entity, `%${needle.replace(/[\\%_]/g, (c) => `\\${c}`)}%`, options.limit ?? 500],
      )
    : await db.all<{ data: string }>('SELECT data FROM cache_rows WHERE farm_id = ? AND entity = ? ORDER BY search LIMIT ?', [
        farmId,
        entity,
        options.limit ?? 500,
      ]);
  return rows.map((r) => JSON.parse(r.data) as Record<string, unknown>);
}
