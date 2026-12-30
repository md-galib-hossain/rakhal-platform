import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import type { FarmRating } from '../domain/rate-farm';
import type { RatedAnimal } from './aqr-rating.service';
import { FARM_PLACE_ORDER } from './place-order';
import { previousSeason } from './season';

const DAY_MS = 86_400_000;

export const BADGE_CODES = [
  'TOP_MILKER',
  'MOST_IMPROVED',
  'HEALTHY_90',
  'HEALTHY_CALVING',
  'STREAK_7',
  'STREAK_30',
  'STREAK_100',
  'SEASON_TOP3',
] as const;
export type BadgeCode = (typeof BADGE_CODES)[number];

/** The badges one animal can earn; the others belong to the farm. */
export const ANIMAL_BADGE_CODES = [
  'TOP_MILKER',
  'MOST_IMPROVED',
  'HEALTHY_90',
  'HEALTHY_CALVING',
] as const satisfies readonly BadgeCode[];
export type AnimalBadgeCode = (typeof ANIMAL_BADGE_CODES)[number];

const STREAKS: [number, BadgeCode][] = [
  [7, 'STREAK_7'],
  [30, 'STREAK_30'],
  [100, 'STREAK_100'],
];
/** A monthly winner needs somebody to win against. */
const MIN_RIVALS = { animals: 5, farms: 4 };
const MIN_IMPROVEMENT = 5;

/** Badges are permanent and earned once each: the unique key makes every call safe to repeat. */
@Injectable()
export class BadgeService {
  constructor(private readonly prisma: PrismaService) {}

  /** Badges that depend on the current state. */
  async award(
    farmId: string,
    herd: RatedAnimal[],
    farm: FarmRating,
    now: Date,
  ): Promise<void> {
    const rows: Prisma.RatingBadgeCreateManyInput[] = [];
    for (const a of herd) {
      const { sicknesses } = a.facts;
      const healthySince = Math.max(
        a.inHerdSince.getTime(),
        ...sicknesses.map((s) => (s.closedDate ?? now).getTime()),
      );
      // Only rated animals: an animal nobody keeps records on is not "healthy", it is unknown.
      if (
        a.rating.score !== null &&
        now.getTime() - healthySince >= 90 * DAY_MS
      )
        rows.push(this.row(farmId, 'HEALTHY_90', a.id, a.id));
      if (
        a.calving?.healthy &&
        now.getTime() - a.calving.date.getTime() <= 60 * DAY_MS
      )
        rows.push(
          this.row(
            farmId,
            'HEALTHY_CALVING',
            `${a.id}:${a.calving.date.toISOString().slice(0, 10)}`,
            a.id,
          ),
        );
    }
    for (const [days, code] of STREAKS)
      if (farm.streakDays >= days) rows.push(this.row(farmId, code, farmId));
    await this.save(rows);
  }

  /** Monthly badges, given once the month is over and its rows no longer change. */
  async closeSeason(farmId: string, month: string): Promise<void> {
    const rows: Prisma.RatingBadgeCreateManyInput[] = [];

    const milkers = await this.prisma.animalRatingMonth.findMany({
      where: { farmId, month, litresPerDay: { not: null } },
      orderBy: [{ litresPerDay: 'desc' }, { cattleId: 'asc' }],
      take: MIN_RIVALS.animals,
      select: { cattleId: true },
    });
    if (milkers.length === MIN_RIVALS.animals)
      rows.push(this.row(farmId, 'TOP_MILKER', month, milkers[0].cattleId));

    const [best] = await this.prisma.$queryRaw<
      { cattleId: string; gain: number }[]
    >`
      SELECT n."cattleId", n."score" - o."score" AS gain
      FROM "AnimalRatingMonth" n
      JOIN "AnimalRatingMonth" o ON o."cattleId" = n."cattleId" AND o."month" = ${previousSeason(month)}
      WHERE n."farmId" = ${farmId} AND n."month" = ${month} AND n."category" = o."category"
        AND n."score" IS NOT NULL AND o."score" IS NOT NULL
      ORDER BY gain DESC, n."cattleId" LIMIT 1`;
    if (best && best.gain >= MIN_IMPROVEMENT)
      rows.push(this.row(farmId, 'MOST_IMPROVED', month, best.cattleId));

    // The same places the board shows, so equal scores do not hand out extra badges.
    const [own] = await this.prisma.$queryRaw<
      { place: number; total: number }[]
    >`
      SELECT place, total FROM (
        SELECT r."farmId", (ROW_NUMBER() OVER (ORDER BY ${FARM_PLACE_ORDER}))::int AS place, COUNT(*) OVER ()::int AS total
        FROM "FarmRatingMonth" r JOIN "Farm" f ON f."id" = r."farmId"
        WHERE r."month" = ${month} AND r."score" IS NOT NULL AND f."deletedAt" IS NULL
          AND r."herdSize" = (SELECT "herdSize" FROM "FarmRatingMonth" WHERE "farmId" = ${farmId} AND "month" = ${month})
          AND EXISTS (SELECT 1 FROM "ScoreboardParticipation" p WHERE p."farmId" = r."farmId")
      ) ranked WHERE "farmId" = ${farmId}`;
    if (own && own.total >= MIN_RIVALS.farms && own.place <= 3)
      rows.push(this.row(farmId, 'SEASON_TOP3', month));
    await this.save(rows);
  }

  private row(
    farmId: string,
    code: BadgeCode,
    subjectKey: string,
    cattleId?: string,
  ): Prisma.RatingBadgeCreateManyInput {
    return { farmId, code, subjectKey, cattleId };
  }

  private async save(rows: Prisma.RatingBadgeCreateManyInput[]) {
    if (rows.length)
      await this.prisma.ratingBadge.createMany({
        data: rows,
        skipDuplicates: true,
      });
  }
}
