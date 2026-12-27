/**
 * AQR rules (ADR-009). Every number the rating uses lives here, and `GET /cattle/:id/aqr` sends them to the app, so the
 * "how is this counted" screen can never disagree with the calculation. Changing a value changes every score at the
 * next refresh: AQR is recomputed from records, nothing is accumulated.
 */
export const RATING_CATEGORIES = ['COW', 'HEIFER', 'CALF'] as const;
export type RatingCategory = (typeof RATING_CATEGORIES)[number];

export type PartKey = 'milk' | 'health' | 'breeding' | 'growth' | 'colostrum';

/** Maximum points per part. Each category adds up to 100. */
export const PART_MAX: Record<
  RatingCategory,
  Partial<Record<PartKey, number>>
> = {
  COW: { milk: 55, health: 25, breeding: 20 },
  HEIFER: { growth: 40, health: 35, breeding: 25 },
  CALF: { growth: 45, health: 35, colostrum: 20 },
};

export const MILK_RULES = {
  windowDays: 30,
  /** Logged days needed inside the window before a milking cow is ranked. */
  minDays: 7,
  /** Logged days needed in the last lactation before a dry cow is ranked. */
  minDaysDry: 30,
  /** The first days after calving are colostrum and never judged. */
  skipFirstDays: 5,
  yieldMax: 45,
  /** Giving exactly the expected litres earns this much of `yieldMax`. */
  yieldAtExpected: 30,
  steadyMax: 10,
  /** Points lost per day with a sudden drop, per 30 logged days. */
  perDrop: 2,
} as const;

/**
 * Expected litres/day of a grown crossbred cow by days since calving. A starting estimate, not a published standard:
 * have a dairy vet confirm it before launch.
 */
export const EXPECTED_MILK_CURVE: readonly (readonly [number, number])[] = [
  [0, 12],
  [60, 18],
  [90, 18],
  [305, 10],
  [450, 6],
];
/** Young cows give less: factor for the 1st and 2nd lactation. */
export const LACTATION_FACTOR: Record<number, number> = { 1: 0.8, 2: 0.9 };

export type Severity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
const SEVERITY_ORDER: Severity[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

export const SICKNESS_RULES: Record<
  Severity,
  { points: number; fadeDays: number }
> = {
  LOW: { points: 3, fadeDays: 30 },
  MEDIUM: { points: 6, fadeDays: 30 },
  HIGH: { points: 12, fadeDays: 60 },
  CRITICAL: { points: 20, fadeDays: 90 },
};
/** Some diseases are never "low", whatever priority the reporter picked. */
export const MIN_SEVERITY: Record<string, Severity> = {
  MASTITIS: 'MEDIUM',
  LAMENESS: 'MEDIUM',
  METRITIS: 'MEDIUM',
  KETOSIS: 'MEDIUM',
  MILK_FEVER: 'HIGH',
};
export const REPEAT_RULES = { withinDays: 90, factor: 1.5 } as const;
export const MISSED_CARE_RULES = {
  points: 2,
  max: 4,
  graceDays: 3,
  windowDays: 90,
} as const;

export const BREEDING_RULES = {
  /** [days since calving, points out of 20] while not pregnant. */
  openTiers: [
    [120, 20],
    [150, 15],
    [200, 10],
  ] as const,
  openAfter: 5,
  repeatServices: 3,
  repeatPoints: 3,
  abortionPoints: 5,
  stillbirthPoints: 3,
  fadeDays: 365,
  dryToleranceDays: 15,
  dryPer: 10,
  dryMax: 4,
} as const;

export const HEIFER_RULES = {
  /** [age in days, points out of 25] while not pregnant. */
  ageTiers: [
    [600, 25],
    [730, 18],
    [900, 10],
  ] as const,
  after: 5,
} as const;

export const GROWTH_RULES = {
  /** Reaching the expected weight earns this share; 1.25 times it earns everything. */
  atExpected: 0.8,
  maxAgeOfWeightDays: { HEIFER: 120, CALF: 45 },
} as const;
/** Expected live weight (kg) of a crossbred female by age in days. Starting estimate, same caveat as the milk curve. */
export const EXPECTED_WEIGHT_CURVE: readonly (readonly [number, number])[] = [
  [0, 28],
  [60, 60],
  [180, 120],
  [365, 200],
  [545, 270],
  [730, 330],
  [1095, 400],
];

export const COLOSTRUM_RULES = {
  earlyHours: 6,
  lateHours: 24,
  early: 20,
  late: 12,
} as const;

export const FARM_RULES = {
  milkMax: 40,
  healthMax: 25,
  breedingMax: 20,
  recordsMax: 15,
  /** Litres per milking cow per day that earn the full milk points. */
  fullLitres: 21,
  windowDays: 30,
  minLoggedDays: 20,
  /** A milk log counts as kept on time when it is entered within this many days. */
  onTimeDays: 3,
} as const;

export const HERD_SIZES = ['1-10', '11-50', '51-200', '201+'] as const;
export type HerdSize = (typeof HERD_SIZES)[number];

export const herdSizeOf = (animals: number): HerdSize =>
  animals <= 10
    ? '1-10'
    : animals <= 50
      ? '11-50'
      : animals <= 200
        ? '51-200'
        : '201+';

/** Straight-line reading of a curve, flat beyond both ends. */
export function readCurve(
  curve: readonly (readonly [number, number])[],
  x: number,
): number {
  if (x <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    const [x1, y1] = curve[i];
    if (x > x1) continue;
    const [x0, y0] = curve[i - 1];
    return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return curve[curve.length - 1][1];
}

export function severityOf(
  priority: Severity,
  condition: string | null,
): Severity {
  const floor = condition ? MIN_SEVERITY[condition] : undefined;
  if (!floor) return priority;
  return SEVERITY_ORDER.indexOf(floor) > SEVERITY_ORDER.indexOf(priority)
    ? floor
    : priority;
}

/** The rule book the app shows next to a score. */
export const RULE_BOOK = {
  part_max: PART_MAX,
  milk: MILK_RULES,
  sickness: SICKNESS_RULES,
  min_severity: MIN_SEVERITY,
  repeat: REPEAT_RULES,
  missed_care: MISSED_CARE_RULES,
  breeding: BREEDING_RULES,
  heifer: HEIFER_RULES,
  growth: GROWTH_RULES,
  colostrum: COLOSTRUM_RULES,
} as const;
