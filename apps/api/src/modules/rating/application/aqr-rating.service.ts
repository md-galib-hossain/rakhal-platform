import { Injectable, NotFoundException } from '@nestjs/common';
import { HerdStatus, Prisma } from '@prisma/client';
import { FarmClockService } from 'src/common/farm-time/farm-clock.service';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { LoggerService } from 'src/core/logger/logger/logger.service';
import { activeHerd } from 'src/modules/cattle/domain/herd-scope';
import { RULE_BOOK } from '../domain/aqr-rules';
import { AnimalRating, rateAnimal } from '../domain/rate-animal';
import { rateFarm } from '../domain/rate-farm';
import { BadgeService } from './badge.service';
import { HerdFacts, RatingFactsLoader } from './rating-facts.loader';
import { previousSeason, seasonOf } from './season';

const DAY_MS = 86_400_000;
/** The nightly run only touches farms that logged milk in this many days (or joined the leaderboard). */
const ACTIVE_FARM_DAYS = 35;

export interface RatedAnimal extends HerdFacts {
  rating: AnimalRating;
}

/**
 * AQR (ADR-009). The only writer of `Cattle.aqrScore`. A rating is always recomputed from the farm's records, so it can
 * be refreshed at any time, by anyone, any number of times, with the same result:
 *  - every night for active farms (`sweepAll`, inside the existing 05:00 run),
 *  - for one animal right after a health or breeding record changes, and whenever her score is opened,
 *  - for the whole farm the first time its scoreboard is opened that day.
 */
@Injectable()
export class AqrRatingService {
  private readonly log: LoggerService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly loader: RatingFactsLoader,
    private readonly badges: BadgeService,
    private readonly clock: FarmClockService,
    logger: LoggerService,
  ) {
    this.log = logger.setContext(AqrRatingService.name);
  }

  async sweepAll(now = new Date()): Promise<number> {
    const [logging, joined] = await Promise.all([
      this.prisma.milkLogEntry.findMany({
        where: {
          logDate: {
            gte: new Date(now.getTime() - ACTIVE_FARM_DAYS * DAY_MS),
            lte: now,
          },
          farm: { deletedAt: null },
        },
        distinct: ['farmId'],
        select: { farmId: true },
      }),
      this.prisma.scoreboardParticipation.findMany({
        where: { farm: { deletedAt: null } },
        select: { farmId: true },
      }),
    ]);
    const farmIds = new Set([...logging, ...joined].map((f) => f.farmId));
    let refreshed = 0;
    for (const farmId of farmIds) {
      try {
        await this.refreshFarm(farmId, now);
        refreshed++;
      } catch (err) {
        this.log.error('AQR refresh failed for a farm', {
          farmId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    return refreshed;
  }

  /** Refreshes the farm unless that already happened today. */
  async ensureFresh(farmId: string, now = new Date()): Promise<void> {
    const today = await this.clock.todayStart(farmId);
    const row = await this.prisma.farmRatingMonth.findUnique({
      where: { farmId_month: { farmId, month: seasonOf(now) } },
      select: { ratedOn: true },
    });
    if (row?.ratedOn.getTime() !== today.getTime())
      await this.refreshFarm(farmId, now);
  }

  async refreshFarm(farmId: string, now = new Date()): Promise<void> {
    const today = await this.clock.todayStart(farmId);
    const month = seasonOf(now);
    const [herd, milkDays, isRunning] = await Promise.all([
      this.rate(farmId, today, now),
      this.loader.milkDays(farmId, today),
      this.prisma.farmRatingMonth.count({ where: { farmId, month } }),
    ]);
    const farm = rateFarm({
      today,
      animals: herd.length,
      milkingCows: herd.filter((a) => a.milking).length,
      ratings: herd.map((a) => a.rating),
      milkDays,
    });
    const row = {
      score: farm.score,
      milkPoints: farm.milk,
      healthPoints: farm.health,
      breedingPoints: farm.breeding,
      recordPoints: farm.records,
      litresPerCow: farm.litresPerCow,
      loggedDays: farm.loggedDays,
      streakDays: farm.streakDays,
      animals: herd.length,
      herdSize: farm.herdSize,
      ratedOn: today,
    };
    await this.store(farmId, month, today, herd, true);
    // First refresh of a month: last month is final now, so its monthly badges can be given.
    if (!isRunning)
      await this.badges.closeSeason(farmId, previousSeason(month));
    await this.badges.award(farmId, herd, farm, now);
    // Written last: `ensureFresh` trusts this row, so a failure above is retried on the next read.
    await this.prisma.farmRatingMonth.upsert({
      where: { farmId_month: { farmId, month } },
      create: { farmId, month, ...row },
      update: row,
    });
  }

  /** Re-rates some animals right away. Never throws: a rating must not fail the record that triggered it. */
  async refreshAnimals(farmId: string, cattleIds: string[]): Promise<void> {
    try {
      const now = new Date();
      const today = await this.clock.todayStart(farmId);
      const herd = await this.rate(farmId, today, now, cattleIds);
      await this.store(farmId, seasonOf(now), today, herd, false);
      // Not in the herd any more (sold, died, removed): no score.
      const inHerd = new Set(herd.map((a) => a.id));
      const gone = cattleIds.filter((id) => !inHerd.has(id));
      if (gone.length)
        await this.prisma.cattle.updateMany({
          where: { farmId, id: { in: gone } },
          data: { aqrScore: null },
        });
    } catch (err) {
      this.log.error('AQR refresh failed for animals', {
        farmId,
        cattleIds,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  /** One animal's score with every reason behind it, plus the rule book. */
  async breakdown(farmId: string, cattleId: string) {
    const cattle = await this.prisma.cattle.findFirst({
      where: { id: cattleId, farmId, deletedAt: null },
      select: {
        id: true,
        publicId: true,
        name: true,
        tagNumber: true,
        herdStatus: true,
      },
    });
    if (!cattle) throw new NotFoundException('Cattle not found');
    const now = new Date();
    const month = seasonOf(now);
    const today = await this.clock.todayStart(farmId);
    const [animal] =
      cattle.herdStatus === HerdStatus.ACTIVE
        ? await this.rate(farmId, today, now, [cattleId])
        : [];
    // Keep the lists in step with what this screen shows.
    if (animal) await this.store(farmId, month, today, [animal], false);
    const [previous, badges] = await Promise.all([
      this.prisma.animalRatingMonth.findUnique({
        where: { cattleId_month: { cattleId, month: previousSeason(month) } },
        select: { month: true, score: true },
      }),
      this.prisma.ratingBadge.findMany({
        where: { farmId, cattleId },
        orderBy: { earnedAt: 'desc' },
        take: 20,
        select: { code: true, subjectKey: true, earnedAt: true },
      }),
    ]);
    const rating: AnimalRating = animal?.rating ?? {
      category: null,
      score: null,
      missing: { code: 'not_in_herd', params: {} },
      parts: [],
      tie: null,
    };
    return {
      cattle_id: cattle.id,
      name: cattle.name ?? cattle.tagNumber,
      tag: cattle.tagNumber,
      public_id: cattle.publicId,
      category: rating.category,
      score: rating.score,
      missing: rating.missing,
      parts: rating.parts,
      previous_month: previous?.score != null ? previous : null,
      badges: badges.map((b) => ({
        code: b.code,
        key: b.subjectKey,
        earned_at: b.earnedAt,
      })),
      rated_on: today.toISOString().slice(0, 10),
      rules: RULE_BOOK,
    };
  }

  // ---- helpers ------------------------------------------------------------

  private async rate(
    farmId: string,
    today: Date,
    now: Date,
    ids?: string[],
  ): Promise<RatedAnimal[]> {
    const herd = await this.loader.herd(farmId, today, now, ids);
    return herd.map((a) => ({ ...a, rating: rateAnimal(a.facts, now) }));
  }

  /**
   * Writes the scores in two set-based statements. Raw SQL on purpose: one round trip for any herd size, and
   * `Cattle.updatedAt` keeps meaning "someone edited this animal".
   */
  private async store(
    farmId: string,
    month: string,
    today: Date,
    herd: RatedAnimal[],
    wholeFarm: boolean,
  ): Promise<void> {
    const ratedOn = today.toISOString().slice(0, 10);
    const ids = herd.map((a) => a.id);
    const scores = herd.map((a) => a.rating.score);
    const rated = herd.filter((a) => a.rating.score !== null);
    await this.prisma.$transaction([
      this.prisma.$executeRaw`
        UPDATE "Cattle" c SET "aqrScore" = v.score
        FROM unnest(${ids}::text[], ${scores}::float8[]) AS v(id, score)
        WHERE c."id" = v.id AND c."farmId" = ${farmId} AND c."aqrScore" IS DISTINCT FROM v.score`,
      // Rated earlier this month, no score now. For a whole-farm run that includes animals that left the herd.
      this.prisma.animalRatingMonth.updateMany({
        where: {
          farmId,
          month,
          score: { not: null },
          // Whole farm: clear all, the insert below puts the rated ones back in the same transaction.
          ...(wholeFarm ? {} : { cattleId: { in: ids } }),
        },
        data: {
          score: null,
          litresPerDay: null,
          tieMerit: null,
          tieRecords: null,
        },
      }),
      this.prisma.$executeRaw`
        INSERT INTO "AnimalRatingMonth" ("cattleId", "month", "farmId", "category", "score", "litresPerDay", "tieMerit", "tieRecords", "ratedOn")
        SELECT v.id, ${month}, ${farmId}, v.category, v.score, v.litres, v.merit, v.records, ${ratedOn}::date
        FROM unnest(
          ${rated.map((a) => a.id)}::text[],
          ${rated.map((a) => a.rating.category)}::text[],
          ${rated.map((a) => a.rating.score)}::float8[],
          ${rated.map((a) => litresOf(a))}::float8[],
          ${rated.map((a) => a.rating.tie?.merit ?? null)}::float8[],
          ${rated.map((a) => a.rating.tie?.records ?? null)}::int[]
        ) AS v(id, category, score, litres, merit, records)
        ON CONFLICT ("cattleId", "month") DO UPDATE SET
          "farmId" = EXCLUDED."farmId", "category" = EXCLUDED."category", "score" = EXCLUDED."score",
          "litresPerDay" = EXCLUDED."litresPerDay", "tieMerit" = EXCLUDED."tieMerit", "tieRecords" = EXCLUDED."tieRecords",
          "ratedOn" = EXCLUDED."ratedOn"`,
    ]);
  }
}

/** Litres/day of a cow in milk; a dry cow has none now. */
function litresOf(a: RatedAnimal): number | null {
  const line = a.rating.parts
    .find((p) => p.key === 'milk')
    ?.lines.find((l) => l.code === 'milk_yield');
  return line ? Number(line.params.litres) : null;
}

/** Scores the animals ended last season with. Used for every "vs last month" figure. */
export async function previousMonthScores(
  prisma: PrismaService,
  farmId: string,
  cattleId?: string,
): Promise<Map<string, number>> {
  const where: Prisma.AnimalRatingMonthWhereInput = {
    farmId,
    month: previousSeason(seasonOf(new Date())),
    score: { not: null },
    cattle: activeHerd(farmId),
    ...(cattleId ? { cattleId } : {}),
  };
  const rows = await prisma.animalRatingMonth.findMany({
    where,
    select: { cattleId: true, score: true },
  });
  return new Map(rows.map((r) => [r.cattleId, r.score!]));
}
