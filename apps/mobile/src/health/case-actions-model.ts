/**
 * Case actions (T4-S2): log treatment, health update, close case. Pure logic, no React Native (node --test).
 * Request bodies mirror `LogTreatmentDto`, `CreateHealthUpdateDto`, `CloseHealthCaseDto` and `MortalityDto`.
 * The farm's cash account is resolved by the server, so `financialAccountId` is never sent.
 */
import { parseDecimalInput } from '../components/forms/decimal-input.ts';
import type { MessageKey } from '../i18n/messages.ts';

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === 'object' ? (v as Raw) : {});
const rows = (v: unknown): unknown[] => (Array.isArray(v) ? v : Array.isArray(obj(v).items) ? (obj(v).items as unknown[]) : []);
const text = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
/** Prisma decimals arrive as strings. */
const number = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? n : null;
};

export interface Unit {
  id: string;
  name: string;
  symbol: string;
  dimension: string;
  conversionToBase: number | null;
}

export interface Medicine {
  id: string;
  name: string;
  unitId: string | null;
  unitSymbol: string;
  stock: number | null;
}

export function parseUnits(data: unknown): Unit[] {
  return rows(data).flatMap((raw) => {
    const r = obj(raw);
    const id = text(r.id);
    const symbol = text(r.symbol);
    if (!id || !symbol) return [];
    return [{ id, symbol, name: text(r.name) ?? symbol, dimension: text(r.dimension) ?? '', conversionToBase: number(r.conversionToBase) }];
  });
}

export function parseMedicines(data: unknown): Medicine[] {
  return rows(data).flatMap((raw) => {
    const r = obj(raw);
    const id = text(r.id);
    const name = text(r.name);
    if (!id || !name) return [];
    const unit = obj(r.unit);
    return [{ id, name, unitId: text(unit.id), unitSymbol: text(unit.symbol) ?? '', stock: number(r.currentStock) }];
  });
}

/** Units the server can convert into the medicine's stock unit (same rule as the web). */
export function compatibleUnits(units: readonly Unit[], stockUnitId: string | null): Unit[] {
  const stock = units.find((u) => u.id === stockUnitId);
  if (!stock) return [];
  return units.filter(
    (u) =>
      u.id === stock.id ||
      (stock.dimension !== 'COUNT' && u.dimension === stock.dimension && u.conversionToBase != null && stock.conversionToBase != null),
  );
}

export const ROUTES = ['IM', 'IV', 'SC', 'ORAL'] as const;
export type Route = (typeof ROUTES)[number];
export const ROUTE_KEYS: Record<Route, MessageKey> = {
  IM: 'health.route.im',
  IV: 'health.route.iv',
  SC: 'health.route.sc',
  ORAL: 'health.route.oral',
};

export const MAX_TREATMENT_LINES = 10;

export interface TreatmentLine {
  key: string;
  /** `true` = the name is typed by hand: no stock is taken and no medicine cost is posted. */
  manual: boolean;
  medicine: Medicine | null;
  name: string;
  dose: string;
  unitId: string;
  /** Used when the unit list cannot be read (no inventory access): the unit is typed. */
  unitText: string;
  route: Route;
}

export function newLine(key: string, manual: boolean, route: Route = 'IM'): TreatmentLine {
  return { key, manual, medicine: null, name: '', dose: '', unitId: '', unitText: '', route };
}

export function readAmount(value: string, decimals: number): number | null {
  const parsed = parseDecimalInput(value, { decimals });
  return parsed.value;
}

export function lineProblem(line: TreatmentLine, hasUnits: boolean): MessageKey | null {
  if (line.manual && !line.name.trim()) return 'health.treat.error.name';
  if (!line.manual && !line.medicine) return 'health.treat.error.medicine';
  if (!((readAmount(line.dose, 3) ?? 0) > 0)) return 'health.treat.error.dose';
  if (hasUnits ? !line.unitId : !line.unitText.trim()) return 'health.treat.error.unit';
  return null;
}

/** The vet fee: empty and zero send nothing; anything unreadable blocks the save. */
export function readFee(value: string): { ok: boolean; amount: number | null } {
  const parsed = parseDecimalInput(value, { decimals: 2 });
  if (parsed.kind === 'empty') return { ok: true, amount: null };
  if (parsed.value === null) return { ok: false, amount: null };
  return { ok: true, amount: parsed.value > 0 ? parsed.value : null };
}

export function treatmentBody(line: TreatmentLine, units: readonly Unit[], vetCost: number | null) {
  const unit = units.find((u) => u.id === line.unitId);
  return {
    ...(line.manual || !line.medicine
      ? { outsideInventory: true, medicineName: line.name.trim() }
      : { medicineId: line.medicine.id, medicineName: line.medicine.name }),
    route: line.route,
    doseAmount: readAmount(line.dose, 3) ?? 0,
    ...(unit ? { doseUnit: unit.symbol, doseUnitId: unit.id } : { doseUnit: line.unitText.trim() }),
    ...(vetCost !== null ? { vetCost } : {}),
  };
}

export const PROGRESS = ['IMPROVING', 'STABLE', 'WORSENING'] as const;
export type Progress = (typeof PROGRESS)[number];
export const APPETITES = ['NORMAL', 'REDUCED', 'NONE', 'HIGH'] as const;
export type Appetite = (typeof APPETITES)[number];
export const APPEARANCES = ['BRIGHT', 'DULL', 'DEPRESSED', 'WEAK'] as const;
export type Appearance = (typeof APPEARANCES)[number];

export const APPETITE_KEYS: Record<Appetite, MessageKey> = {
  NORMAL: 'health.appetite.normal',
  REDUCED: 'health.appetite.reduced',
  NONE: 'health.appetite.none',
  HIGH: 'health.appetite.high',
};
export const APPEARANCE_KEYS: Record<Appearance, MessageKey> = {
  BRIGHT: 'health.appearance.bright',
  DULL: 'health.appearance.dull',
  DEPRESSED: 'health.appearance.depressed',
  WEAK: 'health.appearance.weak',
};

export interface UpdateForm {
  progress: Progress;
  symptoms: readonly string[];
  temperature: number;
  appetite: Appetite | null;
  appearance: Appearance | null;
  observation: string;
}

export function updateBody(form: UpdateForm) {
  const observation = form.observation.trim();
  return {
    clinicalProgress: form.progress,
    // Always sent: it replaces the case's symptoms, so the form starts from the current ones.
    symptoms: [...form.symptoms],
    temperature: form.temperature,
    ...(form.appetite ? { appetite: form.appetite } : {}),
    ...(form.appearance ? { appearance: form.appearance } : {}),
    ...(observation ? { observation } : {}),
  };
}

/** Stored as the web stores them: the English words; only the label is translated. */
export const DEATH_CAUSES: readonly { value: string; labelKey: MessageKey }[] = [
  { value: 'Disease complication', labelKey: 'health.close.cause.disease' },
  { value: 'Injury/accident', labelKey: 'health.close.cause.injury' },
  { value: 'Calving complication', labelKey: 'health.close.cause.calving' },
  { value: 'Old age', labelKey: 'health.close.cause.oldAge' },
  { value: 'Unknown', labelKey: 'health.close.cause.unknown' },
  { value: 'Other', labelKey: 'health.close.cause.other' },
];

export const DISPOSAL_METHODS: readonly { value: string; labelKey: MessageKey }[] = [
  { value: 'Burial', labelKey: 'health.close.disposal.burial' },
  { value: 'Incineration', labelKey: 'health.close.disposal.incineration' },
  { value: 'Rendering', labelKey: 'health.close.disposal.rendering' },
  { value: 'Composting', labelKey: 'health.close.disposal.composting' },
  { value: 'Other', labelKey: 'health.close.disposal.other' },
];

export interface MortalityForm {
  cause: string;
  vetSignOff: string;
  symptoms: readonly string[];
  postMortem: boolean;
  disposalMethod: string | null;
  disposalCost: number | null;
  disposalLocation: string;
  notes: string;
}

export function mortalityBody(form: MortalityForm, now: number) {
  const optional = (key: string, value: string | null) => (value?.trim() ? { [key]: value.trim() } : {});
  return {
    deathDate: new Date(now).toISOString(),
    primaryCauseOfDeath: form.cause,
    postMortemPerformed: form.postMortem,
    symptoms: [...form.symptoms],
    additionalNotes: form.notes.trim(),
    ...optional('vetSignOff', form.vetSignOff),
    ...optional('disposalMethod', form.disposalMethod),
    ...optional('disposalLocation', form.disposalLocation),
    ...(form.disposalCost !== null ? { disposalCost: form.disposalCost } : {}),
  };
}
