import { FARM_RULES, herdSizeOf, HerdSize } from './aqr-rules';
import { AnimalRating, r1 } from './rate-animal';

export interface FarmMilkDay {
  /** UTC midnight of the production day. */
  day: Date;
  litres: number;
  /** First entry was typed in within `FARM_RULES.onTimeDays`. */
  onTime: boolean;
}

export interface FarmFacts {
  /** The farm's today (UTC-midnight key). */
  today: Date;
  animals: number;
  milkingCows: number;
  ratings: AnimalRating[];
  milkDays: FarmMilkDay[];
}

export interface FarmRating {
  score: number | null;
  milk: number;
  health: number;
  breeding: number;
  records: number;
  litresPerCow: number | null;
  loggedDays: number;
  streakDays: number;
  herdSize: HerdSize;
}

const DAY_MS = 86_400_000;

/**
 * Days in a row with milk logged on time, counted back from yesterday; today adds one once it is logged. Late
 * back-filling does not count, so a streak cannot be bought afterwards.
 */
export function milkStreak(milkDays: FarmMilkDay[], today: Date): number {
  const logged = new Set(
    milkDays.filter((d) => d.onTime).map((d) => d.day.getTime()),
  );
  let streak = logged.has(today.getTime()) ? 1 : 0;
  for (let t = today.getTime() - DAY_MS; logged.has(t); t -= DAY_MS) streak++;
  return streak;
}

const meanShare = (ratings: AnimalRating[], key: 'health' | 'breeding') => {
  const shares = ratings.flatMap((r) =>
    r.parts
      .filter((p) => p.key === key && p.points !== null)
      .map((p) => p.points! / p.max),
  );
  return shares.length ? shares.reduce((a, b) => a + b, 0) / shares.length : 0;
};

/**
 * Farm score. Litres are divided by **all** milking cows, so logging only the best cows lowers the result instead of
 * raising it.
 */
export function rateFarm(f: FarmFacts): FarmRating {
  const from = f.today.getTime() - FARM_RULES.windowDays * DAY_MS;
  const window = f.milkDays.filter(
    (d) =>
      d.onTime &&
      d.day.getTime() >= from &&
      d.day.getTime() < f.today.getTime(),
  );
  const loggedDays = window.length;
  const litresPerCow =
    loggedDays && f.milkingCows
      ? window.reduce((s, d) => s + d.litres, 0) / loggedDays / f.milkingCows
      : null;
  const milk = r1(
    FARM_RULES.milkMax *
      Math.min(1, (litresPerCow ?? 0) / FARM_RULES.fullLitres),
  );
  const health = r1(FARM_RULES.healthMax * meanShare(f.ratings, 'health'));
  const breeding = r1(
    FARM_RULES.breedingMax * meanShare(f.ratings, 'breeding'),
  );
  const records = r1(
    (FARM_RULES.recordsMax * loggedDays) / FARM_RULES.windowDays,
  );
  const ranked =
    loggedDays >= FARM_RULES.minLoggedDays && litresPerCow !== null;
  return {
    score: ranked ? r1(milk + health + breeding + records) : null,
    milk,
    health,
    breeding,
    records,
    // Finer than the one decimal people see: it also decides between equal scores.
    litresPerCow:
      litresPerCow === null ? null : Math.round(litresPerCow * 1000) / 1000,
    loggedDays,
    streakDays: milkStreak(f.milkDays, f.today),
    herdSize: herdSizeOf(f.animals),
  };
}
