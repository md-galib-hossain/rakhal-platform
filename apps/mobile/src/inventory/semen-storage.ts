/**
 * Semen physical-storage model (T-20261208-galib-05): the pure layer behind the Semen tab's
 * canister/goblet map. A semen tank physically holds `numCanisters` canisters, each canister
 * holds `numGoblets` goblets, and straws live in goblets. The API stores that placement as
 * FREE TEXT per batch (`SemenBatchRow.canister` / `.goblet` — `TextField`s in `SemenFormSheets.tsx`,
 * not ids), so mapping a batch onto a slot is a parsing problem, not a relation.
 *
 * Rules (documented because they are the whole design):
 * - Slot numbers are 1-based. `parseSlotNumber` reads the first digit run out of the label and
 *   accepts Bangla digits ("৩" = 3), so "C2", "canister 2", "2", "G-2" all resolve to slot 2.
 * - Anything that does not resolve to a positive integer (empty, "A", "0", "unknown") is
 *   UNMAPPED: it is listed as such instead of being silently dropped.
 * - The grid size is the tank's declared count when it has one; otherwise it is derived from the
 *   highest number the batch labels mention (`canisterCountDeclared` / `gobletCountDeclared` say
 *   which, and the UI says "inferred" out loud).
 * - A batch that names a canister but no usable goblet sits in that canister's `looseBatches`
 *   (it really is in the canister — only the goblet is unknown).
 * - The grid is capped (`SEMEN_MAP_MAX_*`) so a typo cannot create 5000 cells; numbers past the
 *   cap are unmapped with their raw text still shown.
 *
 * LIMITATION (owner brief): `GET /inventory/semen/batches` is cursor-paginated, so the map can
 * only ever reflect the batches the client has LOADED. `buildStorageMap` never claims otherwise;
 * the sheet shows the loaded-batch caveat (`hasMoreBatches` from `useInventoryScreen`).
 *
 * Pure TypeScript, no React Native imports (repo rule for the mobile model layer: node-testable).
 */
import type { SemenBatchRow, SemenTankRow } from './inventory-model.ts';

/** Render guard: more declared canisters than this are truncated (a typo must not build 1000 cells). */
export const SEMEN_MAP_MAX_CANISTERS = 24;
/** Render guard for goblet slots per canister. */
export const SEMEN_MAP_MAX_GOBLETS = 24;

const BANGLA_DIGITS = '০১২৩৪৫৬৭৮৯';

/**
 * First slot number inside a free-text placement label, 1-based; `null` when there is none.
 * "C2" → 2, "গবেলেট ৩" → 3, "canister-1" → 1, "2nd" → 2, "" / "A" / "0" / "-1" → null.
 */
export function parseSlotNumber(raw: string | null | undefined): number | null {
  if (typeof raw !== 'string') return null;
  let text = '';
  for (const char of raw.trim()) {
    const digit = BANGLA_DIGITS.indexOf(char);
    text += digit >= 0 ? String(digit) : char;
  }
  const match = text.match(/\d+/);
  if (!match) return null;
  // A leading minus is a negative number, not a slot ("-1"); "canister-4" still reads as 4.
  if (/^\s*-/.test(text)) return null;
  const value = Number(match[0]);
  return Number.isSafeInteger(value) && value >= 1 ? value : null;
}

/**
 * Picker/write-side slot helpers (T-20261208-galib-07): the batch form's canister/goblet pickers
 * offer exactly the slots a tank DECLARES, stored as the canonical labels the parser above reads
 * ("C2" → 2). Options are capped at the same render guard as the map so a picker can never offer
 * a slot the storage map cannot draw; a tank declaring more than the cap is a typo by the same
 * reasoning as the map's cap.
 */
export function canisterSlotOptions(numCanisters: number | null | undefined): string[] {
  return slotOptions(numCanisters, 'C', SEMEN_MAP_MAX_CANISTERS);
}

export function gobletSlotOptions(numGoblets: number | null | undefined): string[] {
  return slotOptions(numGoblets, 'G', SEMEN_MAP_MAX_GOBLETS);
}

function slotOptions(count: number | null | undefined, prefix: string, cap: number): string[] {
  if (count === null || count === undefined || !Number.isFinite(count) || count < 1) return [];
  const last = Math.min(Math.floor(count), cap);
  return Array.from({ length: last }, (_, i) => `${prefix}${i + 1}`);
}

/**
 * The 1-based slot a stored placement label points at, ONLY when the tank declares a count and the
 * label parses into `1..declaredCount` ("C2" with 6 canisters → 2; "canister 9" with 6 → null;
 * anything unparseable → null). The batch form uses this to preselect a picker option and to
 * decide when a legacy free-text value must fall back to the TextField (no silent data loss).
 */
export function slotInDeclaredRange(raw: string | null | undefined, declaredCount: number | null | undefined): number | null {
  const slot = parseSlotNumber(raw);
  if (slot === null || declaredCount === null || declaredCount === undefined || !Number.isFinite(declaredCount) || declaredCount < 1) {
    return null;
  }
  return slot <= Math.floor(declaredCount) ? slot : null;
}

/** Straw occupancy of a tank as a 0..100 percentage, clamped (capacity 0 or unknown → 0). */
export function strawOccupancyPct(inStock: number, capacity: number): number {
  if (!Number.isFinite(inStock) || !Number.isFinite(capacity) || capacity <= 0) return 0;
  return clampPct((inStock / capacity) * 100);
}

/** LN2 level as a clamped 0..100 percentage; `null` stays `null` (never guessed as empty). */
export function ln2Pct(level: number | null): number | null {
  if (level === null || !Number.isFinite(level)) return null;
  return clampPct(level);
}

function clampPct(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)));
}

function positiveInt(value: number | null): number | null {
  return value !== null && Number.isFinite(value) && value >= 1 ? Math.floor(value) : null;
}

/** A batch as the map sees it: identity + straw count + the RAW placement text for display. */
export interface PlacedBatch {
  id: string;
  name: string;
  strawQuantity: number;
  canister: string;
  goblet: string;
}

export interface GobletSlot {
  /** 1-based position inside its canister. */
  index: number;
  batches: PlacedBatch[];
  strawCount: number;
}

export interface CanisterSlot {
  /** 1-based position in the tank. */
  index: number;
  /** Length = `StorageMap.gobletCount` (0 when the layout is unknown). */
  goblets: GobletSlot[];
  /** Batches in THIS canister whose goblet text is missing or unresolvable. */
  looseBatches: PlacedBatch[];
  batches: PlacedBatch[];
  strawCount: number;
  usedGobletCount: number;
}

export interface TankStorageMap {
  canisterCount: number;
  gobletCount: number;
  /** Whether the counts came from the tank record (true) or were inferred from batch labels (false). */
  canisterCountDeclared: boolean;
  gobletCountDeclared: boolean;
  /** Canisters past the render cap (their batches land in `unmapped`). */
  hiddenCanisterCount: number;
  canisters: CanisterSlot[];
  /** Batches with no resolvable in-range canister number — never dropped. */
  unmapped: PlacedBatch[];
  placedBatchCount: number;
  placedStrawCount: number;
  usedCanisterCount: number;
  usedGobletCount: number;
  totalBatchCount: number;
}

function toPlaced(batch: SemenBatchRow): PlacedBatch {
  return {
    id: batch.id,
    name: batch.name,
    strawQuantity: batch.strawQuantity,
    canister: batch.canister ?? '',
    goblet: batch.goblet ?? '',
  };
}

/**
 * Place the LOADED batches of one tank onto the tank's physical grid. Batches belonging to other
 * tanks (or to no tank) are ignored here; they still appear in the batch list as usual.
 */
export function buildStorageMap(
  tank: Pick<SemenTankRow, 'id' | 'numCanisters' | 'numGoblets'>,
  batches: readonly SemenBatchRow[],
): TankStorageMap {
  const inTank = batches.filter((batch) => batch.tankId === tank.id).map(toPlaced);
  const declaredCanisters = positiveInt(tank.numCanisters);
  const declaredGoblets = positiveInt(tank.numGoblets);

  // When a count is missing, infer the grid from the highest label the batches actually use.
  let maxCanister = 0;
  let maxGoblet = 0;
  for (const batch of inTank) {
    const canister = parseSlotNumber(batch.canister);
    const goblet = parseSlotNumber(batch.goblet);
    if (canister !== null) maxCanister = Math.max(maxCanister, canister);
    if (goblet !== null) maxGoblet = Math.max(maxGoblet, goblet);
  }

  const wantedCanisters = declaredCanisters ?? maxCanister;
  const wantedGoblets = declaredGoblets ?? maxGoblet;
  const canisterCount = Math.min(wantedCanisters, SEMEN_MAP_MAX_CANISTERS);
  const gobletCount = Math.min(wantedGoblets, SEMEN_MAP_MAX_GOBLETS);

  const canisters: CanisterSlot[] = Array.from({ length: canisterCount }, (_, i) => ({
    index: i + 1,
    goblets: Array.from({ length: gobletCount }, (_, j) => ({ index: j + 1, batches: [], strawCount: 0 })),
    looseBatches: [],
    batches: [],
    strawCount: 0,
    usedGobletCount: 0,
  }));
  const unmapped: PlacedBatch[] = [];

  for (const batch of inTank) {
    const canister = parseSlotNumber(batch.canister);
    const slot = canister !== null && canister <= canisterCount ? canisters[canister - 1] : undefined;
    if (!slot) {
      unmapped.push(batch);
      continue;
    }
    const goblet = parseSlotNumber(batch.goblet);
    const gobletSlot = goblet !== null && goblet <= gobletCount ? slot.goblets[goblet - 1] : undefined;
    if (gobletSlot) {
      gobletSlot.batches.push(batch);
      gobletSlot.strawCount += batch.strawQuantity;
    } else {
      slot.looseBatches.push(batch);
    }
    slot.batches.push(batch);
    slot.strawCount += batch.strawQuantity;
  }

  let placedBatchCount = 0;
  let placedStrawCount = 0;
  let usedCanisterCount = 0;
  let usedGobletCount = 0;
  for (const canister of canisters) {
    canister.usedGobletCount = canister.goblets.filter((g) => g.batches.length > 0).length;
    usedGobletCount += canister.usedGobletCount;
    if (canister.batches.length > 0) usedCanisterCount += 1;
    placedBatchCount += canister.batches.length;
    placedStrawCount += canister.strawCount;
  }

  return {
    canisterCount,
    gobletCount,
    canisterCountDeclared: declaredCanisters !== null,
    gobletCountDeclared: declaredGoblets !== null,
    hiddenCanisterCount: Math.max(0, wantedCanisters - canisterCount),
    canisters,
    unmapped,
    placedBatchCount,
    placedStrawCount,
    usedCanisterCount,
    usedGobletCount,
    totalBatchCount: inTank.length,
  };
}

/**
 * The tank card's affordance line: what the grid looks like, in the order a farmer reads it.
 * Pure so the wording inputs (declared vs inferred, nothing set yet) are node-testable.
 */
export function storageAffordance(map: TankStorageMap): {
  key: 'inventory.semen.map.canistersAndGoblets' | 'inventory.semen.map.canistersOnly' | 'inventory.semen.map.gobletsOnly' | 'inventory.semen.map.noSlots';
  params: Record<string, string | number>;
} {
  const hasCanisters = map.canisterCount > 0;
  const hasGoblets = map.gobletCount > 0;
  if (hasCanisters && hasGoblets) {
    return { key: 'inventory.semen.map.canistersAndGoblets', params: { canisters: map.canisterCount, goblets: map.gobletCount } };
  }
  if (hasCanisters) return { key: 'inventory.semen.map.canistersOnly', params: { canisters: map.canisterCount } };
  if (hasGoblets) return { key: 'inventory.semen.map.gobletsOnly', params: { goblets: map.gobletCount } };
  return { key: 'inventory.semen.map.noSlots', params: {} };
}
