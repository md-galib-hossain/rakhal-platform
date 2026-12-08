/**
 * Medicine write-flow models (T-20261207-galib-04). Pure TypeScript, no React Native imports,
 * so `node --test` pins them (same rule as `inventory-model.ts`).
 *
 * Payload shapes mirror `CreateMedicineDto` / `UpdateMedicineDto` / `AdjustStockDto` EXACTLY
 * (apps/api/src/modules/inventory/presentation/dto/*) because the API boots
 * `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })` — one extra field is a 400
 * (the milk-tanks lesson). Dates are ISO-8601 date-only strings (`@IsISO8601()` accepts
 * `YYYY-MM-DD`, stored as UTC midnight). No `farmId` ever: the farm comes from the token.
 *
 * Adjust-stock reasons: `POST .../adjust-stock` rejects PURCHASE via `@IsIn` (purchases go
 * through `/purchasing/purchases`) and SALE is system-written only — the picker offers exactly
 * the four manual reasons.
 */
import type { MessageKey } from '../i18n/messages.ts';
import type { MedicineRow } from './inventory-model.ts';

/* ------------------------------------------------------------------ enums (API order) */

export const MEDICINE_TYPE_VALUES = [
  'LIQUID',
  'POWDER',
  'TABLET',
  'INJECTABLE',
  'BOLUS',
  'OINTMENT',
  'OTHER',
] as const;

export const MEDICINE_CATEGORY_VALUES = [
  'ANTIBIOTIC',
  'ANTIPARASITIC',
  'VACCINE',
  'VITAMIN',
  'MINERAL',
  'HORMONE',
  'ANTI_INFLAMMATORY',
  'ANALGESIC',
  'OTHER',
] as const;

/** The four manual adjust reasons (PURCHASE/SALE excluded — see the header note). */
export const ADJUST_REASON_VALUES = ['TREATMENT', 'ADJUSTMENT', 'EXPIRED_DISPOSED', 'CORRECTION'] as const;
export type AdjustReason = (typeof ADJUST_REASON_VALUES)[number];

export const ADJUST_REASON_KEYS: Record<AdjustReason, MessageKey> = {
  TREATMENT: 'inventory.adjust.reason.treatment',
  ADJUSTMENT: 'inventory.adjust.reason.adjustment',
  EXPIRED_DISPOSED: 'inventory.adjust.reason.expiredDisposed',
  CORRECTION: 'inventory.adjust.reason.correction',
};

/* ------------------------------------------------------------------ form values */

export interface MedicineFormValues {
  name: string;
  type: string;
  category: string;
  unitId: string;
  currentStock: number | null;
  costPerUnit: number | null;
  purchaseDate: string; // YYYY-MM-DD
  expiryDate: string; // YYYY-MM-DD
  lowStockThreshold: number | null;
  milkWithdrawalDays: number | null;
  meatWithdrawalDays: number | null;
  manufacturer: string;
  batchId: string;
  notes: string;
}

export const EMPTY_MEDICINE_FORM: MedicineFormValues = {
  name: '',
  type: '',
  category: '',
  unitId: '',
  currentStock: null,
  costPerUnit: null,
  purchaseDate: '',
  expiryDate: '',
  lowStockThreshold: null,
  milkWithdrawalDays: null,
  meatWithdrawalDays: null,
  manufacturer: '',
  batchId: '',
  notes: '',
};

/** ISO timestamp -> YYYY-MM-DD for prefill (defensive: unparseable becomes empty). */
export function dateOnly(iso: string | null): string {
  if (!iso) return '';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  return iso.slice(0, 10);
}

export function medicineFormFromRow(row: MedicineRow): MedicineFormValues {
  return {
    ...EMPTY_MEDICINE_FORM,
    name: row.name,
    type: row.type,
    category: row.category,
    unitId: row.unitId ?? '',
    currentStock: row.currentStock,
    costPerUnit: row.costPerUnit,
    purchaseDate: dateOnly(row.purchaseDate),
    expiryDate: dateOnly(row.expiryDate),
    lowStockThreshold: row.lowStockThreshold,
    milkWithdrawalDays: row.milkWithdrawalDays,
    meatWithdrawalDays: row.meatWithdrawalDays,
    manufacturer: row.manufacturer ?? '',
    batchId: row.batchId ?? '',
    notes: row.notes ?? '',
  };
}

/* ------------------------------------------------------------------ validation */

export type MedicineFieldError =
  | 'name'
  | 'type'
  | 'category'
  | 'unitId'
  | 'currentStock'
  | 'costPerUnit'
  | 'purchaseDate'
  | 'expiryDate'
  | 'lowStockThreshold'
  | 'milkWithdrawalDays'
  | 'meatWithdrawalDays';

export type MedicineErrors = Partial<Record<MedicineFieldError, string>>;

/**
 * Client-side gate before hitting the API: required fields, numbers >= 0, expiry >= purchase.
 * `t` is injected so this stays pure/node-testable; returned strings are already translated.
 */
export function validateMedicineForm(
  v: MedicineFormValues,
  t: (key: MessageKey) => string,
): MedicineErrors {
  const errors: MedicineErrors = {};
  if (!v.name.trim()) errors.name = t('inventory.form.required');
  if (!v.type) errors.type = t('inventory.form.required');
  if (!v.category) errors.category = t('inventory.form.required');
  if (!v.unitId) errors.unitId = t('inventory.form.required');
  if (v.currentStock === null) errors.currentStock = t('inventory.form.required');
  else if (v.currentStock < 0) errors.currentStock = t('inventory.form.nonNegative');
  if (v.costPerUnit === null) errors.costPerUnit = t('inventory.form.required');
  else if (v.costPerUnit < 0) errors.costPerUnit = t('inventory.form.nonNegative');
  if (!v.purchaseDate) errors.purchaseDate = t('inventory.form.required');
  if (!v.expiryDate) errors.expiryDate = t('inventory.form.required');
  if (v.purchaseDate && v.expiryDate && v.expiryDate < v.purchaseDate) {
    errors.expiryDate = t('inventory.form.expiryBeforePurchase');
  }
  if (v.lowStockThreshold !== null && v.lowStockThreshold < 0) {
    errors.lowStockThreshold = t('inventory.form.nonNegative');
  }
  if (v.milkWithdrawalDays !== null && v.milkWithdrawalDays < 0) {
    errors.milkWithdrawalDays = t('inventory.form.nonNegative');
  }
  if (v.meatWithdrawalDays !== null && v.meatWithdrawalDays < 0) {
    errors.meatWithdrawalDays = t('inventory.form.nonNegative');
  }
  return errors;
}

/* ------------------------------------------------------------------ payloads (whitelist-exact) */

/**
 * Create/update body: ONLY declared DTO fields. Optionals are omitted when blank/null — never
 * sent as empty strings or nulls. `imageUrl` is not managed by the mobile form (photo upload is
 * out of this slice), so it is simply absent.
 */
export function buildMedicinePayload(v: MedicineFormValues): Record<string, unknown> {
  const body: Record<string, unknown> = {
    name: v.name.trim(),
    type: v.type,
    category: v.category,
    unitId: v.unitId,
    currentStock: v.currentStock ?? 0,
    costPerUnit: v.costPerUnit ?? 0,
    purchaseDate: v.purchaseDate,
    expiryDate: v.expiryDate,
  };
  const manufacturer = v.manufacturer.trim();
  if (manufacturer) body.manufacturer = manufacturer;
  const batchId = v.batchId.trim();
  if (batchId) body.batchId = batchId;
  if (v.lowStockThreshold !== null) body.lowStockThreshold = v.lowStockThreshold;
  if (v.milkWithdrawalDays !== null) body.milkWithdrawalDays = Math.trunc(v.milkWithdrawalDays);
  if (v.meatWithdrawalDays !== null) body.meatWithdrawalDays = Math.trunc(v.meatWithdrawalDays);
  const notes = v.notes.trim();
  if (notes) body.notes = notes;
  return body;
}

export interface AdjustFormValues {
  /** Absolute amount entered by the user (>= 0). */
  amount: number | null;
  /** Explicit direction, never inferred from the sign of the input (owner rule: no ambiguity). */
  sign: 1 | -1;
  /** One of the ACTIVE category's MANUAL reasons — the sheet only renders those chips
   * (medicine: `AdjustReason`; feed: DISTRIBUTION|ADJUSTMENT|CORRECTION; equipment:
   * ADJUSTMENT|DISPOSED|CORRECTION), so this stays a plain string. */
  reason: string;
  notes: string;
}

export const EMPTY_ADJUST_FORM: AdjustFormValues = { amount: null, sign: 1, reason: '', notes: '' };

/** Returns a message KEY (screen formats params) or null when the input is acceptable. */
export function validateAdjustForm(
  v: AdjustFormValues,
  currentStock: number,
): { amount?: MessageKey; reason?: MessageKey; negative?: MessageKey } {
  const errors: { amount?: MessageKey; reason?: MessageKey; negative?: MessageKey } = {};
  if (v.amount === null || v.amount === 0) errors.amount = 'inventory.form.required';
  else if (v.amount < 0) errors.amount = 'inventory.form.nonNegative';
  if (!v.reason) errors.reason = 'inventory.form.required';
  if (v.amount !== null && v.amount > 0 && v.sign === -1 && v.amount > currentStock) {
    errors.negative = 'inventory.adjust.wouldGoNegative';
  }
  return errors;
}

/** `AdjustStockDto`: signed adjustment + reason + optional notes. No saleLineId (system-only). */
export function buildAdjustPayload(v: AdjustFormValues): Record<string, unknown> {
  const body: Record<string, unknown> = {
    adjustment: (v.amount ?? 0) * v.sign,
    reason: v.reason,
  };
  const notes = v.notes.trim();
  if (notes) body.notes = notes;
  return body;
}

/* ------------------------------------------------------------------ units picker */

export interface UnitOption {
  id: string;
  name: string;
  symbol: string;
  dimension: string;
}

/**
 * `GET /inventory/units` rows -> picker options (defensive parse). Sorted by dimension asc then
 * symbol asc so WEIGHT/count/volume group predictably (the API merges system+farm rows unsorted).
 */
export function toUnitOptions(raw: unknown): UnitOption[] {
  const rows = Array.isArray(raw) ? raw : [];
  const options: UnitOption[] = [];
  for (const entry of rows) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    const id = typeof rec.id === 'string' && rec.id !== '' ? rec.id : null;
    const symbol = typeof rec.symbol === 'string' && rec.symbol !== '' ? rec.symbol : null;
    if (!id || !symbol) continue;
    options.push({
      id,
      symbol,
      name: typeof rec.name === 'string' ? rec.name : symbol,
      dimension: typeof rec.dimension === 'string' ? rec.dimension : '',
    });
  }
  options.sort((a, b) => a.dimension.localeCompare(b.dimension) || a.symbol.localeCompare(b.symbol));
  return options;
}

/* ------------------------------------------------------------------ error copy */

/**
 * Map a thrown client error to a translated message: 409 -> conflict copy; an ApiError with a
 * server message -> that message; anything else -> the generic failure copy.
 */
export function medicineErrorMessage(
  error: unknown,
  texts: { conflict: string; fallback: string },
): string {
  const status =
    typeof error === 'object' && error !== null && typeof (error as { status?: unknown }).status === 'number'
      ? (error as { status: number }).status
      : 0;
  if (status === 409) return texts.conflict;
  const message = error instanceof Error ? error.message : '';
  return message !== '' ? message : texts.fallback;
}
