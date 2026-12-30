/**
 * AQR explanation and Scoreboard (T-20261227-galib-11): pure parsing, texts and queries, no React. The server decides
 * every point (ADR-009); this file only turns its line codes and rule numbers into words.
 */
import { MONTHS_LONG, applyDigits, type DigitSystem, type Locale } from '@rakhal/domain';
import { CONDITION_KEYS, PRIORITY_KEYS } from '../health/health-model.ts';
import type { Formatters } from '../i18n/formatters.ts';
import type { MessageKey } from '../i18n/messages.ts';

type Rec = Record<string, unknown>;
type T = (key: MessageKey, params?: Record<string, string | number>) => string;
type Num = Pick<Formatters, 'numberSafe'>;

const rec = (v: unknown): Rec => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Rec) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

/** Scores and points show one decimal only when they have one. */
export const points = (n: number, f: Num): string => f.numberSafe(n, { fractionDigits: Number.isInteger(n) ? 0 : 1 });
/** With its sign: "+12", "−3.5". Zero has none. */
export const signed = (n: number, f: Num): string => `${n > 0 ? '+' : n < 0 ? '−' : ''}${points(Math.abs(n), f)}`;

// ---- AQR of one animal ----------------------------------------------------

export type PartKey = 'milk' | 'health' | 'breeding' | 'growth' | 'colostrum';

export interface AqrLine {
  code: string;
  points: number;
  params: Rec;
}
export interface AqrPart {
  key: PartKey;
  max: number;
  /** Null = not enough records for this part. */
  points: number | null;
  lines: AqrLine[];
}
export interface Badge {
  code: string;
  key: string;
  earnedAt: string | null;
  cattleId: string | null;
  name: string | null;
}
export interface AqrBreakdown {
  name: string;
  tag: string | null;
  publicId: string | null;
  category: Category | null;
  score: number | null;
  missing: { code: string; params: Rec } | null;
  parts: AqrPart[];
  previousScore: number | null;
  badges: Badge[];
  rules: Rec;
}

export const PART_KEYS: Record<PartKey, MessageKey> = {
  milk: 'aqr.part.milk',
  health: 'aqr.part.health',
  breeding: 'aqr.part.breeding',
  growth: 'aqr.part.growth',
  colostrum: 'aqr.part.colostrum',
};

const parseBadge = (v: unknown): Badge => {
  const b = rec(v);
  return {
    code: str(b.code) ?? '',
    key: str(b.key) ?? '',
    earnedAt: str(b.earned_at),
    cattleId: str(b.cattle_id),
    name: str(b.name),
  };
};

export function parseAqr(data: unknown): AqrBreakdown {
  const d = rec(data);
  const missing = rec(d.missing);
  const missingCode = str(missing.code);
  return {
    name: str(d.name) ?? '',
    tag: str(d.tag),
    publicId: str(d.public_id),
    category: CATEGORIES.find((c) => c === d.category) ?? null,
    score: num(d.score),
    missing: missingCode ? { code: missingCode, params: rec(missing.params) } : null,
    parts: arr(d.parts)
      .map(rec)
      .filter((p) => typeof p.key === 'string' && p.key in PART_KEYS)
      .map((p) => ({
        key: p.key as PartKey,
        max: num(p.max) ?? 0,
        points: num(p.points),
        lines: arr(p.lines).map((l) => {
          const line = rec(l);
          return { code: str(line.code) ?? '', points: num(line.points) ?? 0, params: rec(line.params) };
        }),
      })),
    previousScore: num(rec(d.previous_month).score),
    badges: arr(d.badges).map(parseBadge),
    rules: rec(d.rules),
  };
}

const MISSING_KEYS: Record<string, MessageKey> = {
  few_milk_records: 'aqr.missing.fewMilkRecords',
  newly_calved: 'aqr.missing.newlyCalved',
  no_birth_date: 'aqr.missing.noBirthDate',
  no_recent_weight: 'aqr.missing.noRecentWeight',
  category_not_rated: 'aqr.missing.categoryNotRated',
  not_in_herd: 'aqr.missing.notInHerd',
};

export function missingText(m: { code: string; params: Rec }, t: T, f: Num): string {
  return t(MISSING_KEYS[m.code] ?? 'aqr.missing.other', numbers(m.params, f));
}

/** Every numeric parameter, formatted for the language. */
function numbers(params: Rec, f: Num): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    const n = num(value);
    if (n !== null) out[key] = points(n, f);
  }
  return out;
}

const LINE_KEYS: Record<string, MessageKey> = {
  milk_yield: 'aqr.line.milkYield',
  milk_last_lactation: 'aqr.line.milkLastLactation',
  health_start: 'aqr.line.healthStart',
  missed_care: 'aqr.line.missedCare',
  pregnant: 'aqr.line.pregnant',
  calving_unknown: 'aqr.line.calvingUnknown',
  open_on_time: 'aqr.line.openOnTime',
  open_late: 'aqr.line.openLate',
  repeat_services: 'aqr.line.repeatServices',
  abortion: 'aqr.line.abortion',
  stillbirth: 'aqr.line.stillbirth',
  dry_too_long: 'aqr.line.dryTooLong',
  dry_too_short: 'aqr.line.dryTooShort',
  heifer_on_time: 'aqr.line.heiferOnTime',
  heifer_late: 'aqr.line.heiferLate',
  growth: 'aqr.line.growth',
  colostrum: 'aqr.line.colostrum',
  colostrum_missing: 'aqr.line.colostrumMissing',
  colostrum_purchased: 'aqr.line.colostrumPurchased',
};

const lookup = <V>(map: Record<string, V>, key: unknown): V | undefined =>
  typeof key === 'string' && Object.hasOwn(map, key) ? map[key] : undefined;

/** One line of a part in words. A code this app version does not know still shows its points as "Other". */
export function lineText(line: AqrLine, t: T, f: Num): string {
  const p = line.params;
  if (line.code === 'milk_steady') {
    const drops = num(p.drops) ?? 0;
    return drops > 0 ? t('aqr.line.milkDrops', { count: points(drops, f) }) : t('aqr.line.milkSteady');
  }
  if (line.code === 'sick_active' || line.code === 'sick_recovered') {
    const condition = lookup<MessageKey>(CONDITION_KEYS, p.condition);
    const severity = lookup<MessageKey>(PRIORITY_KEYS, p.severity);
    const text = t(line.code === 'sick_active' ? 'aqr.line.sickActive' : 'aqr.line.sickRecovered', {
      condition: t(condition && p.condition !== 'OTHER' ? condition : 'aqr.line.sickness'),
      severity: severity ? t(severity) : '—',
      days: points(num(p.days_left) ?? 0, f),
    });
    return p.repeat === 1 ? `${text} ${t('aqr.line.sickRepeat')}` : text;
  }
  return t(lookup(LINE_KEYS, line.code) ?? 'aqr.line.other', numbers(p, f));
}

/** The rule book in words, with the numbers the server used. A rule whose numbers are missing is left out. */
export function ruleTexts(category: Category | null, rules: Rec, t: T, f: Num): string[] {
  const out: string[] = [];
  const add = (key: MessageKey, params: Record<string, unknown>) => {
    const values: Record<string, string> = {};
    for (const [name, value] of Object.entries(params)) {
      const n = num(value);
      if (n === null) return;
      values[name] = points(n, f);
    }
    out.push(t(key, values));
  };
  if (category === null) return out;
  const max = rec(rec(rules.part_max)[category]);
  const milk = rec(rules.milk);
  const sick = rec(rules.sickness);
  const loss = (s: string) => rec(sick[s]).points;
  const breeding = rec(rules.breeding);
  if (category === 'COW') {
    add('aqr.rules.milk', { max: max.milk, days: milk.windowDays, base: milk.yieldAtExpected, top: milk.yieldMax, steady: milk.steadyMax });
    out.push(t('aqr.rules.dry'));
  } else {
    add('aqr.rules.growth', { max: max.growth });
  }
  add('aqr.rules.health', {
    max: max.health,
    low: loss('LOW'),
    medium: loss('MEDIUM'),
    high: loss('HIGH'),
    critical: loss('CRITICAL'),
    from: rec(sick.LOW).fadeDays,
    to: rec(sick.CRITICAL).fadeDays,
  });
  add('aqr.rules.healthMore', { days: rec(rules.repeat).withinDays, missed: rec(rules.missed_care).points });
  if (category === 'COW') add('aqr.rules.breedingCow', { max: max.breeding, days: arr(arr(breeding.openTiers)[0])[0] });
  if (category === 'HEIFER') {
    const days = num(arr(arr(rec(rules.heifer).ageTiers)[0])[0]);
    add('aqr.rules.breedingHeifer', { max: max.breeding, months: days === null ? null : Math.floor(days / 30.44) });
  }
  if (category === 'CALF') {
    const c = rec(rules.colostrum);
    add('aqr.rules.colostrum', { max: max.colostrum, early: c.early, late: c.late, earlyHours: c.earlyHours, lateHours: c.lateHours });
  }
  out.push(t('aqr.rules.daily'), t(category === 'COW' ? 'aqr.rules.tieCow' : 'aqr.rules.tieYoung'));
  return out;
}

export function changeText(score: number | null, previous: number | null, t: T, f: Num): string | null {
  if (score === null || previous === null) return null;
  const diff = Math.round((score - previous) * 10) / 10;
  return diff === 0 ? t('aqr.sameAsLastMonth') : t('aqr.vsLastMonth', { change: signed(diff, f) });
}

// ---- Scoreboard -----------------------------------------------------------

export const CATEGORIES = ['COW', 'HEIFER', 'CALF'] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_KEYS: Record<Category, MessageKey> = {
  COW: 'board.category.cow',
  HEIFER: 'board.category.heifer',
  CALF: 'board.category.calf',
};

export const HERD_SIZES = ['1-10', '11-50', '51-200', '201+'] as const;
export type HerdSize = (typeof HERD_SIZES)[number];
export const HERD_SIZE_KEYS: Record<HerdSize, MessageKey> = {
  '1-10': 'board.herdSize.small',
  '11-50': 'board.herdSize.medium',
  '51-200': 'board.herdSize.large',
  '201+': 'board.herdSize.huge',
};

export const AREAS = ['district', 'division', 'national'] as const;
export type Area = (typeof AREAS)[number];
export const AREA_KEYS: Record<Area, MessageKey> = {
  district: 'board.area.district',
  division: 'board.area.division',
  national: 'board.area.national',
};

export type BoardView = 'mine' | 'animals' | 'farms';

export type FarmPartKey = 'milk' | 'health' | 'breeding' | 'records';
export const FARM_PART_KEYS: Record<FarmPartKey, MessageKey> = {
  milk: 'aqr.part.milk',
  health: 'aqr.part.health',
  breeding: 'aqr.part.breeding',
  records: 'aqr.part.records',
};

export interface Summary {
  month: string;
  daysLeft: number;
  pastMonths: string[];
  farmName: string;
  farmPublicId: string | null;
  district: string | null;
  division: string | null;
  joined: boolean;
  score: number | null;
  previousScore: number | null;
  parts: { key: FarmPartKey; points: number | null; max: number }[];
  litresPerCow: number | null;
  fullLitres: number;
  loggedDays: number;
  windowDays: number;
  minLoggedDays: number;
  streakDays: number;
  herdSize: HerdSize;
}

export function parseSummary(data: unknown): Summary {
  const d = rec(data);
  return {
    month: str(d.month) ?? '',
    daysLeft: num(d.days_left) ?? 0,
    pastMonths: arr(d.past_months).filter((m): m is string => typeof m === 'string'),
    farmName: str(d.farm_name) ?? '',
    farmPublicId: str(d.farm_public_id),
    district: str(d.district),
    division: str(d.division),
    joined: d.leaderboard_joined === true,
    score: num(d.score),
    previousScore: num(d.previous_score),
    parts: arr(d.parts)
      .map(rec)
      .filter((p) => typeof p.key === 'string' && p.key in FARM_PART_KEYS)
      .map((p) => ({ key: p.key as FarmPartKey, points: num(p.points), max: num(p.max) ?? 0 })),
    litresPerCow: num(d.litres_per_cow),
    fullLitres: num(d.full_litres) ?? 0,
    loggedDays: num(d.logged_days) ?? 0,
    windowDays: num(d.window_days) ?? 30,
    minLoggedDays: num(d.min_logged_days) ?? 20,
    streakDays: num(d.streak_days) ?? 0,
    herdSize: HERD_SIZES.find((s) => s === d.herd_size) ?? '1-10',
  };
}

export const parseBadges = (data: unknown): Badge[] => arr(rec(data).entries).map(parseBadge);

export const BADGE_CODES = ['STREAK_7', 'STREAK_30', 'STREAK_100', 'HEALTHY_90', 'HEALTHY_CALVING', 'TOP_MILKER', 'MOST_IMPROVED', 'SEASON_TOP3'] as const;
export type BadgeCode = (typeof BADGE_CODES)[number];

export const BADGE_KEYS: Record<BadgeCode, MessageKey> = {
  TOP_MILKER: 'board.badge.topMilker',
  MOST_IMPROVED: 'board.badge.mostImproved',
  HEALTHY_90: 'board.badge.healthy90',
  HEALTHY_CALVING: 'board.badge.healthyCalving',
  STREAK_7: 'board.badge.streak7',
  STREAK_30: 'board.badge.streak30',
  STREAK_100: 'board.badge.streak100',
  SEASON_TOP3: 'board.badge.seasonTop3',
};

/** Numbers the guide shows without asking the server. A test compares them with the server's rule book. */
export const GUIDE = {
  parts: {
    COW: { milk: 55, health: 25, breeding: 20 },
    HEIFER: { growth: 40, health: 35, breeding: 25 },
    CALF: { growth: 45, health: 35, colostrum: 20 },
    FARM: { milk: 40, health: 25, breeding: 20, records: 15 },
  },
  minLoggedDays: 20,
  windowDays: 30,
  onTimeDays: 3,
} as const;

/** How a badge is earned (server rules: apps/api badge.service.ts). */
export const BADGE_HOW_KEYS: Record<BadgeCode, MessageKey> = {
  TOP_MILKER: 'board.badgeHow.topMilker',
  MOST_IMPROVED: 'board.badgeHow.mostImproved',
  HEALTHY_90: 'board.badgeHow.healthy90',
  HEALTHY_CALVING: 'board.badgeHow.healthyCalving',
  STREAK_7: 'board.badgeHow.streak7',
  STREAK_30: 'board.badgeHow.streak30',
  STREAK_100: 'board.badgeHow.streak100',
  SEASON_TOP3: 'board.badgeHow.seasonTop3',
};

/** Whether a badge can be earned again, and what starts over. */
export const BADGE_AGAIN_KEYS: Record<BadgeCode, MessageKey> = {
  TOP_MILKER: 'board.badgeAgain.topMilker',
  MOST_IMPROVED: 'board.badgeAgain.mostImproved',
  HEALTHY_90: 'board.badgeAgain.healthy90',
  HEALTHY_CALVING: 'board.badgeAgain.healthyCalving',
  STREAK_7: 'board.badgeAgain.streak7',
  STREAK_30: 'board.badgeAgain.streak30',
  STREAK_100: 'board.badgeAgain.streak100',
  SEASON_TOP3: 'board.badgeAgain.seasonTop3',
};

/** Every badge there is, each with the times it was earned (newest first), earned ones first. */
export function badgeShelf(badges: readonly Badge[]): { code: BadgeCode; earned: Badge[] }[] {
  const shelf = BADGE_CODES.map((code) => ({ code, earned: badges.filter((b) => b.code === code) }));
  return [...shelf.filter((b) => b.earned.length > 0), ...shelf.filter((b) => b.earned.length === 0)];
}

const STREAK_GOALS = [7, 30, 100] as const;

/** The next streak badge, or null once all are earned. */
export function nextStreakGoal(days: number): { goal: number; left: number } | null {
  const goal = STREAK_GOALS.find((g) => days < g);
  return goal === undefined ? null : { goal, left: goal - days };
}

/** A steady pick from the drawn coats, so the same animal always looks the same. */
export function coatIndex(seed: string, count: number): number {
  let h = 0;
  for (const ch of seed) h = (h * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return h % count;
}

export interface BoardEntry {
  /** Stable list key: other farms' internal ids are never sent. */
  id: string;
  rank: number;
  /** Places gained since last month; null = not on the list then. */
  change: number | null;
  /** The animal (its Rakhal ID when another farm gave it no name), or the farm on the farms list. */
  title: string;
  /** Rakhal ID of the animal, or of the farm on the farms list. Printed as it is, never in Bangla digits. */
  publicId: string | null;
  isFarm: boolean;
  /** "Farm, district" of another farm's animal, or a farm's district. */
  farmName: string | null;
  district: string | null;
  score: number;
  own: boolean;
  cattleId: string | null;
  tag: string | null;
  litres: number | null;
}

/** Something to show on a tap: the own animal's score or a profile. */
export const canOpen = (entry: BoardEntry): boolean => entry.cattleId !== null || entry.publicId !== null;

const PAGE_SIZE = 50;

export function boardPath(view: BoardView): string {
  return view === 'mine' ? '/scoreboard/animals' : '/scoreboard/leaderboard';
}

export interface BoardFilter {
  view: BoardView;
  category: Category;
  herdSize: HerdSize;
  area: Area;
  /** Null = the running month. */
  month: string | null;
}

/** Offset pages through the shared cursor list: the cursor is the page number. */
export function boardQuery(f: BoardFilter, cursor: string | null): Record<string, string | number | undefined> {
  const page = { month: f.month ?? undefined, page: cursor ?? 1, per_page: PAGE_SIZE };
  if (f.view === 'mine') return { category: f.category, ...page };
  return {
    scope: f.area,
    ...(f.view === 'farms' ? { view: 'top_firms', herd_size: f.herdSize } : { view: 'star_cows', category: f.category }),
    ...page,
  };
}

function parseEntry(v: unknown, id: string): BoardEntry {
  const e = rec(v);
  const farm = str(e.farm_name);
  const name = str(e.name);
  const animalId = str(e.public_id);
  const isFarm = !('cattle_id' in e);
  return {
    id,
    publicId: isFarm ? str(e.farm_public_id) : animalId,
    isFarm,
    rank: num(e.rank) ?? 0,
    change: num(e.rank_change),
    title: name ?? animalId ?? farm ?? '—',
    farmName: name || animalId ? farm : null,
    district: str(e.district),
    score: num(e.score) ?? 0,
    own: e.is_own === true,
    cattleId: str(e.cattle_id),
    tag: str(e.tag),
    litres: num(e.litres_per_day),
  };
}

/** One page; `own` = the viewer's best places in the same list, wherever they are. */
export function parseBoard(data: unknown, meta?: unknown): { items: BoardEntry[]; nextCursor: string | null; hasMore: boolean; own: BoardEntry[] } {
  const d = rec(data);
  const m = rec(d.meta ?? meta);
  const page = num(m.page) ?? 1;
  const hasMore = m.has_more === true;
  return {
    items: arr(d.entries).map((e, i) => parseEntry(e, `${page}-${i}`)),
    nextCursor: hasMore ? String(page + 1) : null,
    hasMore,
    own: arr(d.own).map((e, i) => parseEntry(e, `own-${i}`)),
  };
}

export function changeLabel(change: number | null, t: T, f: Num): string {
  if (change === null) return t('board.new');
  if (change === 0) return t('board.same');
  return t(change > 0 ? 'board.up' : 'board.down', { count: f.numberSafe(Math.abs(change)) });
}

/** "2026-12" as "December 2026". */
export function monthLabel(month: string, locale: Locale, digits: DigitSystem): string {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  const name = m ? MONTHS_LONG[locale][Number(m[2]) - 1] : undefined;
  return m && name ? applyDigits(`${name} ${m[1]}`, digits) : month;
}

// ---- profile behind a Rakhal ID ---------------------------------------------

export interface ProfileTarget {
  kind: 'farm' | 'animal';
  publicId: string;
  /** Shown while loading. */
  title: string;
}
export interface Season {
  month: string;
  score: number;
  rank: number;
  total: number;
}
export interface Profile {
  publicId: string;
  /** Null = an animal without a name. */
  name: string | null;
  district: string | null;
  /** Animals only. */
  category: Category | null;
  farm: { publicId: string; name: string } | null;
  month: string;
  /** Null = on the board before, not this month. */
  score: number | null;
  rank: number | null;
  total: number | null;
  history: Season[];
  badges: BadgeCode[];
  /** Farms only, best first. */
  animals: { publicId: string; name: string | null; category: Category | null; score: number }[];
}

export const profilePath = (p: Pick<ProfileTarget, 'kind' | 'publicId'>): string =>
  `/scoreboard/${p.kind === 'farm' ? 'farms' : 'animals'}/${encodeURIComponent(p.publicId)}`;

const parseCategory = (v: unknown): Category | null => CATEGORIES.find((c) => c === v) ?? null;

export function parseProfile(data: unknown): Profile {
  const d = rec(data);
  const farm = rec(d.farm);
  const farmId = str(farm.public_id);
  return {
    publicId: str(d.public_id) ?? '',
    name: str(d.name),
    district: str(d.district) ?? str(farm.district),
    category: parseCategory(d.category),
    farm: farmId ? { publicId: farmId, name: str(farm.name) ?? farmId } : null,
    month: str(d.month) ?? '',
    score: num(d.score),
    rank: num(d.rank),
    total: num(d.total),
    history: arr(d.history).map((v) => {
      const s = rec(v);
      return { month: str(s.month) ?? '', score: num(s.score) ?? 0, rank: num(s.rank) ?? 0, total: num(s.total) ?? 0 };
    }),
    badges: BADGE_CODES.filter((code) => arr(d.badges).includes(code)),
    animals: arr(d.top_animals)
      .map(rec)
      .flatMap((a) => {
        const publicId = str(a.public_id);
        return publicId ? [{ publicId, name: str(a.name), category: parseCategory(a.category), score: num(a.score) ?? 0 }] : [];
      }),
  };
}

/** Gold, silver and bronze go by place, so a shared first place gives two golds. */
export function metalOf(rank: number): 1 | 2 | 3 | null {
  return rank === 1 || rank === 2 || rank === 3 ? rank : null;
}
