/**
 * Inventory read-only models (T-20261206-galib-05). Pure TypeScript: no React Native imports, so
 * `node --test` can exercise it (same rule as `events-model.ts`). Parses the six verified list
 * endpoints (`GET /inventory/medicines|feed-items|equipment|semen/tanks|semen/batches|/milk-tanks`)
 * defensively — server rows are read as records and every field is checked before use, so one bad
 * row can never blank the whole list.
 *
 * Mirror of the web feature (`apps/web/features/inventory`): same five categories in the same tab
 * order (Medicine, Semen, Milk, Feed, Other), same derived stock/expiry semantics (the API returns
 * `stockStatus`/`expiryStatus`/`lowStraw` derived in `apps/api .../domain/medicine-status.ts`; we
 * only map them to badge tones and label keys, never re-derive server truth). The tinted icon block
 * mirrors the web `avatar-tint.ts` rotation (7 hues, id-hash), expressed as token NAME pairs because
 * `boundary.test.ts` forbids hex literals outside the theme files.
 */
import type { AnyColorName } from '../theme/tokens.ts';
import type { MessageKey } from '../i18n/messages.ts';
import type { StatusTone } from '../components/display/status-style.ts';

/* ------------------------------------------------------------------ categories */

export type InventoryCategoryKey = 'medicine' | 'semen' | 'milk' | 'feed' | 'equipment';

export interface InventoryCategoryConfig {
  key: InventoryCategoryKey;
  labelKey: MessageKey;
  /** Whether the search bar applies to this category's list (semen: batches only). */
  searchable: boolean;
  /** Whether the icon-only filter button appears for this category. */
  filterable: boolean;
}

/** Web order (INVENTORY_TABS in the web types.ts): medicine, semen, milk, feed, other. */
export const INVENTORY_CATEGORIES: readonly InventoryCategoryConfig[] = [
  { key: 'medicine', labelKey: 'inventory.tab.medicine', searchable: true, filterable: true },
  { key: 'semen', labelKey: 'inventory.tab.semen', searchable: true, filterable: false },
  { key: 'milk', labelKey: 'inventory.tab.milk', searchable: false, filterable: true },
  { key: 'feed', labelKey: 'inventory.tab.feed', searchable: true, filterable: true },
  { key: 'equipment', labelKey: 'inventory.tab.equipment', searchable: true, filterable: true },
];

export const DEFAULT_CATEGORY: InventoryCategoryKey = 'medicine';

/** Page size for every cursor-paginated inventory list (API max is 100). */
export const INVENTORY_PAGE_LIMIT = 50;

/* ------------------------------------------------------------------ tinted icon block */

export interface IconTint {
  /** Block fill token. */
  fill: AnyColorName;
  /** Icon (and hairline border) token on the fill. */
  fg: AnyColorName;
}

/**
 * The same 7-hue rotation as web `avatar-tint.ts` (indigo, info, success, warning, pink, teal,
 * purple), mapped onto mobile tokens. Every pair is already a listed contrastPairs combination
 * (text or ui), so no new colour combination is introduced by this screen.
 */
export const INVENTORY_ICON_TINTS: readonly IconTint[] = [
  { fill: 'accentIndigoTint', fg: 'accentIndigo' },
  { fill: 'infoTint', fg: 'infoText' },
  { fill: 'successTint', fg: 'primaryText' },
  { fill: 'warningTint', fg: 'warningText' },
  { fill: 'accentPinkTint', fg: 'accentPink' },
  { fill: 'accentTealTint', fg: 'accentTeal' },
  { fill: 'accentPurpleTint', fg: 'accentPurple' },
];

/** Identical hash to the web feature so an item keeps the same hue across web and mobile. */
export function iconTint(id: string): IconTint {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return INVENTORY_ICON_TINTS[Math.abs(hash) % INVENTORY_ICON_TINTS.length] as IconTint;
}

/* ------------------------------------------------------------------ status mapping */

export type StockValue = 'out' | 'low' | 'adequate';
export type ExpiryValue = 'expired' | 'expiring_soon' | 'ok';

const STOCK: Record<StockValue, { tone: StatusTone; labelKey: MessageKey }> = {
  adequate: { tone: 'success', labelKey: 'inventory.stock.adequate' },
  low: { tone: 'warning', labelKey: 'inventory.stock.low' },
  out: { tone: 'destructive', labelKey: 'inventory.stock.out' },
};

/** Numeric text colour token for the stock count (paired with the badge word — colour never alone). */
export function stockNumberColor(status: StockValue | null): AnyColorName {
  if (status === 'low') return 'warningText';
  if (status === 'out') return 'destructiveText';
  if (status === 'adequate') return 'primaryText';
  return 'foreground';
}

export function stockBadge(status: StockValue | null): { tone: StatusTone; labelKey: MessageKey } | null {
  return status ? (STOCK[status] ?? null) : null;
}

/** Expiry badge for a medicine card; `ok` shows no badge (silence means fine, the word carries it otherwise). */
export function expiryBadge(
  status: ExpiryValue | null,
): { tone: StatusTone; labelKey: MessageKey } | null {
  if (status === 'expired') return { tone: 'destructive', labelKey: 'inventory.expiry.expired' };
  if (status === 'expiring_soon') return { tone: 'warning', labelKey: 'inventory.expiry.soon' };
  return null;
}

/* ------------------------------------------------------------------ enum → label keys */

export const MEDICINE_CATEGORY_KEYS: Record<string, MessageKey> = {
  ANTIBIOTIC: 'inventory.category.antibiotic',
  ANTIPARASITIC: 'inventory.category.antiparasitic',
  VACCINE: 'inventory.category.vaccine',
  VITAMIN: 'inventory.category.vitamin',
  MINERAL: 'inventory.category.mineral',
  HORMONE: 'inventory.category.hormone',
  ANTI_INFLAMMATORY: 'inventory.category.antiInflammatory',
  ANALGESIC: 'inventory.category.analgesic',
  OTHER: 'inventory.category.other',
};

export const MEDICINE_TYPE_KEYS: Record<string, MessageKey> = {
  LIQUID: 'inventory.medicineType.liquid',
  POWDER: 'inventory.medicineType.powder',
  TABLET: 'inventory.medicineType.tablet',
  INJECTABLE: 'inventory.medicineType.injectable',
  BOLUS: 'inventory.medicineType.bolus',
  OINTMENT: 'inventory.medicineType.ointment',
  OTHER: 'inventory.medicineType.other',
};

export const FEED_CLASS_KEYS: Record<string, MessageKey> = {
  FORAGE: 'inventory.feedClass.forage',
  CONCENTRATE: 'inventory.feedClass.concentrate',
  MINERAL: 'inventory.feedClass.mineral',
  VITAMIN: 'inventory.feedClass.vitamin',
  ADDITIVE: 'inventory.feedClass.additive',
  OTHER: 'inventory.feedClass.other',
};

/** Feed sub-types (write form picker, T-20261207-galib-05). */
export const FEED_SUBTYPE_KEYS: Record<string, MessageKey> = {
  GREEN_FODDER: 'inventory.feedSubType.greenFodder',
  ROUGHAGE: 'inventory.feedSubType.roughage',
  SILAGE: 'inventory.feedSubType.silage',
  HAY: 'inventory.feedSubType.hay',
  STRAW: 'inventory.feedSubType.straw',
  GRAIN: 'inventory.feedSubType.grain',
  OILCAKE: 'inventory.feedSubType.oilcake',
  BY_PRODUCT: 'inventory.feedSubType.byProduct',
  COMPOUND_PELLET: 'inventory.feedSubType.compoundPellet',
  PREMIX: 'inventory.feedSubType.premix',
  SUPPLEMENT: 'inventory.feedSubType.supplement',
  OTHER: 'inventory.feedSubType.other',
};

export const EQUIPMENT_TYPE_KEYS: Record<string, MessageKey> = {
  EQUIPMENT: 'inventory.equipmentType.equipment',
  MACHINERY: 'inventory.equipmentType.machinery',
  TOOL: 'inventory.equipmentType.tool',
  SUPPLY: 'inventory.equipmentType.supply',
  OTHER: 'inventory.equipmentType.other',
};

/** Filter option lists (first entry = "All") in web order. */
export const MEDICINE_STATUS_OPTIONS: readonly { value: string; labelKey: MessageKey }[] = [
  { value: '', labelKey: 'inventory.option.all' },
  { value: 'active', labelKey: 'inventory.medicineStatus.active' },
  { value: 'expiring_soon', labelKey: 'inventory.medicineStatus.expiringSoon' },
  { value: 'expired', labelKey: 'inventory.medicineStatus.expired' },
];

export const MEDICINE_CATEGORY_OPTIONS: readonly { value: string; labelKey: MessageKey }[] = [
  { value: '', labelKey: 'inventory.option.all' },
  ...Object.keys(MEDICINE_CATEGORY_KEYS).map((value) => ({
    value,
    labelKey: MEDICINE_CATEGORY_KEYS[value] as MessageKey,
  })),
];

export const FEED_CLASS_OPTIONS: readonly { value: string; labelKey: MessageKey }[] = [
  { value: '', labelKey: 'inventory.option.all' },
  ...Object.keys(FEED_CLASS_KEYS).map((value) => ({ value, labelKey: FEED_CLASS_KEYS[value] as MessageKey })),
];

export const EQUIPMENT_TYPE_OPTIONS: readonly { value: string; labelKey: MessageKey }[] = [
  { value: '', labelKey: 'inventory.option.all' },
  ...Object.keys(EQUIPMENT_TYPE_KEYS).map((value) => ({ value, labelKey: EQUIPMENT_TYPE_KEYS[value] as MessageKey })),
];

export const MILK_TANK_TYPE_OPTIONS: readonly { value: string; labelKey: MessageKey }[] = [
  { value: '', labelKey: 'inventory.option.all' },
  { value: 'SELLABLE', labelKey: 'inventory.milkType.sellable' },
  { value: 'WITHHOLDING', labelKey: 'inventory.milkType.withholding' },
];

/**
 * Stock-status filter chips (T-20261208-galib-04), owner chip order In/Low/Out. Deliberately
 * NO "All" entry: the section uses re-tap-to-clear, and "no selection" already means all
 * (the `stock` param is simply omitted — same values as the API's `?stock=` whitelist).
 * Labels reuse the card badge keys, so chip text and badge word can never drift.
 */
export const STOCK_STATUS_FILTER_OPTIONS: readonly { value: StockValue; labelKey: MessageKey }[] = [
  { value: 'adequate', labelKey: 'inventory.stock.adequate' },
  { value: 'low', labelKey: 'inventory.stock.low' },
  { value: 'out', labelKey: 'inventory.stock.out' },
];

/* ------------------------------------------------------------------ row shapes */

export interface MedicineRow {
  id: string;
  name: string;
  batchId: string | null;
  category: string;
  type: string;
  unitId: string | null;
  unitSymbol: string;
  currentStock: number;
  costPerUnit: number;
  lowStockThreshold: number | null;
  purchaseDate: string | null;
  expiryDate: string | null;
  stockStatus: StockValue | null;
  expiryStatus: ExpiryValue | null;
  manufacturer: string | null;
  milkWithdrawalDays: number | null;
  meatWithdrawalDays: number | null;
  notes: string | null;
}

export interface FeedLotRow {
  id: string;
  batchCode: string | null;
  currentStock: number;
  costPerUnit: number;
  purchaseDate: string | null;
}

/** The 13 nutrient fields of a feed item's profile (`FeedItemNutritionDto`); null = not measured, never 0. */
export const NUTRIENT_KEYS = [
  'dmPct',
  'cpPct',
  'meMjPerKgDm',
  'fatPct',
  'ndfPct',
  'adfPct',
  'rdpPct',
  'rupPct',
  'starchPct',
  'sugarsPct',
  'calciumPct',
  'phosphorusPct',
  'tdnPct',
] as const;
export type NutrientKey = (typeof NUTRIENT_KEYS)[number];
export type FeedNutrition = Record<NutrientKey, number | null>;

export interface FeedRow {
  id: string;
  name: string;
  feedClass: string;
  feedSubType: string | null;
  /** Required nutrition profile (ADR-026); owned by the item, independent of stock. */
  nutritionProfileId: string | null;
  nutrition: FeedNutrition | null;
  /** Reference price (Tk per item unit), used when no lot has a cost. */
  defaultCostPerUnit: number | null;
  /** Newest live lot cost, else the reference price. */
  effectiveCostPerUnit: number | null;
  effectivePricePerKg: number | null;
  /** Set when this item is a finalized Concentrate Mixer recipe (shown as a "concentrate mix" tag). */
  sourceConcentrationId: string | null;
  inStock: boolean;
  unitId: string | null;
  unitSymbol: string;
  kgPerUnit: number | null;
  currentStock: number;
  costPerUnit: number;
  lowStockThreshold: number | null;
  moisturePct: number | null;
  purchaseDate: string | null;
  stockStatus: StockValue | null;
  kgEquivalent: number | null;
  supplier: string | null;
  notes: string | null;
  batches: FeedLotRow[];
}

export interface SemenTankRow {
  id: string;
  name: string;
  strawCapacity: number;
  strawInStock: number;
  availableCapacity: number;
  currentTempC: number | null;
  ln2LevelPct: number | null;
  storageLocation: string | null;
  modelManufacturer: string | null;
  numCanisters: number | null;
  numGoblets: number | null;
}

export interface SemenBatchRow {
  id: string;
  name: string;
  batchCode: string | null;
  breed: string | null;
  strawColor: string | null;
  semenType: string | null;
  targetSex: string | null;
  strawQuantity: number;
  lowStrawThreshold: number;
  lowStraw: boolean;
  tankId: string | null;
  canister: string | null;
  goblet: string | null;
  costPerUnit: number | null;
  initialVitalityPct: number | null;
  notes: string | null;
}

export interface MilkTankRow {
  id: string;
  name: string;
  tankType: 'SELLABLE' | 'WITHHOLDING';
  totalCapacityL: number;
  currentVolumeL: number;
  fillPct: number;
  fatPct: number | null;
  proteinPct: number | null;
  snfPct: number | null;
  /** Cooler equipment echo (MilkTankResponseDto) — prefills the milk edit form (galib-07). */
  targetTempC: number | null;
  agitationIntervalMin: number | null;
  smartSensorId: string | null;
  isPrimary: boolean;
  isActive: boolean;
}

export interface EquipmentRow {
  id: string;
  name: string;
  assetId: string | null;
  type: string;
  unitId: string | null;
  unitSymbol: string | null;
  currentStock: number;
  costPerUnit: number;
  lowStockThreshold: number | null;
  purchaseDate: string | null;
  stockStatus: StockValue | null;
  notes: string | null;
}

/* ------------------------------------------------------------------ tolerant parsing */

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asText(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

function asRequiredText(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asBoolean(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

function stockValue(value: unknown): StockValue | null {
  return value === 'out' || value === 'low' || value === 'adequate' ? value : null;
}

function expiryValue(value: unknown): ExpiryValue | null {
  return value === 'expired' || value === 'expiring_soon' || value === 'ok' ? value : null;
}

/** Date-only part of an ISO timestamp; null when absent/unparseable. Formatting stays on the screen. */
function asDateText(value: unknown): string | null {
  const text = asText(value);
  if (!text) return null;
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : text;
}

/** Unit symbol nested relation (`unit: { symbol }`), with fallbacks for a missing/empty unit. */
function unitSymbolFrom(row: Record<string, unknown>): string | null {
  const unit = asRecord(row.unit);
  const symbol = unit ? asText(unit.symbol) : null;
  return symbol ?? asText(row.unitSymbol);
}

export interface InventoryPage<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

/**
 * Parse one cursor page the same tolerant way as `parseFarmEventsPage`:
 * the client unwraps the envelope, so `res.data` is the FLAT array and `res.meta` the sibling
 * `{ endCursor, hasNextPage }`; legacy fixtures that nest `{ data, meta }` are also accepted.
 */
export function parseInventoryPage<T>(
  raw: unknown,
  metaArg: unknown,
  mapRow: (rec: Record<string, unknown>) => T | null,
): InventoryPage<T> {
  const isArray = Array.isArray(raw);
  const obj = asRecord(raw);
  const listRaw: unknown[] = isArray
    ? (raw as unknown[])
    : Array.isArray(obj?.data)
      ? (obj?.data as unknown[])
      : Array.isArray(obj?.items)
        ? (obj?.items as unknown[])
        : [];

  const nestedMeta = asRecord(obj?.meta);
  const meta = asRecord(metaArg) ?? nestedMeta ?? {};

  const items: T[] = [];
  for (const entry of listRaw) {
    const rec = asRecord(entry);
    if (!rec) continue;
    const mapped = mapRow(rec);
    if (mapped !== null) items.push(mapped);
  }

  const nextCursor = asText(meta.endCursor) ?? asText(meta.nextCursor) ?? asText(obj?.nextCursor ?? undefined);
  const hasMore =
    typeof meta.hasNextPage === 'boolean'
      ? meta.hasNextPage
      : typeof meta.hasMore === 'boolean'
        ? meta.hasMore
        : Boolean(nextCursor);
  return { items, nextCursor, hasMore };
}

/** Parse an unpaginated list route (semen tanks, milk tanks): data is the whole array. */
export function parseInventoryList<T>(
  raw: unknown,
  mapRow: (rec: Record<string, unknown>) => T | null,
): T[] {
  return parseInventoryPage<T>(raw, undefined, mapRow).items;
}

/* ------------------------------------------------------------------ per-category row mappers */

export function toMedicineRow(rec: Record<string, unknown>): MedicineRow | null {
  const id = asText(rec.id);
  const name = asRequiredText(rec.name);
  if (!id || name === null || name === '') return null;
  const currentStock = asNumber(rec.currentStock);
  if (currentStock === null) return null;
  return {
    id,
    name,
    batchId: asText(rec.batchId),
    category: asText(rec.category) ?? 'OTHER',
    type: asText(rec.type) ?? 'OTHER',
    unitId: asText(rec.unitId),
    unitSymbol: unitSymbolFrom(rec) ?? '',
    currentStock,
    costPerUnit: asNumber(rec.costPerUnit) ?? 0,
    lowStockThreshold: asNumber(rec.lowStockThreshold),
    purchaseDate: asDateText(rec.purchaseDate),
    expiryDate: asDateText(rec.expiryDate),
    stockStatus: stockValue(rec.stockStatus),
    expiryStatus: expiryValue(rec.expiryStatus),
    manufacturer: asText(rec.manufacturer),
    milkWithdrawalDays: asNumber(rec.milkWithdrawalDays),
    meatWithdrawalDays: asNumber(rec.meatWithdrawalDays),
    notes: asText(rec.notes),
  };
}

function toFeedLot(rec: Record<string, unknown>): FeedLotRow | null {
  const id = asText(rec.id);
  if (!id) return null;
  return {
    id,
    batchCode: asText(rec.batchCode),
    currentStock: asNumber(rec.currentStock) ?? 0,
    costPerUnit: asNumber(rec.costPerUnit) ?? 0,
    purchaseDate: asDateText(rec.purchaseDate),
  };
}

/** `nutrition` of a feed item response: every nutrient as number | null; null object stays null. */
export function toFeedNutrition(raw: unknown): FeedNutrition | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const out = {} as FeedNutrition;
  for (const key of NUTRIENT_KEYS) out[key] = asNumber(rec[key]);
  return out;
}

export function toFeedRow(rec: Record<string, unknown>): FeedRow | null {
  const id = asText(rec.id);
  const name = asRequiredText(rec.name);
  if (!id || name === null || name === '') return null;
  const currentStock = asNumber(rec.currentStock);
  if (currentStock === null) return null;
  const rawBatches = Array.isArray(rec.batches) ? (rec.batches as unknown[]) : [];
  const batches: FeedLotRow[] = [];
  for (const entry of rawBatches) {
    const recBatch = asRecord(entry);
    if (!recBatch) continue;
    const lot = toFeedLot(recBatch);
    if (lot) batches.push(lot);
  }
  return {
    id,
    name,
    feedClass: asText(rec.feedClass) ?? 'OTHER',
    feedSubType: asText(rec.feedSubType),
    nutritionProfileId: asText(rec.nutritionProfileId),
    nutrition: toFeedNutrition(rec.nutrition),
    defaultCostPerUnit: asNumber(rec.defaultCostPerUnit),
    effectiveCostPerUnit: asNumber(rec.effectiveCostPerUnit),
    effectivePricePerKg: asNumber(rec.effectivePricePerKg),
    sourceConcentrationId: asText(rec.sourceConcentrationId),
    inStock: typeof rec.inStock === 'boolean' ? rec.inStock : currentStock > 0,
    unitId: asText(rec.unitId),
    unitSymbol: unitSymbolFrom(rec) ?? '',
    kgPerUnit: asNumber(rec.kgPerUnit),
    currentStock,
    costPerUnit: asNumber(rec.costPerUnit) ?? 0,
    lowStockThreshold: asNumber(rec.lowStockThreshold),
    moisturePct: asNumber(rec.moisturePct),
    purchaseDate: asDateText(rec.purchaseDate),
    stockStatus: stockValue(rec.stockStatus),
    kgEquivalent: asNumber(rec.kgEquivalent),
    supplier: asText(rec.supplier),
    notes: asText(rec.notes),
    batches,
  };
}

export function toSemenTankRow(rec: Record<string, unknown>): SemenTankRow | null {
  const id = asText(rec.id);
  const name = asRequiredText(rec.name);
  if (!id || name === null || name === '') return null;
  const strawCapacity = asNumber(rec.strawCapacity) ?? 0;
  const strawInStock = asNumber(rec.strawInStock) ?? 0;
  return {
    id,
    name,
    strawCapacity,
    strawInStock,
    availableCapacity: asNumber(rec.availableCapacity) ?? Math.max(0, strawCapacity - strawInStock),
    currentTempC: asNumber(rec.currentTempC),
    ln2LevelPct: asNumber(rec.ln2LevelPct),
    storageLocation: asText(rec.storageLocation),
    modelManufacturer: asText(rec.modelManufacturer),
    numCanisters: asNumber(rec.numCanisters),
    numGoblets: asNumber(rec.numGoblets),
  };
}

export function toSemenBatchRow(rec: Record<string, unknown>): SemenBatchRow | null {
  const id = asText(rec.id);
  const name = asRequiredText(rec.name);
  if (!id || name === null || name === '') return null;
  const strawQuantity = asNumber(rec.strawQuantity);
  if (strawQuantity === null) return null;
  const lowStrawThreshold = asNumber(rec.lowStrawThreshold) ?? 0;
  return {
    id,
    name,
    batchCode: asText(rec.batchCode),
    breed: asText(rec.breed),
    strawColor: asText(rec.strawColor),
    semenType: asText(rec.semenType),
    targetSex: asText(rec.targetSex),
    strawQuantity,
    lowStrawThreshold,
    // Server flag wins; fall back to the web rule (quantity <= threshold) for untyped payloads.
    lowStraw: asBoolean(rec.lowStraw) ?? strawQuantity <= lowStrawThreshold,
    tankId: asText(rec.tankId),
    canister: asText(rec.canister),
    goblet: asText(rec.goblet),
    costPerUnit: asNumber(rec.costPerUnit),
    initialVitalityPct: asNumber(rec.initialVitalityPct),
    notes: asText(rec.notes),
  };
}

export function toMilkTankRow(rec: Record<string, unknown>): MilkTankRow | null {
  const id = asText(rec.id);
  const name = asRequiredText(rec.name);
  if (!id || name === null || name === '') return null;
  const tankType = rec.tankType === 'WITHHOLDING' ? 'WITHHOLDING' : 'SELLABLE';
  const totalCapacityL = asNumber(rec.totalCapacityL) ?? 0;
  const currentVolumeL = asNumber(rec.currentVolumeL) ?? 0;
  const serverFill = asNumber(rec.fillPct);
  return {
    id,
    name,
    tankType,
    totalCapacityL,
    currentVolumeL,
    fillPct: serverFill !== null ? clampPercent(serverFill) : clampPercent(volumePercent(currentVolumeL, totalCapacityL)),
    fatPct: asNumber(rec.fatPct),
    proteinPct: asNumber(rec.proteinPct),
    snfPct: asNumber(rec.snfPct),
    targetTempC: asNumber(rec.targetTempC),
    agitationIntervalMin: asNumber(rec.agitationIntervalMin),
    smartSensorId: asText(rec.smartSensorId),
    isPrimary: asBoolean(rec.isPrimary) ?? false,
    isActive: asBoolean(rec.isActive) ?? true,
  };
}

export function toEquipmentRow(rec: Record<string, unknown>): EquipmentRow | null {
  const id = asText(rec.id);
  const name = asRequiredText(rec.name);
  if (!id || name === null || name === '') return null;
  const currentStock = asNumber(rec.currentStock);
  if (currentStock === null) return null;
  return {
    id,
    name,
    assetId: asText(rec.assetId),
    type: asText(rec.type) ?? 'OTHER',
    unitId: asText(rec.unitId),
    unitSymbol: unitSymbolFrom(rec),
    currentStock,
    costPerUnit: asNumber(rec.costPerUnit) ?? 0,
    lowStockThreshold: asNumber(rec.lowStockThreshold),
    purchaseDate: asDateText(rec.purchaseDate),
    stockStatus: stockValue(rec.stockStatus),
    notes: asText(rec.notes),
  };
}

/* ------------------------------------------------------------------ derived heuristics */

/** Web rule (semen-tank-card.tsx): straw fill below 20% of capacity reads as needing a refill. */
export const SEMEN_REFILL_THRESHOLD = 0.2;

export function semenTankNeedsRefill(tank: SemenTankRow): boolean {
  const ratio = tank.strawCapacity > 0 ? tank.strawInStock / tank.strawCapacity : 0;
  return ratio < SEMEN_REFILL_THRESHOLD;
}

export function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, value));
}

/** Fallback fill when the server did not send `fillPct` (never NaN, never out of 0..100). */
export function volumePercent(current: number, capacity: number): number {
  if (capacity <= 0) return 0;
  return clampPercent((current / capacity) * 100);
}

/* ------------------------------------------------------------------ detail sheets */

export interface DetailLine {
  label: string;
  value: string;
}

export interface SheetContent {
  title: string;
  /** Small line under the title (e.g. the category of the item). */
  subtitle: string | null;
  /** Already-translated, already-formatted label/value pairs; the screen builds these where
   * `useFormat` lives, so the model stays pure and node-testable. */
  lines: DetailLine[];
}

/**
 * A stable id → tint index; exposed so tests pin the rotation rule (same hash as the web feature).
 */
export function tintIndexOf(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return Math.abs(hash) % INVENTORY_ICON_TINTS.length;
}
