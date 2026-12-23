/**
 * Feed + Equipment write-flow models (T-20261207-galib-05, reworked for ADR-026 in T-20261219-galib-03). Pure,
 * node-tested; mirrors `medicine-write-model.ts` and reuses its unit parser + error mapper.
 *
 * Payloads mirror `CreateFeedItemDto` / `UpdateFeedItemDto` / `CreateEquipmentDto` / `UpdateEquipmentDto`
 * EXACTLY: the whitelist pipe rejects anything else. No farmId, ever.
 *
 * Feed (ADR-026): Inventory is the only source of feed items. A new item needs the COMPLETE nutrition profile
 * (DM, CP, ME required; the rest optional, null = not measured, never 0) and may carry a reference price. An
 * OPENING STOCK is optional and OFF by default: the default creates a zero-stock item (no lot is made unless the
 * quantity is above 0). Editing nutrition is a separate action (`buildNutritionPatch`) that appends a profile.
 * Manual adjust-stock: feed = DISTRIBUTION | ADJUSTMENT | CORRECTION, equipment = ADJUSTMENT | DISPOSED |
 * CORRECTION (PURCHASE / SALE are rejected over HTTP).
 */
import type { MessageKey } from '../i18n/messages.ts';
import {
  dateOnly,
  medicineErrorMessage,
  toUnitOptions,
  type UnitOption,
} from './medicine-write-model.ts';
import { NUTRIENT_KEYS, type EquipmentRow, type FeedNutrition, type FeedRow, type NutrientKey } from './inventory-model.ts';

export { dateOnly, toUnitOptions, medicineErrorMessage };
export type { UnitOption };

/* ------------------------------------------------------------------ enums */

export const FEED_CLASS_VALUES = ['FORAGE', 'CONCENTRATE', 'MINERAL', 'VITAMIN', 'ADDITIVE', 'OTHER'] as const;
export const FEED_SUBTYPE_VALUES = [
  'GREEN_FODDER',
  'ROUGHAGE',
  'SILAGE',
  'HAY',
  'STRAW',
  'GRAIN',
  'OILCAKE',
  'BY_PRODUCT',
  'COMPOUND_PELLET',
  'PREMIX',
  'SUPPLEMENT',
  'OTHER',
] as const;
export const EQUIPMENT_TYPE_VALUES = ['EQUIPMENT', 'MACHINERY', 'TOOL', 'SUPPLY', 'OTHER'] as const;

/* ------------------------------------------------------------------ feed form */

/** Required nutrients (the short block); the other ten live behind "More nutrients". */
export const REQUIRED_NUTRIENTS = ['dmPct', 'cpPct', 'meMjPerKgDm'] as const satisfies readonly NutrientKey[];
export const OPTIONAL_NUTRIENTS = NUTRIENT_KEYS.filter(
  (k) => !(REQUIRED_NUTRIENTS as readonly string[]).includes(k),
) as NutrientKey[];

export const EMPTY_NUTRITION: FeedNutrition = Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, null])) as FeedNutrition;

export interface FeedFormValues {
  name: string;
  feedClass: string;
  feedSubType: string;
  unitId: string;
  kgPerUnit: number | null;
  lowStockThreshold: number | null;
  moisturePct: number | null;
  supplier: string;
  notes: string;
  /** Complete nutrition profile; null = not measured. */
  nutrition: FeedNutrition;
  /** Reference price, Tk per item unit. */
  defaultCostPerUnit: number | null;
  /** Opening stock block: OFF by default, so the default creates a zero-stock item. */
  openingStock: boolean;
  openingQuantity: number | null;
  openingCostPerUnit: number | null;
  purchaseDate: string;
  batchCode: string;
}

export const EMPTY_FEED_FORM: FeedFormValues = {
  name: '',
  feedClass: '',
  feedSubType: '',
  unitId: '',
  kgPerUnit: null,
  lowStockThreshold: null,
  moisturePct: null,
  supplier: '',
  notes: '',
  nutrition: EMPTY_NUTRITION,
  defaultCostPerUnit: null,
  openingStock: false,
  openingQuantity: null,
  openingCostPerUnit: null,
  purchaseDate: '',
  batchCode: '',
};

export type FeedFieldError =
  | 'name'
  | 'feedClass'
  | 'unitId'
  | 'kgPerUnit'
  | 'lowStockThreshold'
  | 'moisturePct'
  | 'defaultCostPerUnit'
  | 'openingQuantity'
  | 'openingCostPerUnit'
  | 'purchaseDate'
  | NutrientKey;

export type FeedErrors = Partial<Record<FeedFieldError, string>>;

type Translate = (key: MessageKey) => string;

/** Nutrition gate: DM, CP, ME required; every typed nutrient within 0..100 (the API range). */
export function validateNutrition(n: FeedNutrition, t: Translate): FeedErrors {
  const errors: FeedErrors = {};
  for (const key of NUTRIENT_KEYS) {
    const v = n[key];
    if (v === null) {
      if ((REQUIRED_NUTRIENTS as readonly string[]).includes(key)) errors[key] = t('inventory.form.required');
    } else if (v < 0 || v > 100) errors[key] = t('inventory.form.percentRange');
  }
  return errors;
}

/**
 * Client gate mirroring the server rules. Opening stock is only checked while its switch is on; with it off the
 * item is created at zero stock. `t` injected for node-testability.
 */
export function validateFeedForm(v: FeedFormValues, t: Translate): FeedErrors {
  const errors: FeedErrors = {};
  if (!v.name.trim()) errors.name = t('inventory.form.required');
  if (!v.feedClass) errors.feedClass = t('inventory.form.required');
  if (!v.unitId) errors.unitId = t('inventory.form.required');
  Object.assign(errors, validateNutrition(v.nutrition, t));
  if (v.kgPerUnit !== null && v.kgPerUnit < 0) errors.kgPerUnit = t('inventory.form.nonNegative');
  if (v.lowStockThreshold !== null && v.lowStockThreshold < 0) errors.lowStockThreshold = t('inventory.form.nonNegative');
  if (v.moisturePct !== null && (v.moisturePct < 0 || v.moisturePct > 100)) errors.moisturePct = t('inventory.form.percentRange');
  if (v.defaultCostPerUnit !== null && v.defaultCostPerUnit < 0) errors.defaultCostPerUnit = t('inventory.form.nonNegative');
  if (v.openingStock) {
    if (v.openingQuantity === null) errors.openingQuantity = t('inventory.form.required');
    else if (v.openingQuantity <= 0) errors.openingQuantity = t('inventory.form.positive');
    if (v.openingCostPerUnit === null) errors.openingCostPerUnit = t('inventory.form.required');
    else if (v.openingCostPerUnit < 0) errors.openingCostPerUnit = t('inventory.form.nonNegative');
    if (!v.purchaseDate) errors.purchaseDate = t('inventory.form.required');
  }
  return errors;
}

/** `nutrition` body: the three required values always, every optional one only when measured (never a 0 stand-in). */
export function buildNutritionBody(n: FeedNutrition): Record<string, number> {
  const body: Record<string, number> = {};
  for (const key of NUTRIENT_KEYS) {
    const v = n[key];
    if (v !== null) body[key] = v;
  }
  return body;
}

/** Create body (CreateFeedItemDto). Lot fields are sent only when the opening-stock switch is on. */
export function buildFeedCreatePayload(v: FeedFormValues): Record<string, unknown> {
  const body: Record<string, unknown> = {
    name: v.name.trim(),
    feedClass: v.feedClass,
    unitId: v.unitId,
    nutrition: buildNutritionBody(v.nutrition),
  };
  if (v.feedSubType) body.feedSubType = v.feedSubType;
  if (v.kgPerUnit !== null) body.kgPerUnit = v.kgPerUnit;
  if (v.lowStockThreshold !== null) body.lowStockThreshold = v.lowStockThreshold;
  if (v.moisturePct !== null) body.moisturePct = v.moisturePct;
  if (v.defaultCostPerUnit !== null) body.defaultCostPerUnit = v.defaultCostPerUnit;
  const supplier = v.supplier.trim();
  if (supplier) body.supplier = supplier;
  const notes = v.notes.trim();
  if (notes) body.notes = notes;
  if (v.openingStock && v.openingQuantity !== null && v.openingQuantity > 0) {
    body.initialStock = v.openingQuantity;
    if (v.openingCostPerUnit !== null) body.costPerUnit = v.openingCostPerUnit;
    if (v.purchaseDate) body.purchaseDate = v.purchaseDate;
    const batchCode = v.batchCode.trim();
    if (batchCode) body.batchCode = batchCode;
  }
  return body;
}

/** Details-only update (UpdateFeedItemDto): no nutrition (own action), no stock (Adjust stock owns it). */
export function buildFeedUpdatePayload(v: FeedFormValues): Record<string, unknown> {
  const body: Record<string, unknown> = {
    name: v.name.trim(),
    feedClass: v.feedClass,
    unitId: v.unitId,
  };
  const supplier = v.supplier.trim();
  if (supplier) body.supplier = supplier;
  const notes = v.notes.trim();
  if (notes) body.notes = notes;
  if (v.feedSubType) body.feedSubType = v.feedSubType;
  if (v.kgPerUnit !== null) body.kgPerUnit = v.kgPerUnit;
  if (v.lowStockThreshold !== null) body.lowStockThreshold = v.lowStockThreshold;
  if (v.moisturePct !== null) body.moisturePct = v.moisturePct;
  if (v.defaultCostPerUnit !== null) body.defaultCostPerUnit = v.defaultCostPerUnit;
  return body;
}

/** "Edit nutrition" action: PATCH body with the complete profile (the server appends a profile and repoints the item). */
export function buildNutritionPatch(n: FeedNutrition): Record<string, unknown> {
  return { nutrition: buildNutritionBody(n) };
}

export function feedFormFromRow(row: FeedRow): FeedFormValues {
  return {
    ...EMPTY_FEED_FORM,
    name: row.name,
    feedClass: row.feedClass,
    feedSubType: row.feedSubType ?? '',
    unitId: row.unitId ?? '',
    kgPerUnit: row.kgPerUnit,
    lowStockThreshold: row.lowStockThreshold,
    moisturePct: row.moisturePct,
    defaultCostPerUnit: row.defaultCostPerUnit,
    supplier: row.supplier ?? '',
    notes: row.notes ?? '',
    nutrition: row.nutrition ?? EMPTY_NUTRITION,
  };
}

/* ------------------------------------------------------------------ equipment form */

export interface EquipmentFormValues {
  name: string;
  assetId: string;
  type: string;
  unitId: string;
  currentStock: number | null;
  costPerUnit: number | null;
  lowStockThreshold: number | null;
  purchaseDate: string;
  notes: string;
}

export const EMPTY_EQUIPMENT_FORM: EquipmentFormValues = {
  name: '',
  assetId: '',
  type: '',
  unitId: '',
  currentStock: null,
  costPerUnit: null,
  lowStockThreshold: null,
  purchaseDate: '',
  notes: '',
};

export type EquipmentFieldError =
  | 'name'
  | 'unitId'
  | 'currentStock'
  | 'costPerUnit'
  | 'purchaseDate'
  | 'lowStockThreshold';

export type EquipmentErrors = Partial<Record<EquipmentFieldError, string>>;

export function validateEquipmentForm(
  v: EquipmentFormValues,
  t: (key: MessageKey) => string,
): EquipmentErrors {
  const errors: EquipmentErrors = {};
  if (!v.name.trim()) errors.name = t('inventory.form.required');
  if (v.currentStock === null) errors.currentStock = t('inventory.form.required');
  else if (v.currentStock < 0) errors.currentStock = t('inventory.form.nonNegative');
  if (v.costPerUnit === null) errors.costPerUnit = t('inventory.form.required');
  else if (v.costPerUnit < 0) errors.costPerUnit = t('inventory.form.nonNegative');
  if (!v.purchaseDate) errors.purchaseDate = t('inventory.form.required');
  if (v.lowStockThreshold !== null && v.lowStockThreshold < 0) errors.lowStockThreshold = t('inventory.form.nonNegative');
  return errors;
}

/** Create/update share the field set on the equipment DTOs. */
export function buildEquipmentPayload(v: EquipmentFormValues): Record<string, unknown> {
  const body: Record<string, unknown> = {
    name: v.name.trim(),
    currentStock: v.currentStock ?? 0,
    costPerUnit: v.costPerUnit ?? 0,
    purchaseDate: v.purchaseDate,
  };
  const assetId = v.assetId.trim();
  if (assetId) body.assetId = assetId;
  if (v.type) body.type = v.type;
  if (v.unitId) body.unitId = v.unitId;
  if (v.lowStockThreshold !== null) body.lowStockThreshold = v.lowStockThreshold;
  const notes = v.notes.trim();
  if (notes) body.notes = notes;
  return body;
}

export function equipmentFormFromRow(row: EquipmentRow): EquipmentFormValues {
  return {
    ...EMPTY_EQUIPMENT_FORM,
    name: row.name,
    assetId: row.assetId ?? '',
    type: row.type,
    unitId: row.unitId ?? '',
    currentStock: row.currentStock,
    costPerUnit: row.costPerUnit,
    lowStockThreshold: row.lowStockThreshold,
    purchaseDate: dateOnly(row.purchaseDate),
    notes: row.notes ?? '',
  };
}

/* ------------------------------------------------------------------ manual adjust (galib-02) */

/**
 * The MANUAL adjust reasons per category — `PURCHASE` and `SALE` are rejected over HTTP by
 * `@IsIn` on the API DTOs (purchases post to Finance through /purchasing/purchases; sales are
 * written by `SellInventoryUseCase` with its own saleLineId). `DISTRIBUTION` stays offered for
 * feed, mirroring how the medicine sheet offers `TREATMENT` for the health flow's reason.
 */
export const FEED_ADJUST_REASON_VALUES = ['DISTRIBUTION', 'ADJUSTMENT', 'CORRECTION'] as const;
export const EQUIPMENT_ADJUST_REASON_VALUES = ['ADJUSTMENT', 'DISPOSED', 'CORRECTION'] as const;

export type FeedAdjustReason = (typeof FEED_ADJUST_REASON_VALUES)[number];
export type EquipmentAdjustReason = (typeof EQUIPMENT_ADJUST_REASON_VALUES)[number];

/** Reuses the medicine sheet's generic adjustment/correction copy where the meaning matches. */
export const FEED_ADJUST_REASON_KEYS: Record<FeedAdjustReason, MessageKey> = {
  DISTRIBUTION: 'inventory.adjust.reason.distribution',
  ADJUSTMENT: 'inventory.adjust.reason.adjustment',
  CORRECTION: 'inventory.adjust.reason.correction',
};

export const EQUIPMENT_ADJUST_REASON_KEYS: Record<EquipmentAdjustReason, MessageKey> = {
  ADJUSTMENT: 'inventory.adjust.reason.adjustment',
  DISPOSED: 'inventory.adjust.reason.disposed',
  CORRECTION: 'inventory.adjust.reason.correction',
};

/** Category-shaped adjust target: exactly the fields the sheet needs from any list row. */
export interface AdjustStockTarget {
  id: string;
  currentStock: number;
  unitSymbol: string | null;
}

export type AdjustCategory = 'medicine' | 'feed' | 'equipment';

/** The per-category `POST .../:id/adjust-stock` path (medicine has had it since galib-04). */
export function adjustStockEndpoint(category: AdjustCategory, id: string): string {
  if (category === 'feed') return `/inventory/feed-items/${id}/adjust-stock`;
  if (category === 'equipment') return `/inventory/equipment/${id}/adjust-stock`;
  return `/inventory/medicines/${id}/adjust-stock`;
}
