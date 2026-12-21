/**
 * Semen write-flow models (T-20261207-galib-06). Pure, node-tested; mirrors feed-equip-write-model.
 *
 * DTO ground truth (apps/api .../dto/semen-tank.dto.ts, semen-batch.dto.ts, read 2026-12-07):
 *  - CreateSemenTankDto: REQUIRED name, strawCapacity (@IsInt @Min(1)); optional modelManufacturer,
 *    numCanisters / numCanes / numGoblets (@IsInt @Min(0)), storageLocation.
 *  - CreateSemenBatchDto: REQUIRED name, strawQuantity (@IsInt @Min(0)), costPerUnit (@IsNumber
 *    @Min(0) — RAKHAL-330: every AI-cost event needs a cost basis); optional batchCode, bullId,
 *    breed, strawColor, initialVitalityPct (@Min(0) @Max(100)), lowStrawThreshold, semenType,
 *    targetSex, fatherId, motherId, tankId (nullable), canister, cane, goblet, notes.
 *  - Enums from apps/api/prisma/schemas/reproduction.enums.prisma: SemenType = CONVENTIONAL,
 *    SEX_SORTED; TargetSex = FEMALE, MALE.
 *
 * Bull / dam / sire links (bullId, fatherId, motherId) are NOT managed by the mobile batch form —
 * they need the animal picker (cattle workspace) and PATCH omits them, so existing values survive.
 * `numCanes` is create-only in practice: SemenTankResponseDto does not echo it, so the edit form
 * leaves it untouched unless the user types a value (documented in the claim).
 *
 * Unassignment rule for `tankId`: class-validator @IsOptional accepts null, so a batch edit that
 * moves to "No tank" sends tankId: null (omit would KEEP the old tank); create with no tank omits.
 */
import type { MessageKey } from '../i18n/messages.ts';
import type { SemenBatchRow, SemenTankRow } from './inventory-model.ts';
import { slotInDeclaredRange } from './semen-storage.ts';
import { medicineErrorMessage } from './medicine-write-model.ts';

export { medicineErrorMessage };

export const SEMEN_TYPE_VALUES = ['CONVENTIONAL', 'SEX_SORTED'] as const;
export const TARGET_SEX_VALUES = ['FEMALE', 'MALE'] as const;
/** The batch form's "No tank" option value (empty string; mapped to omit/null per mode). */
export const NO_TANK = '';

/* ------------------------------------------------------------------ tank */

export interface TankFormValues {
  name: string;
  strawCapacity: number | null;
  modelManufacturer: string;
  storageLocation: string;
  numCanisters: number | null;
  numCanes: number | null;
  numGoblets: number | null;
}

export const EMPTY_TANK_FORM: TankFormValues = {
  name: '',
  strawCapacity: null,
  modelManufacturer: '',
  storageLocation: '',
  numCanisters: null,
  numCanes: null,
  numGoblets: null,
};

export type TankFieldError = 'name' | 'strawCapacity' | 'numCanisters' | 'numCanes' | 'numGoblets';
export type TankErrors = Partial<Record<TankFieldError, string>>;

export function validateTankForm(v: TankFormValues, t: (key: MessageKey) => string): TankErrors {
  const errors: TankErrors = {};
  if (!v.name.trim()) errors.name = t('inventory.form.required');
  if (v.strawCapacity === null) errors.strawCapacity = t('inventory.form.required');
  else if (v.strawCapacity < 1) errors.strawCapacity = t('inventory.semen.form.capacityMin1');
  for (const key of ['numCanisters', 'numCanes', 'numGoblets'] as const) {
    if (v[key] !== null && v[key] < 0) errors[key] = t('inventory.form.nonNegative');
  }
  return errors;
}

export function buildTankPayload(v: TankFormValues): Record<string, unknown> {
  const body: Record<string, unknown> = {
    name: v.name.trim(),
    strawCapacity: Math.trunc(v.strawCapacity ?? 1),
  };
  const modelManufacturer = v.modelManufacturer.trim();
  if (modelManufacturer) body.modelManufacturer = modelManufacturer;
  const storageLocation = v.storageLocation.trim();
  if (storageLocation) body.storageLocation = storageLocation;
  if (v.numCanisters !== null) body.numCanisters = Math.trunc(v.numCanisters);
  if (v.numCanes !== null) body.numCanes = Math.trunc(v.numCanes);
  if (v.numGoblets !== null) body.numGoblets = Math.trunc(v.numGoblets);
  return body;
}

export function tankFormFromRow(row: SemenTankRow): TankFormValues {
  return {
    ...EMPTY_TANK_FORM,
    name: row.name,
    strawCapacity: row.strawCapacity,
    modelManufacturer: row.modelManufacturer ?? '',
    storageLocation: row.storageLocation ?? '',
    numCanisters: row.numCanisters,
    // numCanes is not echoed by SemenTankResponseDto: null keeps it untouched on PATCH.
    numCanes: null,
    numGoblets: row.numGoblets,
  };
}

/* ------------------------------------------------------------------ batch */

export interface BatchFormValues {
  name: string;
  strawQuantity: number | null;
  costPerUnit: number | null;
  batchCode: string;
  breed: string;
  strawColor: string;
  initialVitalityPct: number | null;
  lowStrawThreshold: number | null;
  semenType: string;
  targetSex: string;
  tankId: string;
  canister: string;
  goblet: string;
  notes: string;
}

export const EMPTY_BATCH_FORM: BatchFormValues = {
  name: '',
  strawQuantity: null,
  costPerUnit: null,
  batchCode: '',
  breed: '',
  strawColor: '',
  initialVitalityPct: null,
  lowStrawThreshold: null,
  semenType: '',
  targetSex: '',
  tankId: NO_TANK,
  canister: '',
  goblet: '',
  notes: '',
};

export type BatchFieldError =
  | 'name'
  | 'strawQuantity'
  | 'costPerUnit'
  | 'initialVitalityPct'
  | 'lowStrawThreshold';
export type BatchErrors = Partial<Record<BatchFieldError, string>>;

export function validateBatchForm(v: BatchFormValues, t: (key: MessageKey) => string): BatchErrors {
  const errors: BatchErrors = {};
  if (!v.name.trim()) errors.name = t('inventory.form.required');
  if (v.strawQuantity === null) errors.strawQuantity = t('inventory.form.required');
  else if (v.strawQuantity < 0) errors.strawQuantity = t('inventory.form.nonNegative');
  // costPerUnit is REQUIRED by the DTO (RAKHAL-307/330 cost basis) — not optional like medicine.
  if (v.costPerUnit === null) errors.costPerUnit = t('inventory.form.required');
  else if (v.costPerUnit < 0) errors.costPerUnit = t('inventory.form.nonNegative');
  if (v.initialVitalityPct !== null && (v.initialVitalityPct < 0 || v.initialVitalityPct > 100)) {
    errors.initialVitalityPct = t('inventory.form.percentRange');
  }
  if (v.lowStrawThreshold !== null && v.lowStrawThreshold < 0) errors.lowStrawThreshold = t('inventory.form.nonNegative');
  return errors;
}

/**
 * Create/update batch body. `hadTankId` distinguishes "keep unassigned" (omit) from
 * "un-assign on edit" (tankId: null) — omitting on edit would KEEP the old tank.
 */
export function buildBatchPayload(v: BatchFormValues, opts: { hadTankId: string | null } = { hadTankId: null }): Record<string, unknown> {
  const body: Record<string, unknown> = {
    name: v.name.trim(),
    strawQuantity: Math.trunc(v.strawQuantity ?? 0),
    costPerUnit: v.costPerUnit ?? 0,
  };
  const batchCode = v.batchCode.trim();
  if (batchCode) body.batchCode = batchCode;
  const breed = v.breed.trim();
  if (breed) body.breed = breed;
  const strawColor = v.strawColor.trim();
  if (strawColor) body.strawColor = strawColor;
  if (v.initialVitalityPct !== null) body.initialVitalityPct = v.initialVitalityPct;
  if (v.lowStrawThreshold !== null) body.lowStrawThreshold = Math.trunc(v.lowStrawThreshold);
  if (v.semenType) body.semenType = v.semenType;
  if (v.targetSex) body.targetSex = v.targetSex;
  if (v.tankId) body.tankId = v.tankId;
  else if (opts.hadTankId) body.tankId = null;
  const canister = v.canister.trim();
  if (canister) body.canister = canister;
  const goblet = v.goblet.trim();
  if (goblet) body.goblet = goblet;
  const notes = v.notes.trim();
  if (notes) body.notes = notes;
  return body;
}

export function batchFormFromRow(row: SemenBatchRow): BatchFormValues {
  return {
    ...EMPTY_BATCH_FORM,
    name: row.name,
    strawQuantity: row.strawQuantity,
    costPerUnit: row.costPerUnit,
    batchCode: row.batchCode ?? '',
    breed: row.breed ?? '',
    strawColor: row.strawColor ?? '',
    initialVitalityPct: row.initialVitalityPct,
    lowStrawThreshold: row.lowStrawThreshold,
    semenType: row.semenType ?? '',
    targetSex: row.targetSex ?? '',
    tankId: row.tankId ?? NO_TANK,
    canister: row.canister ?? '',
    goblet: row.goblet ?? '',
    notes: row.notes ?? '',
  };
}

/* ------------------------------------------------------------------ tank picker options */

export interface TankPickOption {
  id: string;
  name: string;
  /**
   * The tank's declared slot counts (T-20261208-galib-07) — they drive the batch form's
   * canister/goblet pickers. Optional so older callers that only pass id/name keep compiling;
   * undefined behaves like "not declared" (free-text fallback).
   */
  numCanisters?: number | null;
  numGoblets?: number | null;
}

export function toTankPickOptions(rows: readonly SemenTankRow[]): TankPickOption[] {
  return rows.map((r) => ({ id: r.id, name: r.name, numCanisters: r.numCanisters, numGoblets: r.numGoblets }));
}

/* ------------------------------------------------------- canister/goblet placement fields */

export type PlacementFieldKind = 'C' | 'G';

/**
 * UI state of ONE placement field (canister or goblet) in the batch form (T-20261208-galib-07).
 * - `picker`: the selected tank declares a count AND the stored value is empty or resolves to a
 *   declared slot — render the slot picker; `slot` is the preselected 1-based slot or null.
 * - `text`: render the free-text field. `outsideSlots` true adds a one-line hint (the stored
 *   value does not fit the tank's declared slots — never silently dropped or overwritten).
 * - `noTank` (T-20261208-galib-08): NO tank is selected — the physical model needs the tank
 *   before slots make sense, so the field renders as a locked, disabled-looking select row with
 *   a muted hint ("pick a tank first"), never as free text the user could type any number into.
 */
export type PlacementFieldState =
  | { kind: 'picker'; slot: number | null }
  | { kind: 'text'; outsideSlots: boolean }
  | { kind: 'noTank' };

/**
 * `hasTank` (T-20261208-galib-08) is the form-level "is any tank selected" flag — pass
 * `tankId !== NO_TANK`. Defaults to true so existing two-argument callers keep the pre-08
 * semantics (a missing tank row degrades to the legacy text fallback, not to `noTank`).
 */
export function placementFieldState(rawValue: string, declaredCount: number | null | undefined, hasTank: boolean = true): PlacementFieldState {
  if (!hasTank) return { kind: 'noTank' };
  const declared = declaredCount !== null && declaredCount !== undefined && Number.isFinite(declaredCount) && declaredCount >= 1 ? Math.floor(declaredCount) : null;
  if (declared === null) return { kind: 'text', outsideSlots: false };
  if (!rawValue.trim()) return { kind: 'picker', slot: null };
  const slot = slotInDeclaredRange(rawValue, declared);
  return slot !== null ? { kind: 'picker', slot } : { kind: 'text', outsideSlots: true };
}

/** Canonical stored label for a picked slot ("C2" / "G5") — exactly what `parseSlotNumber` reads. */
export function slotLabel(prefix: PlacementFieldKind, slot: number): string {
  return `${prefix}${slot}`;
}
