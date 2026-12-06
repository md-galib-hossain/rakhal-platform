/**
 * Pure model behind the feed row's event-details dialog (owner feedback 2026-12-06: "cant click on
 * any event to see the details"). Mirrors the mobile app's proven approach in
 * `apps/mobile/src/cattle/workspace/TimelineEventDetailSheet.tsx`: a key → label map, an
 * enum-value → option-group map, unit suffixes on numbers, an internal-key skip list — so the
 * dialog renders only what the feed item already carries and never prints an id or a raw enum key
 * (same rule as `forms/summary.ts`).
 *
 * No React and no i18n imports here: every label comes in through `DetailLabels`, so this is unit
 * testable and the component stays thin.
 */

/** One rendered "label … value" line. */
export interface DetailField {
  key: string;
  label: string;
  value: string;
}

export interface DetailLabels {
  /** `events.fields.<key>` — null when the key has no form label. */
  field: (key: string) => string | null;
  /** `events.hub.detail.fields.<key>` — labels for payload keys that are not form fields. */
  extra: (key: string) => string | null;
  /** `events.options.<group>.<VALUE>` — null when the value has no label there. */
  option: (group: string, value: string) => string | null;
  /** `health.reportSickness.conditionValue.<VALUE>` — null when unknown. */
  condition: (value: string) => string | null;
  /** `events.timeline.type.<TYPE>` — null for an unknown type. */
  type: (type: string) => string | null;
  /** `events.hub.detail.yes` / `.no`. */
  yes: string;
  no: string;
  /** `events.hub.detail.units.*` — plain suffix strings ("kg", "L", "°", "দিন" …). */
  unit: (key: "kg" | "litres" | "degrees" | "days") => string;
  /** `events.hub.detail.value.price` = "৳{amount}". */
  price: (amount: string) => string;
  /** Locale number formatting (integers stay integers). */
  number: (value: number) => string;
  /** Locale date + short time for an ISO instant or `YYYY-MM-DD`. */
  dateTime: (iso: string) => string;
  /** Last-resort readable form of an unknown key ("milkYieldPerDay" → "Milk yield per day"). */
  humanize: (key: string) => string;
}

/** Keys the transport carries that are never user-facing detail (ids, audit stamps, row chrome). */
const SKIP_KEYS = new Set([
  "id",
  "createdAt",
  "updatedAt",
  "deletedAt",
  "eventAt",
  "occurredAt",
  "notes",
  "findings",
  "followUps",
  "followUpIds",
  "title",
  "type",
  "group",
  "status",
  "provenance",
  "payload",
  "detail",
  "data",
  "animal",
  "cattle",
  "createdBy",
  "updatedBy",
  "voidedAt",
  "voidedBy",
]);

/** `cattleId`, `medicineId`, `healthCaseId`, `farm_id`, `…ID` — ids, whatever the naming style. */
export function isInternalKey(key: string): boolean {
  return (
    key === "id" ||
    key.endsWith("Id") ||
    key.endsWith("ID") ||
    key.endsWith("_id") ||
    key.startsWith("_")
  );
}

/** Whether a merged payload key should be left out of the detail rows entirely. */
export function isSkippedKey(key: string): boolean {
  return SKIP_KEYS.has(key) || isInternalKey(key);
}

/** Payload key → `events.fields.<key>` when the two names differ. */
const FIELD_LABEL_ALIASES: Record<string, string> = {
  weight: "weightKg",
  liveWeightKg: "weightKg",
  birthWeightKg: "birthWeight",
  milkYield: "yieldL",
  yieldPerDay: "yieldL",
  dailyYield: "yieldL",
  temp: "temperature",
  calfSex: "calfGender",
  calfTag: "calfTagNumber",
  sire: "sireNameOrCode",
  semenSource: "semenSource",
  dryOffReason: "reason",
  cullReason: "reason",
  moveReason: "reason",
  saleReason: "reason",
  causeOfDeath: "primaryCauseOfDeath",
  withdrawal: "withdrawalDays",
  cost: "vetCost",
  shedName: "shedId",
  groupName: "groupId",
  recordedByName: "recordedBy",
};

/** Label lookup order: alias → own key → `events.hub.detail.fields` → `events.fields` → humanized.
 * The detail namespace wins because a form label is written for the form ("Medicine name (not in
 * inventory)"), while the detail row wants the short reading label ("Medicine"). */
export function detailLabel(key: string, labels: DetailLabels): string {
  const alias = FIELD_LABEL_ALIASES[key];
  for (const candidate of [key, alias]) {
    if (!candidate) continue;
    const fromExtra = labels.extra(candidate);
    if (fromExtra) return fromExtra;
    const fromFields = labels.field(candidate);
    if (fromFields) return fromFields;
  }
  return labels.humanize(key);
}

/** Payload key → `events.options.<group>` when the option group is named differently. */
const OPTION_GROUP_ALIASES: Record<string, string> = {
  detectionMethod: "detectionMethod",
  breedingMethod: "breedingMethod",
  diagnosisMethod: "diagnosisMethod",
  method: "method",
  result: "result",
  calvingEase: "calvingEase",
  calfGender: "calfGender",
  calfSex: "calfGender",
  reason: "reason",
  route: "route",
  severity: "severity",
  paymentMethod: "paymentMethod",
  semenSource: "semenSource",
  semenType: "semenSource",
  dryOffReason: "reason",
  cullReason: "reason",
  moveReason: "reason",
  saleReason: "reason",
};

const KG_KEYS = new Set(["weightKg", "weight", "liveWeightKg", "birthWeight", "birthWeightKg", "weaningWeightKg"]);
const LITRE_KEYS = new Set(["yieldL", "milkL", "milkYield", "yieldPerDay", "dailyYield"]);
const DEGREE_KEYS = new Set(["temperature", "temp"]);
const DAY_KEYS = new Set(["gestationDays", "withdrawalDays", "nextDoseDays", "dryOffDays", "ageInDays", "intervalDays"]);
const PRICE_KEYS = new Set(["price", "cost", "serviceCost", "vetCost", "amount"]);

/** An UPPER_SNAKE value that needs a label rather than printing as-is. */
const ENUM_VALUE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/;
const ISO_DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T/;

/** "MILK_FEVER" → "Milk fever"; already-readable strings come back untouched. */
export function humanizeKey(key: string): string {
  const spaced = key.replace(/_/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").trim();
  if (!spaced) return key;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** A numeric field with its unit: 312 → "312 kg", 2 → "2 days", 38.5 → "38.5°". */
export function unitFor(key: string): "kg" | "litres" | "degrees" | "days" | "price" | null {
  if (KG_KEYS.has(key)) return "kg";
  if (LITRE_KEYS.has(key)) return "litres";
  if (DEGREE_KEYS.has(key)) return "degrees";
  if (DAY_KEYS.has(key)) return "days";
  if (PRICE_KEYS.has(key)) return "price";
  return null;
}

function numberFrom(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "" && !Number.isNaN(Number(value))) {
    return Number(value);
  }
  return null;
}

/**
 * One scalar as display text, or null when there is nothing safe to show.
 * Prisma `Decimal`s arrive as strings, so numbers are accepted in both forms.
 */
export function formatDetailValue(key: string, raw: unknown, labels: DetailLabels): string | null {
  if (raw === null || raw === undefined) return null;

  if (typeof raw === "boolean") return raw ? labels.yes : labels.no;

  const n = numberFrom(raw);
  if (n !== null) {
    const text = labels.number(n);
    const unit = unitFor(key);
    if (unit === "price") return labels.price(text);
    if (unit) return `${text} ${labels.unit(unit)}`.trim();
    return text;
  }

  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (!text) return null;

  if (ISO_INSTANT.test(text) || ISO_DATE_ONLY.test(text)) return labels.dateTime(text);

  if (ENUM_VALUE.test(text)) {
    const group = OPTION_GROUP_ALIASES[key] ?? key;
    const asOption = labels.option(group, text);
    if (asOption) return asOption;
    if (key === "condition") {
      const asCondition = labels.condition(text);
      if (asCondition) return asCondition;
    }
    const asType = labels.type(text);
    if (asType) return asType;
    return humanizeKey(text);
  }

  return text;
}

/**
 * The merged `payload` + `detail` of a feed item as ordered, labelled, printable rows.
 * `detail` wins over `payload` where both carry the same key (it is the type's own table row).
 */
export function buildDetailFields(
  payload: Record<string, unknown> | null | undefined,
  detail: Record<string, unknown> | null | undefined,
  labels: DetailLabels,
): DetailField[] {
  const merged: Record<string, unknown> = { ...(payload ?? {}), ...(detail ?? {}) };
  const fields: DetailField[] = [];
  const seen = new Set<string>();

  for (const [key, raw] of Object.entries(merged)) {
    if (isSkippedKey(key) || seen.has(key)) continue;
    const value = Array.isArray(raw)
      ? raw
          .map((item) => formatDetailValue(key, item, labels))
          .filter((item): item is string => Boolean(item))
          .join(", ")
      : formatDetailValue(key, raw, labels);
    if (!value) continue;
    seen.add(key);
    fields.push({ key, label: detailLabel(key, labels), value });
  }
  return fields;
}
