import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import {
  ANIMAL_PLACE_ORDER,
  FARM_PLACE_ORDER,
} from 'src/modules/rating/application/place-order';
import {
  previousSeason,
  seasonOf,
} from 'src/modules/rating/application/season';

const MONTHS = 6;
const TOP_ANIMALS = 5;

interface SeasonRow {
  month: string;
  score: number;
  rank: number;
  total: number;
}

/**
 * What one farm may see of another by its Rakhal ID (ADR-009): exactly the facts the boards show (names, district,
 * score, rank), the last months of them, and badges. No internal ids, tags, breed, age, litres, herd size or money.
 *
 * A farm that did not join, left, or was deleted answers 404 like an ID that does not exist, so an ID cannot be used to
 * find out who uses Rakhal. The viewer's own farm follows the same rule: it sees what the others see.
 */
@Injectable()
export class ScoreboardProfileService {
  constructor(private readonly prisma: PrismaService) {}

  async farm(viewer: string, publicId: string) {
    const farm = await this.prisma.farm.findFirst({
      where: { publicId, ...ON_BOARD },
      select: { id: true, publicId: true, name: true, district: true },
    });
    if (!farm) throw new NotFoundException('Farm not found');
    const { month, months } = this.window();
    const [seasons, badges, animals] = await Promise.all([
      this.prisma.$queryRaw<SeasonRow[]>`
        SELECT "month", "score", rank, total FROM (
          SELECT r."farmId", r."month", r."score",
                 (ROW_NUMBER() OVER w)::int AS rank, COUNT(*) OVER (PARTITION BY r."month", r."herdSize")::int AS total
          FROM "FarmRatingMonth" r JOIN "Farm" f ON f."id" = r."farmId"
          WHERE r."month" IN (${Prisma.join(months)}) AND r."score" IS NOT NULL AND ${JOINED}
            AND r."herdSize" IN (SELECT "herdSize" FROM "FarmRatingMonth" WHERE "farmId" = ${farm.id})
          WINDOW w AS (PARTITION BY r."month", r."herdSize" ORDER BY ${FARM_PLACE_ORDER})
        ) ranked WHERE "farmId" = ${farm.id} ORDER BY "month" DESC`,
      this.badges({ farmId: farm.id }),
      this.prisma.$queryRaw<
        {
          publicId: string;
          name: string | null;
          category: string;
          score: number;
        }[]
      >`
        SELECT c."publicId", c."name", r."category", r."score"
        FROM "AnimalRatingMonth" r JOIN "Cattle" c ON c."id" = r."cattleId"
        WHERE r."farmId" = ${farm.id} AND c."deletedAt" IS NULL AND r."month" = ${month}
          AND r."score" IS NOT NULL AND ${FARM_RANKED}
        ORDER BY ${ANIMAL_PLACE_ORDER} LIMIT ${TOP_ANIMALS}`,
    ]);
    if (seasons.length === 0) throw new NotFoundException('Farm not found');
    return {
      public_id: farm.publicId,
      name: farm.name,
      district: farm.district,
      is_own: farm.id === viewer,
      ...this.standing(month, seasons),
      badges,
      top_animals: animals.map((a) => ({
        public_id: a.publicId,
        name: a.name,
        category: a.category,
        score: a.score,
      })),
    };
  }

  async animal(viewer: string, publicId: string) {
    const animal = await this.prisma.cattle.findFirst({
      // Sold animals keep their past months; one removed as a mistake was never there.
      where: { publicId, deletedAt: null, farm: ON_BOARD },
      select: {
        id: true,
        publicId: true,
        name: true,
        farm: {
          select: { id: true, publicId: true, name: true, district: true },
        },
      },
    });
    if (!animal) throw new NotFoundException('Animal not found');
    const { month, months } = this.window();
    const [seasons, badges] = await Promise.all([
      this.prisma.$queryRaw<(SeasonRow & { category: string })[]>`
        SELECT "month", "category", "score", rank, total FROM (
          SELECT r."cattleId", r."month", r."category", r."score",
                 (ROW_NUMBER() OVER w)::int AS rank, COUNT(*) OVER (PARTITION BY r."month", r."category")::int AS total
          FROM "AnimalRatingMonth" r JOIN "Farm" f ON f."id" = r."farmId"
          WHERE r."month" IN (${Prisma.join(months)}) AND r."score" IS NOT NULL AND ${JOINED} AND ${FARM_RANKED}
            AND r."category" IN (SELECT "category" FROM "AnimalRatingMonth" WHERE "cattleId" = ${animal.id})
          WINDOW w AS (PARTITION BY r."month", r."category" ORDER BY ${ANIMAL_PLACE_ORDER})
        ) ranked WHERE "cattleId" = ${animal.id} ORDER BY "month" DESC`,
      this.badges({ cattleId: animal.id }),
    ]);
    if (seasons.length === 0) throw new NotFoundException('Animal not found');
    return {
      public_id: animal.publicId,
      name: animal.name,
      category: seasons[0].category,
      is_own: animal.farm.id === viewer,
      farm: {
        public_id: animal.farm.publicId,
        name: animal.farm.name,
        district: animal.farm.district,
      },
      ...this.standing(month, seasons),
      badges,
    };
  }

  /** This month and the months before it, newest first. */
  private window() {
    const month = seasonOf(new Date());
    const months = [month];
    while (months.length < MONTHS)
      months.push(previousSeason(months[months.length - 1]));
    return { month, months };
  }

  /** Null score and rank = on the board before, not this month. */
  private standing(month: string, seasons: SeasonRow[]) {
    const now = seasons.find((s) => s.month === month);
    return {
      month,
      score: now?.score ?? null,
      rank: now?.rank ?? null,
      total: now?.total ?? null,
      history: seasons.map((s) => ({
        month: s.month,
        score: s.score,
        rank: s.rank,
        total: s.total,
      })),
    };
  }

  /**
   * Which badges, never when, for which animal or how often: that would show calvings and herd size. A badge the farm
   * hides on an animal does not count for that animal; the farm's profile still lists it if another animal shows it.
   */
  private async badges(where: Prisma.RatingBadgeWhereInput) {
    const rows = await this.prisma.ratingBadge.findMany({
      where,
      // One row per badge and animal: what is hidden differs between animals.
      distinct: ['code', 'cattleId'],
      orderBy: { code: 'asc' },
      select: { code: true, cattle: { select: { hiddenBadgeCodes: true } } },
    });
    const shown = rows.filter(
      (b) => !b.cattle?.hiddenBadgeCodes.includes(b.code),
    );
    return [...new Set(shown.map((b) => b.code))];
  }
}

/** Same rule twice: farms whose owner joined and that still exist. */
const ON_BOARD = {
  deletedAt: null,
  scoreboardParticipation: { isNot: null },
} satisfies Prisma.FarmWhereInput;
const JOINED = Prisma.sql`f."deletedAt" IS NULL AND EXISTS (
  SELECT 1 FROM "ScoreboardParticipation" p WHERE p."farmId" = f."id")`;
/** Animals are ranked only from farms that keep enough records to be ranked themselves. */
const FARM_RANKED = Prisma.sql`EXISTS (
  SELECT 1 FROM "FarmRatingMonth" fr
  WHERE fr."farmId" = r."farmId" AND fr."month" = r."month" AND fr."score" IS NOT NULL)`;
