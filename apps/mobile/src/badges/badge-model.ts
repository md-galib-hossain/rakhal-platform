/** The badges one animal can earn (the streak and season badges belong to the farm) and how to read them from the API. */

/** Same order the server returns. */
export const ANIMAL_BADGE_CODES = ['TOP_MILKER', 'MOST_IMPROVED', 'HEALTHY_90', 'HEALTHY_CALVING'] as const;
export type AnimalBadgeCode = (typeof ANIMAL_BADGE_CODES)[number];

export interface EarnedBadge {
  code: AnimalBadgeCode;
  earnedAt: string | null;
  times: number;
  shown: boolean;
}

function isCode(value: unknown): value is AnimalBadgeCode {
  return (ANIMAL_BADGE_CODES as readonly unknown[]).includes(value);
}

/** `badge_codes` of a cattle payload or cached row; unknown codes (a newer server) are left out. */
export function toBadgeCodes(value: unknown): AnimalBadgeCode[] {
  return Array.isArray(value) ? value.filter(isCode) : [];
}

/** How often each badge was earned; only repeated ones are listed. */
export type BadgeTimes = Partial<Record<AnimalBadgeCode, number>>;

/** `badge_times` of a cattle payload or cached row; an older server sends none. */
export function toBadgeTimes(value: unknown): BadgeTimes {
  if (!value || typeof value !== 'object') return {};
  return Object.fromEntries(Object.entries(value).filter(([code, n]) => isCode(code) && typeof n === 'number' && n > 1));
}

/** `GET`/`PUT /cattle/:id/badges`. Throws on another shape, so it is never shown as "nothing earned". */
export function parseCattleBadges(data: unknown): EarnedBadge[] {
  const list = (data as { badges?: unknown } | null)?.badges;
  if (!Array.isArray(list)) throw new Error('Unexpected badges response');
  return list.flatMap((item) => {
    const b = (item ?? {}) as Record<string, unknown>;
    return isCode(b.code)
      ? [
          {
            code: b.code,
            earnedAt: typeof b.earned_at === 'string' ? b.earned_at : null,
            times: typeof b.times === 'number' ? b.times : 1,
            shown: b.shown !== false,
          },
        ]
      : [];
  });
}
