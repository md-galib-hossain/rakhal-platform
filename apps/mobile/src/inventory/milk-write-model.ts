/**
 * Milk-tank write-flow models (T-20261207-galib-07). Pure, node-tested; mirrors
 * `semen-write-model.ts` / `medicine-write-model.ts` and reuses its error mapper.
 *
 * DTO ground truth (apps/api .../dto/milk-tank.dto.ts + the service, read 2026-12-07):
 *  - CreateMilkTankDto: REQUIRED name (@IsNotEmpty), tankType (MilkTankType), totalCapacityL
 *    (@IsNumber @Min 0). OPTIONAL currentVolumeL (Min 0, CREATE-only seed), fatPct/proteinPct/
 *    snfPct (0-100), smartSensorId (string), targetTempC (number, unbounded on the DTO),
 *    agitationIntervalMin (@IsInt @Min 0). assignedShedId is OUT OF SCOPE (no shed picker).
 *  - UpdateMilkTankDto: the same fields MINUS currentVolumeL — volume changes go through
 *    adjust-volume only, so the edit payload never carries it.
 *  - AdjustMilkTankVolumeDto: REQUIRED delta (signed, service rejects 0), activityType
 *    (MilkTankActivity). OPTIONAL source, notes. `saleLineId` is never an HTTP field here.
 *
 * Activity whitelist: the manual sheet offers COLLECTION | ADJUSTMENT | TRANSFER |
 * CALF_ALLOCATION only. SALE is written by SellMilkUseCase itself (milk-tank.service.ts
 * comment + controller); the sheet must never fabricate a sale.
 *
 * Service rules mirrored client-side (server repeats them as 400):
 *  - resulting volume >= 0 and <= totalCapacityL (adjustVolume, INV-04);
 *  - PATCH totalCapacityL below the CURRENT stored volume is rejected (update()).
 *
 * Online-only writes (ADR-006: milk tanks are not in the outbox whitelist). No farmId, ever —
 * the farm comes from the access token; the whitelist pipe rejects unknown fields.
 */
import type { MessageKey } from '../i18n/messages.ts';
import type { MilkTankRow } from './inventory-model.ts';
import { medicineErrorMessage } from './medicine-write-model.ts';

export { medicineErrorMessage };

/* ------------------------------------------------------------------ enums (prisma order) */

export const MILK_TANK_TYPE_VALUES = ['SELLABLE', 'WITHHOLDING'] as const;
export type MilkTankTypeValue = (typeof MILK_TANK_TYPE_VALUES)[number];

/** Manual adjust activities only — SALE excluded on purpose (system-written by the sale flow). */
export const MILK_ADJUST_ACTIVITY_VALUES = ['COLLECTION', 'ADJUSTMENT', 'TRANSFER', 'CALF_ALLOCATION'] as const;
export type MilkAdjustActivity = (typeof MILK_ADJUST_ACTIVITY_VALUES)[number];

export const MILK_ADJUST_ACTIVITY_KEYS: Record<MilkAdjustActivity, MessageKey> = {
  COLLECTION: 'inventory.milk.adjust.reason.collection',
  ADJUSTMENT: 'inventory.milk.adjust.reason.adjustment',
  TRANSFER: 'inventory.milk.adjust.reason.transfer',
  CALF_ALLOCATION: 'inventory.milk.adjust.reason.calf',
};

/* ------------------------------------------------------------------ create/edit form */

export interface MilkFormValues {
  name: string;
  /** One of MILK_TANK_TYPE_VALUES; '' is invalid (validated). */
  tankType: string;
  totalCapacityL: number | null;
  /** Create-only opening seed; never sent on PATCH. */
  currentVolumeL: number | null;
  fatPct: number | null;
  proteinPct: number | null;
  snfPct: number | null;
  targetTempC: number | null;
  agitationIntervalMin: number | null;
  smartSensorId: string;
}

export const EMPTY_MILK_FORM: MilkFormValues = {
  name: '',
  // Sellable is the overwhelming default on a dairy farm; the chip row shows it selected.
  tankType: 'SELLABLE',
  totalCapacityL: null,
  currentVolumeL: null,
  fatPct: null,
  proteinPct: null,
  snfPct: null,
  targetTempC: null,
  agitationIntervalMin: null,
  smartSensorId: '',
};

export type MilkFieldError =
  | 'name'
  | 'tankType'
  | 'totalCapacityL'
  | 'currentVolumeL'
  | 'fatPct'
  | 'proteinPct'
  | 'snfPct'
  | 'agitationIntervalMin';

export type MilkErrors = Partial<Record<MilkFieldError, string>>;

/** Translate fn narrowed the same way as the other write models (params optional). */
type Translate = (key: MessageKey, params?: { [name: string]: string | number }) => string;

export interface MilkValidateOpts {
  mode?: 'create' | 'edit';
  /**
   * Row's current volume, ALREADY LOCALE-FORMATTED (edit): shrinking capacity under the
   * stored volume 400s server-side (milk-tank.service update()), so the form blocks it.
   */
  existingVolumeText?: string;
  existingVolumeL?: number | null;
}

/**
 * Client gate mirroring the DTO bounds. `t` injected so this stays pure/node-testable;
 * returned strings are already translated.
 */
export function validateMilkForm(
  v: MilkFormValues,
  t: Translate,
  opts: MilkValidateOpts = {},
): MilkErrors {
  const mode = opts.mode ?? 'create';
  const errors: MilkErrors = {};
  if (!v.name.trim()) errors.name = t('inventory.form.required');
  if (!v.tankType) errors.tankType = t('inventory.form.required');
  if (v.totalCapacityL === null) errors.totalCapacityL = t('inventory.form.required');
  else if (v.totalCapacityL < 0) errors.totalCapacityL = t('inventory.form.nonNegative');
  // Seed is create-only; in edit mode the field is hidden and stale values are ignored.
  if (mode === 'create' && v.currentVolumeL !== null && v.currentVolumeL < 0) {
    errors.currentVolumeL = t('inventory.form.nonNegative');
  }
  for (const key of ['fatPct', 'proteinPct', 'snfPct'] as const) {
    const value = v[key];
    if (value !== null && (value < 0 || value > 100)) errors[key] = t('inventory.form.percentRange');
  }
  // targetTempC has no bounds on the DTO (a colder tank may legitimately hold < 0 °C).
  if (v.agitationIntervalMin !== null && v.agitationIntervalMin < 0) {
    errors.agitationIntervalMin = t('inventory.form.nonNegative');
  }
  // Server rule (update()): new capacity below the CURRENT stored volume is a 400.
  const existing = opts.existingVolumeL ?? null;
  if (mode === 'edit' && v.totalCapacityL !== null && existing !== null && v.totalCapacityL < existing) {
    errors.totalCapacityL = t('inventory.milk.form.belowCurrent', {
      value: opts.existingVolumeText ?? String(existing),
    });
  }
  return errors;
}

/** Create body: exact CreateMilkTankDto fields; optionals omitted unless set. */
export function buildMilkCreatePayload(v: MilkFormValues): Record<string, unknown> {
  const body: Record<string, unknown> = {
    name: v.name.trim(),
    tankType: v.tankType,
    totalCapacityL: v.totalCapacityL ?? 0,
  };
  if (v.currentVolumeL !== null) body.currentVolumeL = v.currentVolumeL;
  if (v.fatPct !== null) body.fatPct = v.fatPct;
  if (v.proteinPct !== null) body.proteinPct = v.proteinPct;
  if (v.snfPct !== null) body.snfPct = v.snfPct;
  if (v.targetTempC !== null) body.targetTempC = v.targetTempC;
  if (v.agitationIntervalMin !== null) body.agitationIntervalMin = Math.trunc(v.agitationIntervalMin);
  const smartSensorId = v.smartSensorId.trim();
  if (smartSensorId) body.smartSensorId = smartSensorId;
  return body;
}

/** Edit body: UpdateMilkTankDto fields — currentVolumeL is create-only, never PATCHed. */
export function buildMilkEditPayload(v: MilkFormValues): Record<string, unknown> {
  const body = buildMilkCreatePayload(v);
  delete body.currentVolumeL;
  return body;
}

/**
 * Prefill for edit. currentVolumeL stays null (not editable on PATCH — the seed field is
 * hidden in edit mode). Unset optional values prefill as null and stay omitted, so PATCH
 * never invents nulls for fields the API returned as null.
 */
export function milkFormFromRow(row: MilkTankRow): MilkFormValues {
  return {
    ...EMPTY_MILK_FORM,
    name: row.name,
    tankType: row.tankType,
    totalCapacityL: row.totalCapacityL,
    fatPct: row.fatPct,
    proteinPct: row.proteinPct,
    snfPct: row.snfPct,
    targetTempC: row.targetTempC,
    agitationIntervalMin: row.agitationIntervalMin,
    smartSensorId: row.smartSensorId ?? '',
  };
}

/* ------------------------------------------------------------------ adjust-volume sheet */

export interface MilkAdjustFormValues {
  /** Absolute litres entered by the user (>= 0). */
  amount: number | null;
  /** Explicit direction, never inferred from the typed sign (owner rule: no ambiguity). */
  sign: 1 | -1;
  /** One of MILK_ADJUST_ACTIVITY_VALUES; '' is invalid (validated). */
  activity: string;
  source: string;
  notes: string;
}

export const EMPTY_MILK_ADJUST_FORM: MilkAdjustFormValues = {
  amount: null,
  sign: 1,
  activity: '',
  source: '',
  notes: '',
};

/** Returns message KEYS (the screen formats params); absence means the input is acceptable. */
export function validateMilkAdjustForm(
  v: MilkAdjustFormValues,
  limits: { currentVolumeL: number; totalCapacityL: number },
): {
  amount?: MessageKey;
  activity?: MessageKey;
  negative?: MessageKey;
  overflow?: MessageKey;
} {
  const errors: {
    amount?: MessageKey;
    activity?: MessageKey;
    negative?: MessageKey;
    overflow?: MessageKey;
  } = {};
  if (v.amount === null || v.amount === 0) errors.amount = 'inventory.form.required';
  else if (v.amount < 0) errors.amount = 'inventory.form.nonNegative';
  // Whitelist check — SALE and anything unknown never validate.
  if (!(MILK_ADJUST_ACTIVITY_VALUES as readonly string[]).includes(v.activity)) {
    errors.activity = 'inventory.form.required';
  }
  if (v.amount !== null && v.amount !== 0) {
    const after = limits.currentVolumeL + v.amount * v.sign;
    if (after < 0) errors.negative = 'inventory.adjust.wouldGoNegative';
    else if (v.sign === 1 && after > limits.totalCapacityL) errors.overflow = 'inventory.milk.adjust.wouldOverflow';
  }
  return errors;
}

/** `AdjustMilkTankVolumeDto`: signed delta + whitelisted activity + optional source/notes. */
export function buildMilkAdjustPayload(v: MilkAdjustFormValues): Record<string, unknown> {
  const body: Record<string, unknown> = {
    delta: (v.amount ?? 0) * v.sign,
    activityType: v.activity,
  };
  const source = v.source.trim();
  if (source) body.source = source;
  const notes = v.notes.trim();
  if (notes) body.notes = notes;
  return body;
}

/* ------------------------------------------------------------------ after-preview */

/**
 * Live "after" preview (pure, node-pinned): null until a usable signed delta exists.
 * Rounding to 2 decimals keeps float noise (0.1 + 0.2) out of the preview text.
 */
export function milkVolumeAfter(
  currentVolumeL: number,
  amount: number | null,
  sign: 1 | -1,
): number | null {
  if (amount === null || amount === 0) return null;
  return Math.round((currentVolumeL + amount * sign) * 100) / 100;
}
