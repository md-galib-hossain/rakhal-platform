import {
  BREEDING_RULES,
  COLOSTRUM_RULES,
  EXPECTED_MILK_CURVE,
  EXPECTED_WEIGHT_CURVE,
  GROWTH_RULES,
  HEIFER_RULES,
  LACTATION_FACTOR,
  MILK_RULES,
  MISSED_CARE_RULES,
  PART_MAX,
  PartKey,
  RatingCategory,
  readCurve,
  REPEAT_RULES,
  Severity,
  severityOf,
  SICKNESS_RULES,
} from './aqr-rules';

const DAY_MS = 86_400_000;
const days = (from: Date, to: Date) =>
  Math.floor((to.getTime() - from.getTime()) / DAY_MS);
export const r1 = (n: number) => Math.round(n * 10) / 10;

/** One reason inside a part. The app turns `code` + `params` into a sentence in the user's language. */
export interface RatingLine {
  code: string;
  points: number;
  params: Record<string, number | string | null>;
}
export interface RatingPart {
  key: PartKey;
  max: number;
  /** Null when the records needed for this part are missing. */
  points: number | null;
  lines: RatingLine[];
}
export interface AnimalRating {
  /** Null for animals that are not rated yet (bulls, steers). */
  category: RatingCategory | null;
  score: number | null;
  /** Why there is no score. */
  missing: {
    code: string;
    params: Record<string, number | string | null>;
  } | null;
  parts: RatingPart[];
  /** Decides between equal scores (ADR-009); null without a score. */
  tie: TieBreak | null;
}

export interface TieBreak {
  /** Milk or weight as a share of what is usual. Points have a ceiling, this does not. */
  merit: number;
  /** Better records: days of milk logged, or how recent the weight is (days since 1970). */
  records: number;
}

export interface SicknessFact {
  id: string;
  priority: Severity;
  condition: string | null;
  startDate: Date;
  closedDate: Date | null;
}

export interface AnimalFacts {
  category: RatingCategory | null;
  dateOfBirth: Date | null;
  lactation: { startDate: Date; ended: boolean; number: number } | null;
  milk: {
    days: number;
    litres: number;
    dropDays: number;
    firstDay: Date;
    lastDay: Date;
  } | null;
  sicknesses: SicknessFact[];
  missedCare: number;
  pregnant: boolean;
  lastCalvingDate: Date | null;
  failedServices: number;
  lastAbortionDate: Date | null;
  /** Calving date of the most recent stillbirth. */
  lastStillbirthDate: Date | null;
  lastDryPeriod: { days: number; ended: boolean } | null;
  weight: { kg: number; date: Date } | null;
  /** Hours from birth to the first colostrum; null when never recorded. */
  colostrumHours: number | null;
  purchased: boolean;
  dryTargetDays: number;
}

/** Mean expected litres/day over a stretch of a lactation; the whole-lactation mean when the day is unknown. */
export function expectedLitres(
  fromDim: number | null,
  toDim: number | null,
  lactationNumber: number | null,
): number {
  const from = fromDim ?? MILK_RULES.skipFirstDays;
  const to = Math.max(from, toDim ?? 305);
  let sum = 0;
  for (let d = from; d <= to; d++) sum += readCurve(EXPECTED_MILK_CURVE, d);
  const factor = LACTATION_FACTOR[lactationNumber ?? 3] ?? 1;
  return (sum / (to - from + 1)) * factor;
}

/** A loss that is full on `date` and reaches zero after `fadeDays`. */
const faded = (points: number, date: Date, fadeDays: number, now: Date) =>
  points * Math.max(0, 1 - Math.max(0, days(date, now)) / fadeDays);

/** Rounds every line, clamps the sum to 0..max and keeps lines and total in agreement. */
function part(key: PartKey, max: number, lines: RatingLine[]): RatingPart {
  const rounded = lines
    .map((l) => ({ ...l, points: r1(l.points) }))
    .filter((l, i) => i === 0 || l.points !== 0);
  const sum = rounded.reduce((s, l) => s + l.points, 0);
  return {
    key,
    max,
    points: r1(Math.min(max, Math.max(0, sum))),
    lines: rounded,
  };
}

/** The part an animal cannot be scored without, and what it says about a tie. */
interface MainPart {
  part: RatingPart;
  missing: AnimalRating['missing'];
  tie: TieBreak | null;
}
/** Enough digits to tell two animals apart, few enough to hide floating-point noise. */
const share = (actual: number, expected: number) =>
  Math.round((actual / expected) * 1e6) / 1e6;

function milkPart(f: AnimalFacts, now: Date): MainPart {
  const max = PART_MAX.COW.milk!;
  const dry = f.lactation?.ended ?? false;
  const need = dry ? MILK_RULES.minDaysDry : MILK_RULES.minDays;
  const logged = f.milk?.days ?? 0;
  if (!f.milk || logged < need) {
    const sinceCalving = f.lactation ? days(f.lactation.startDate, now) : null;
    const fresh =
      !dry &&
      sinceCalving !== null &&
      sinceCalving < MILK_RULES.skipFirstDays + need;
    return {
      part: { key: 'milk' as const, max, points: null, lines: [] },
      missing: {
        code: fresh ? 'newly_calved' : 'few_milk_records',
        params: { logged, needed: need },
      },
      tie: null,
    };
  }
  const m = f.milk;
  const start = f.lactation?.startDate ?? null;
  const expected = expectedLitres(
    start && Math.max(MILK_RULES.skipFirstDays, days(start, m.firstDay)),
    start && days(start, m.lastDay),
    f.lactation?.number ?? null,
  );
  const actual = m.litres / m.days;
  const drops = Math.round((m.dropDays / m.days) * 30);
  const lines: RatingLine[] = [
    {
      code: dry ? 'milk_last_lactation' : 'milk_yield',
      points: Math.min(
        MILK_RULES.yieldMax,
        (actual / expected) * MILK_RULES.yieldAtExpected,
      ),
      params: {
        litres: r1(actual),
        expected: r1(expected),
        days: m.days,
        max: MILK_RULES.yieldMax,
      },
    },
    {
      code: 'milk_steady',
      points: Math.max(
        0,
        MILK_RULES.steadyMax - Math.min(m.dropDays, drops) * MILK_RULES.perDrop,
      ),
      params: { drops: m.dropDays, max: MILK_RULES.steadyMax },
    },
  ];
  // `milk_steady` stays visible at 0: "you lost this" is the useful part.
  const p = part('milk', max, lines);
  if (p.lines.length === 1) p.lines.push({ ...lines[1], points: 0 });
  return {
    part: p,
    missing: null,
    tie: {
      merit: share(actual, expected),
      // A dry cow's whole lactation must not count as "more records" than a milking cow's window.
      records: Math.min(m.days, MILK_RULES.windowDays),
    },
  };
}

function healthPart(f: AnimalFacts, max: number, now: Date): RatingPart {
  const lines: RatingLine[] = [
    { code: 'health_start', points: max, params: {} },
  ];
  for (const s of f.sicknesses) {
    const severity = severityOf(s.priority, s.condition);
    const rule = SICKNESS_RULES[severity];
    const repeat =
      s.condition !== null &&
      s.condition !== 'OTHER' &&
      f.sicknesses.some(
        (o) =>
          o.id !== s.id &&
          o.condition === s.condition &&
          o.startDate < s.startDate &&
          days(o.closedDate ?? o.startDate, s.startDate) <=
            REPEAT_RULES.withinDays,
      );
    const full = rule.points * (repeat ? REPEAT_RULES.factor : 1);
    const loss = s.closedDate
      ? faded(full, s.closedDate, rule.fadeDays, now)
      : full;
    if (r1(loss) === 0) continue;
    lines.push({
      code: s.closedDate ? 'sick_recovered' : 'sick_active',
      points: -loss,
      params: {
        condition: s.condition,
        severity,
        repeat: repeat ? 1 : 0,
        days_left: s.closedDate
          ? Math.max(0, rule.fadeDays - days(s.closedDate, now))
          : null,
      },
    });
  }
  if (f.missedCare > 0)
    lines.push({
      code: 'missed_care',
      points: -Math.min(
        MISSED_CARE_RULES.max,
        f.missedCare * MISSED_CARE_RULES.points,
      ),
      params: { count: f.missedCare },
    });
  return part('health', max, lines);
}

function breedingLosses(f: AnimalFacts, now: Date): RatingLine[] {
  const B = BREEDING_RULES;
  const lines: RatingLine[] = [];
  if (!f.pregnant && f.failedServices >= B.repeatServices)
    lines.push({
      code: 'repeat_services',
      points: -B.repeatPoints,
      params: { count: f.failedServices },
    });
  if (f.lastAbortionDate)
    lines.push({
      code: 'abortion',
      points: -faded(B.abortionPoints, f.lastAbortionDate, B.fadeDays, now),
      params: {},
    });
  if (f.lastStillbirthDate)
    lines.push({
      code: 'stillbirth',
      points: -faded(B.stillbirthPoints, f.lastStillbirthDate, B.fadeDays, now),
      params: {},
    });
  return lines;
}

function cowBreeding(f: AnimalFacts, now: Date): RatingPart {
  const B = BREEDING_RULES;
  const calved = f.lastCalvingDate ?? f.lactation?.startDate ?? null;
  const open = calved ? days(calved, now) : null;
  const first: RatingLine = f.pregnant
    ? { code: 'pregnant', points: 20, params: {} }
    : open === null
      ? { code: 'calving_unknown', points: 20, params: {} }
      : {
          code: open <= B.openTiers[0][0] ? 'open_on_time' : 'open_late',
          points:
            B.openTiers.find(([limit]) => open <= limit)?.[1] ?? B.openAfter,
          params: { days: open },
        };
  const lines = [first, ...breedingLosses(f, now)];
  if (f.lastDryPeriod) {
    const { days: dryDays, ended } = f.lastDryPeriod;
    const over = dryDays - f.dryTargetDays - B.dryToleranceDays;
    // A dry period still running can only be too long, not yet too short.
    const under = ended ? f.dryTargetDays - B.dryToleranceDays - dryDays : 0;
    const off = Math.max(over, under);
    if (off > 0)
      lines.push({
        code: over > 0 ? 'dry_too_long' : 'dry_too_short',
        points: -Math.min(B.dryMax, Math.ceil(off / B.dryPer)),
        params: { days: dryDays, target: f.dryTargetDays },
      });
  }
  return part('breeding', PART_MAX.COW.breeding!, lines);
}

function heiferBreeding(f: AnimalFacts, now: Date): RatingPart {
  const age = f.dateOfBirth ? days(f.dateOfBirth, now) : 0;
  const first: RatingLine = f.pregnant
    ? { code: 'pregnant', points: 25, params: {} }
    : {
        code:
          age <= HEIFER_RULES.ageTiers[0][0] ? 'heifer_on_time' : 'heifer_late',
        points:
          HEIFER_RULES.ageTiers.find(([limit]) => age <= limit)?.[1] ??
          HEIFER_RULES.after,
        params: { months: Math.floor(age / 30.44) },
      };
  return part('breeding', PART_MAX.HEIFER.breeding!, [
    first,
    ...breedingLosses(f, now),
  ]);
}

function growthPart(
  f: AnimalFacts,
  category: 'HEIFER' | 'CALF',
  now: Date,
): MainPart {
  const max = PART_MAX[category].growth!;
  const empty = { key: 'growth' as const, max, points: null, lines: [] };
  if (!f.dateOfBirth)
    return {
      part: empty,
      missing: { code: 'no_birth_date', params: {} },
      tie: null,
    };
  const limit = GROWTH_RULES.maxAgeOfWeightDays[category];
  if (!f.weight || days(f.weight.date, now) > limit)
    return {
      part: empty,
      missing: { code: 'no_recent_weight', params: { days: limit } },
      tie: null,
    };
  const expected = readCurve(
    EXPECTED_WEIGHT_CURVE,
    days(f.dateOfBirth, f.weight.date),
  );
  return {
    part: part('growth', max, [
      {
        code: 'growth',
        points: Math.min(
          max,
          (f.weight.kg / expected) * GROWTH_RULES.atExpected * max,
        ),
        params: { kg: r1(f.weight.kg), expected: Math.round(expected) },
      },
    ]),
    missing: null,
    tie: {
      merit: share(f.weight.kg, expected),
      records: Math.floor(f.weight.date.getTime() / DAY_MS),
    },
  };
}

function colostrumPart(f: AnimalFacts): RatingPart {
  const C = COLOSTRUM_RULES;
  const h = f.colostrumHours;
  // A bought calf's first hours are unknown to this farm: no blame.
  const line: RatingLine = f.purchased
    ? { code: 'colostrum_purchased', points: C.early, params: {} }
    : h === null
      ? { code: 'colostrum_missing', points: 0, params: {} }
      : {
          code: 'colostrum',
          points: h <= C.earlyHours ? C.early : h <= C.lateHours ? C.late : 0,
          params: { hours: Math.max(0, Math.round(h)) },
        };
  return part('colostrum', PART_MAX.CALF.colostrum!, [line]);
}

/** Rates one animal from its records. Pure: same facts and same `now` always give the same score. */
export function rateAnimal(f: AnimalFacts, now: Date): AnimalRating {
  if (!f.category)
    return {
      category: null,
      score: null,
      missing: { code: 'category_not_rated', params: {} },
      parts: [],
      tie: null,
    };
  const first =
    f.category === 'COW' ? milkPart(f, now) : growthPart(f, f.category, now);
  const parts: RatingPart[] = [
    first.part,
    healthPart(f, PART_MAX[f.category].health!, now),
    f.category === 'COW'
      ? cowBreeding(f, now)
      : f.category === 'HEIFER'
        ? heiferBreeding(f, now)
        : colostrumPart(f),
  ];
  return {
    category: f.category,
    score: first.missing
      ? null
      : r1(parts.reduce((s, p) => s + (p.points ?? 0), 0)),
    missing: first.missing,
    parts,
    tie: first.tie,
  };
}
