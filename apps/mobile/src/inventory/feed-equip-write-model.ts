/**
 * Feed + Equipment write-flow models (T-20261207-galib-05). Pure, node-tested; mirrors
 * `medicine-write-model.ts` and reuses its unit parser + error mapper.
 *
 * Payloads mirror `CreateFeedItemDto` / `UpdateFeedItemDto` / `CreateEquipmentDto` /
 * `UpdateEquipmentDto` EXACTLY (apps/api .../dto/create-feed-item.dto.ts, create-equipment.dto.ts
 * and the update twins — read 2026-12-07): the whitelist pipe rejects anything else
 * (milk-tanks lesson). No farmId, ever.
 *
 * Manual adjust-stock (T-20261208-galib-02): `POST .../:id/adjust-stock` exists for BOTH
 * categories now (exposing the in-process adjustStock engines; feed-item.controller.ts /
 * equipment.controller.ts). The sheets offer the MANUAL reasons only — `PURCHASE` and `SALE` are
 * rejected over HTTP by `@IsIn` on the DTOs (purchases post to Finance, sales are written by the
 * sale flow): feed = DISTRIBUTION | ADJUSTMENT | CORRECTION, equipment = ADJUSTMENT | DISPOSED |
 * CORRECTION. `batchId` is not offered (a negative adjustment draws FIFO across lots server-side
 * and a positive one credits the newest lot — feed-item.service adjustStock).
 * One more API fact this module encodes (verified in source + live, see claim): `POST
 * /inventory/feed-items` is REJECTED (BadRequest) unless a nutrition profile is typed OR a
 * catalogue `ingredientId` is linked (nutrition then copies once from it)
 * (feed-item.service.ts). The mobile form therefore REQUIRES an ingredient selection and never
 * sends `nutrition` — the picker is the single nutrition source on mobile.
 */
import type { MessageKey } from '../i18n/messages.ts';
import {
  dateOnly,
  medicineErrorMessage,
  toUnitOptions,
  type UnitOption,
} from './medicine-write-model.ts';
import type { EquipmentRow, FeedRow } from './inventory-model.ts';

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

export interface FeedFormValues {
  name: string;
  feedClass: string;
  feedSubType: string;
  ingredientId: string;
  unitId: string;
  currentStock: number | null;
  costPerUnit: number | null;
  purchaseDate: string;
  batchCode: string;
  kgPerUnit: number | null;
  lowStockThreshold: number | null;
  moisturePct: number | null;
  supplier: string;
  notes: string;
}

export const EMPTY_FEED_FORM: FeedFormValues = {
  name: '',
  feedClass: '',
  feedSubType: '',
  ingredientId: '',
  unitId: '',
  currentStock: null,
  costPerUnit: null,
  purchaseDate: '',
  batchCode: '',
  kgPerUnit: null,
  lowStockThreshold: null,
  moisturePct: null,
  supplier: '',
  notes: '',
};

export type FeedFieldError =
  | 'name'
  | 'feedClass'
  | 'ingredientId'
  | 'unitId'
  | 'currentStock'
  | 'costPerUnit'
  | 'purchaseDate'
  | 'kgPerUnit'
  | 'lowStockThreshold'
  | 'moisturePct';

export type FeedErrors = Partial<Record<FeedFieldError, string>>;

/**
 * Client gate mirroring the server rules: required fields, numbers >= 0 (moisture <= 100), and
 * the ingredient link (the service would 400 without nutrition). `t` injected for node-testability.
 */
export function validateFeedForm(v: FeedFormValues, t: (key: MessageKey) => string): FeedErrors {
  const errors: FeedErrors = {};
  if (!v.name.trim()) errors.name = t('inventory.form.required');
  if (!v.feedClass) errors.feedClass = t('inventory.form.required');
  if (!v.ingredientId) errors.ingredientId = t('inventory.form.ingredientRequired');
  if (!v.unitId) errors.unitId = t('inventory.form.required');
  if (v.currentStock === null) errors.currentStock = t('inventory.form.required');
  else if (v.currentStock < 0) errors.currentStock = t('inventory.form.nonNegative');
  if (v.costPerUnit === null) errors.costPerUnit = t('inventory.form.required');
  else if (v.costPerUnit < 0) errors.costPerUnit = t('inventory.form.nonNegative');
  if (!v.purchaseDate) errors.purchaseDate = t('inventory.form.required');
  if (v.kgPerUnit !== null && v.kgPerUnit < 0) errors.kgPerUnit = t('inventory.form.nonNegative');
  if (v.lowStockThreshold !== null && v.lowStockThreshold < 0) errors.lowStockThreshold = t('inventory.form.nonNegative');
  if (v.moisturePct !== null && (v.moisturePct < 0 || v.moisturePct > 100)) errors.moisturePct = t('inventory.form.percentRange');
  return errors;
}

/** Create body: only declared fields; `nutrition` deliberately never sent (ingredient copies it). */
export function buildFeedCreatePayload(v: FeedFormValues): Record<string, unknown> {
  const body: Record<string, unknown> = {
    name: v.name.trim(),
    feedClass: v.feedClass,
    ingredientId: v.ingredientId,
    unitId: v.unitId,
    currentStock: v.currentStock ?? 0,
    costPerUnit: v.costPerUnit ?? 0,
    purchaseDate: v.purchaseDate,
  };
  if (v.feedSubType) body.feedSubType = v.feedSubType;
  const batchCode = v.batchCode.trim();
  if (batchCode) body.batchCode = batchCode;
  if (v.kgPerUnit !== null) body.kgPerUnit = v.kgPerUnit;
  if (v.lowStockThreshold !== null) body.lowStockThreshold = v.lowStockThreshold;
  if (v.moisturePct !== null) body.moisturePct = v.moisturePct;
  const supplier = v.supplier.trim();
  if (supplier) body.supplier = supplier;
  const notes = v.notes.trim();
  if (notes) body.notes = notes;
  return body;
}

/** Update body: UpdateFeedItemDto fields (no batchCode/nutrition on that DTO). */
export function buildFeedUpdatePayload(v: FeedFormValues): Record<string, unknown> {
  const body = buildFeedCreatePayload(v);
  delete body.batchCode;
  return body;
}

export function feedFormFromRow(row: FeedRow): FeedFormValues {
  return {
    ...EMPTY_FEED_FORM,
    name: row.name,
    feedClass: row.feedClass,
    feedSubType: row.feedSubType ?? '',
    ingredientId: row.ingredientId ?? '',
    unitId: row.unitId ?? '',
    currentStock: row.currentStock,
    costPerUnit: row.costPerUnit,
    purchaseDate: dateOnly(row.purchaseDate),
    kgPerUnit: row.kgPerUnit,
    lowStockThreshold: row.lowStockThreshold,
    moisturePct: row.moisturePct,
    supplier: row.supplier ?? '',
    notes: row.notes ?? '',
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

/* ------------------------------------------------------------------ catalogue ingredients */

export interface IngredientOption {
  id: string;
  nameEn: string;
  nameBn: string | null;
  feedClass: string;
}

/** `GET /feed/ingredients/paged` rows (snake_case, live-verified) -> picker options. */
export function toIngredientOptions(raw: unknown): IngredientOption[] {
  const rows = Array.isArray(raw) ? raw : [];
  const options: IngredientOption[] = [];
  for (const entry of rows) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    const id = typeof rec.id === 'string' && rec.id !== '' ? rec.id : null;
    const nameEn = typeof rec.name_en === 'string' && rec.name_en !== '' ? rec.name_en : null;
    if (!id || !nameEn) continue;
    options.push({
      id,
      nameEn,
      nameBn: typeof rec.name_bn === 'string' && rec.name_bn !== '' ? rec.name_bn : null,
      feedClass: typeof rec.feed_class === 'string' ? rec.feed_class : '',
    });
  }
  return options;
}

/** Locale-aware label; falls back en -> bn. */
export function ingredientLabel(option: IngredientOption, locale: 'en' | 'bn'): string {
  if (locale === 'bn' && option.nameBn) return option.nameBn;
  return option.nameEn;
}

/** Case-insensitive client-side filter over both names (also matches the server `search`). */
export function filterIngredients(options: readonly IngredientOption[], term: string): IngredientOption[] {
  const q = term.trim().toLowerCase();
  if (!q) return [...options];
  return options.filter(
    (o) => o.nameEn.toLowerCase().includes(q) || (o.nameBn ? o.nameBn.toLowerCase().includes(q) : false),
  );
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
