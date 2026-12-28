import { Injectable } from '@nestjs/common';
import {
  CattleGender,
  HealthCareType,
  LactationStatus,
  PregnancyStatus,
  Prisma,
  ProductionStatus,
} from '@prisma/client';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { activeHerd } from 'src/modules/cattle/domain/herd-scope';
import { deriveAnimalCategory } from 'src/modules/cattle/domain/animal-category';
import {
  BREEDING_RULES,
  FARM_RULES,
  MILK_RULES,
  MISSED_CARE_RULES,
  RatingCategory,
  REPEAT_RULES,
} from '../domain/aqr-rules';
import { AnimalFacts, SicknessFact } from '../domain/rate-animal';
import { FarmMilkDay } from '../domain/rate-farm';

const DAY_MS = 86_400_000;
const back = (from: Date, days: number) =>
  new Date(from.getTime() - days * DAY_MS);
/** Longest sickness fade (90 days) plus the look-back that decides "the same disease again". */
const SICKNESS_LOOKBACK_DAYS = 90 + REPEAT_RULES.withinDays;
/** Enough history for the 100-day streak badge. */
const STREAK_LOOKBACK_DAYS = 110;

export interface HerdFacts {
  id: string;
  milking: boolean;
  inHerdSince: Date;
  facts: AnimalFacts;
  /** Latest calving, for the "healthy calving" badge. */
  calving: { date: Date; healthy: boolean } | null;
}

/** Reads everything the rating needs with a fixed number of queries, whatever the herd size. */
@Injectable()
export class RatingFactsLoader {
  constructor(private readonly prisma: PrismaService) {}

  /** `ids` narrows to some animals; animals outside the active herd are left out. */
  async herd(
    farmId: string,
    today: Date,
    now: Date,
    ids?: string[],
  ): Promise<HerdFacts[]> {
    const inHerd: Prisma.CattleWhereInput = {
      ...activeHerd(farmId),
      ...(ids ? { id: { in: ids } } : {}),
    };
    const cattle = await this.prisma.cattle.findMany({
      where: inHerd,
      orderBy: { id: 'asc' },
      select: {
        id: true,
        gender: true,
        dateOfBirth: true,
        productionStatus: true,
        sourceType: true,
        enteredHerdAt: true,
        createdAt: true,
        reproductionProfile: {
          select: { totalCalvings: true, lastCalvingDate: true },
        },
      },
    });
    if (cattle.length === 0) return [];

    const where = { cattle: inHerd };
    const yearAgo = back(now, BREEDING_RULES.fadeDays);
    const [
      settings,
      lactations,
      milk,
      sicknesses,
      missed,
      pregnancies,
      services,
      abortions,
      calvings,
      dryPeriods,
      weights,
      colostrum,
    ] = await Promise.all([
      this.prisma.farmModuleSettings.findUnique({
        where: { farmId },
        select: {
          reproDryPeriodTargetDays: true,
          cattleLifecycleWeaningDays: true,
        },
      }),
      this.prisma.lactation.findMany({
        where,
        distinct: ['cattleId'],
        orderBy: [{ cattleId: 'asc' }, { startDate: 'desc' }],
        select: {
          cattleId: true,
          startDate: true,
          status: true,
          lactationNumber: true,
          estimatedLactationNumber: true,
        },
      }),
      this.milk(farmId, today, ids),
      this.prisma.healthCase.findMany({
        where: {
          ...where,
          careType: HealthCareType.CURATIVE,
          // Closing a case also sets `deletedAt`; only a case removed as a mistake has no `closedDate`.
          OR: [
            { closedDate: null, deletedAt: null },
            { closedDate: { gte: back(now, SICKNESS_LOOKBACK_DAYS) } },
          ],
        },
        select: {
          id: true,
          cattleId: true,
          priority: true,
          condition: true,
          startDate: true,
          closedDate: true,
        },
      }),
      this.prisma.healthTask.groupBy({
        by: ['cattleId'],
        where: {
          farmId,
          ...(ids ? { cattleId: { in: ids } } : {}),
          deletedAt: null,
          planEnrollmentId: { not: null },
          taskType: { in: ['VACCINATION', 'DEWORMING'] },
          status: { in: ['PENDING', 'OVERDUE', 'MISSED'] },
          dueDateTime: {
            gte: back(now, MISSED_CARE_RULES.windowDays),
            lt: back(now, MISSED_CARE_RULES.graceDays),
          },
        },
        _count: { _all: true },
      }),
      this.prisma.pregnancy.findMany({
        where: { ...where, status: PregnancyStatus.ACTIVE },
        select: { cattleId: true },
      }),
      this.prisma.breedingEvent.findMany({
        where: {
          ...where,
          voidedAt: null,
          status: { in: ['FAILED', 'RETURNED_TO_HEAT'] },
          breedingDate: { gte: back(now, 2 * BREEDING_RULES.fadeDays) },
        },
        select: { cattleId: true, breedingDate: true },
      }),
      this.prisma.abortionEvent.findMany({
        where: { ...where, abortionDate: { gte: yearAgo } },
        orderBy: { abortionDate: 'asc' },
        select: { cattleId: true, abortionDate: true },
      }),
      this.prisma.calvingEvent.findMany({
        where: { ...where, calvingDate: { gte: yearAgo } },
        orderBy: { calvingDate: 'asc' },
        select: {
          cattleId: true,
          calvingDate: true,
          calvingEase: true,
          retainedPlacenta: true,
          calfBirths: { select: { status: true } },
        },
      }),
      this.prisma.dryPeriod.findMany({
        where,
        distinct: ['cattleId'],
        orderBy: [{ cattleId: 'asc' }, { startDate: 'desc' }],
        select: { cattleId: true, startDate: true, actualEndDate: true },
      }),
      this.weights(farmId, ids),
      this.prisma.calfColostrumRecord.groupBy({
        by: ['calfId'],
        where: { calf: inHerd },
        _min: { fedAt: true },
      }),
    ]);

    const lactationOf = new Map(lactations.map((l) => [l.cattleId, l]));
    const milkOf = new Map(milk.map((m) => [m.cattleId, m]));
    const missedOf = new Map(missed.map((m) => [m.cattleId, m._count._all]));
    const pregnant = new Set(pregnancies.map((p) => p.cattleId));
    // Both lists are oldest first, so the last write wins = most recent.
    const abortionOf = new Map(
      abortions.map((a) => [a.cattleId, a.abortionDate]),
    );
    const calvingOf = new Map(calvings.map((c) => [c.cattleId, c]));
    const stillbirthOf = new Map(
      calvings
        .filter((c) => c.calfBirths.some((b) => b.status === 'STILLBORN'))
        .map((c) => [c.cattleId, c.calvingDate]),
    );
    const dryOf = new Map(dryPeriods.map((d) => [d.cattleId, d]));
    const weightOf = new Map(weights.map((w) => [w.cattleId, w]));
    const colostrumOf = new Map(colostrum.map((c) => [c.calfId, c._min.fedAt]));
    const sickOf = new Map<string, SicknessFact[]>();
    for (const { cattleId, ...s } of sicknesses) {
      const list = sickOf.get(cattleId);
      if (list) list.push(s);
      else sickOf.set(cattleId, [s]);
    }
    const servicesOf = new Map<string, Date[]>();
    for (const s of services) {
      const list = servicesOf.get(s.cattleId);
      if (list) list.push(s.breedingDate);
      else servicesOf.set(s.cattleId, [s.breedingDate]);
    }

    return cattle.map((c) => {
      const lactation = lactationOf.get(c.id) ?? null;
      const lastCalvingDate = c.reproductionProfile?.lastCalvingDate ?? null;
      const calving = calvingOf.get(c.id);
      const dry = dryOf.get(c.id);
      const milked = milkOf.get(c.id);
      const fed = colostrumOf.get(c.id);
      return {
        id: c.id,
        milking: c.productionStatus === ProductionStatus.MILKING,
        inHerdSince: c.enteredHerdAt ?? c.createdAt,
        calving: calving
          ? {
              date: calving.calvingDate,
              healthy:
                calving.calvingEase === 'NORMAL' &&
                !calving.retainedPlacenta &&
                calving.calfBirths.length > 0 &&
                calving.calfBirths.every((b) => b.status === 'ALIVE'),
            }
          : null,
        facts: {
          category: this.category(
            {
              gender: c.gender,
              dateOfBirth: c.dateOfBirth,
              totalCalvings: c.reproductionProfile?.totalCalvings ?? 0,
              hasMilked: !!lactation || c.productionStatus !== null,
            },
            now,
            settings?.cattleLifecycleWeaningDays,
          ),
          dateOfBirth: c.dateOfBirth,
          lactation: lactation && {
            startDate: lactation.startDate,
            ended: lactation.status === LactationStatus.ENDED,
            number:
              lactation.estimatedLactationNumber ?? lactation.lactationNumber,
          },
          milk: milked
            ? {
                days: milked.days,
                litres: milked.litres,
                dropDays: milked.dropDays,
                firstDay: milked.firstDay,
                lastDay: milked.lastDay,
              }
            : null,
          sicknesses: sickOf.get(c.id) ?? [],
          missedCare: missedOf.get(c.id) ?? 0,
          pregnant: pregnant.has(c.id),
          lastCalvingDate,
          failedServices: (servicesOf.get(c.id) ?? []).filter(
            (d) => !lastCalvingDate || d > lastCalvingDate,
          ).length,
          lastAbortionDate: abortionOf.get(c.id) ?? null,
          lastStillbirthDate: stillbirthOf.get(c.id) ?? null,
          lastDryPeriod: dry
            ? this.dryPeriod(dry, lactation?.startDate ?? null, now)
            : null,
          weight: weightOf.get(c.id) ?? null,
          colostrumHours: this.colostrumHours(c.dateOfBirth, fed ?? null),
          purchased: c.sourceType === 'PURCHASED',
          dryTargetDays: settings?.reproDryPeriodTargetDays ?? 60,
        },
      };
    });
  }

  /**
   * Farm-wide litres per day, with whether each day was logged on time. Rows are grouped by calendar day: some old
   * `logDate` values carry a time of day, and grouping by the raw value counted one day several times.
   */
  async milkDays(farmId: string, today: Date): Promise<FarmMilkDay[]> {
    return this.prisma.$queryRaw<FarmMilkDay[]>`
      SELECT date_trunc('day', "logDate") AS day,
             SUM("yieldL")::float8 AS litres,
             MIN("createdAt") < date_trunc('day', MIN("logDate")) + make_interval(days => ${FARM_RULES.onTimeDays + 1}::int) AS "onTime"
      FROM "MilkLogEntry"
      WHERE "farmId" = ${farmId}
        AND "logDate" >= ${back(today, STREAK_LOOKBACK_DAYS)}
        AND "logDate" < ${back(today, -1)}
      GROUP BY 1`;
  }

  // ---- helpers ------------------------------------------------------------

  private category(
    c: {
      gender: CattleGender;
      dateOfBirth: Date | null;
      totalCalvings: number;
      hasMilked: boolean;
    },
    now: Date,
    weaningDays?: number,
  ): RatingCategory | null {
    // A bought cow can be in milk with no calving on record here: she is still a cow.
    if (c.gender === CattleGender.FEMALE && c.hasMilked) return 'COW';
    const category = deriveAnimalCategory({ ...c, now, weaningDays });
    return category === 'BULL' || category === 'STEER' ? null : category;
  }

  /** A dry period nobody closed ends when the next lactation starts. */
  private dryPeriod(
    d: { startDate: Date; actualEndDate: Date | null },
    lactationStart: Date | null,
    now: Date,
  ) {
    const end =
      d.actualEndDate ??
      (lactationStart && lactationStart > d.startDate ? lactationStart : null);
    return {
      days: Math.floor(
        ((end ?? now).getTime() - d.startDate.getTime()) / DAY_MS,
      ),
      ended: end !== null,
    };
  }

  /**
   * Hours from birth to first colostrum. A birth stored as a bare date (midnight UTC) has no known hour, so it is
   * judged by day: same day counts as at once, next day as late.
   */
  private colostrumHours(born: Date | null, fed: Date | null): number | null {
    if (!born || !fed) return null;
    const hours = (fed.getTime() - born.getTime()) / 3_600_000;
    if (born.getTime() % DAY_MS !== 0) return Math.max(0, hours);
    return hours < 24 ? 0 : hours < 48 ? 24 : hours;
  }

  /**
   * One row per animal: litres in the rolling window for a running lactation, or the whole last lactation once it
   * ended. Today is left out (its sessions are not finished), and so are the colostrum days.
   */
  private milk(farmId: string, today: Date, ids?: string[]) {
    const only = ids
      ? Prisma.sql`AND c."id" IN (${Prisma.join(ids)})`
      : Prisma.empty;
    return this.prisma.$queryRaw<
      {
        cattleId: string;
        days: number;
        litres: number;
        dropDays: number;
        firstDay: Date;
        lastDay: Date;
      }[]
    >`
      WITH span AS (
        SELECT c."id" AS "cattleId",
               GREATEST(
                 l."startDate" + make_interval(days => ${MILK_RULES.skipFirstDays}::int),
                 CASE WHEN l."status" = 'ENDED' THEN l."startDate" ELSE ${back(today, MILK_RULES.windowDays)}::timestamp END
               ) AS "from",
               CASE WHEN l."status" = 'ENDED' THEN LEAST(l."endDate", ${today}::timestamp) ELSE ${today}::timestamp END AS "to"
        FROM "Cattle" c
        LEFT JOIN LATERAL (
          SELECT "startDate", "endDate", "status" FROM "Lactation"
          WHERE "cattleId" = c."id" ORDER BY "startDate" DESC LIMIT 1
        ) l ON TRUE
        WHERE c."farmId" = ${farmId} AND c."herdStatus" = 'ACTIVE' AND c."deletedAt" IS NULL ${only}
      ), per_day AS (
        SELECT m."cattleId", date_trunc('day', m."logDate") AS "logDate", SUM(m."yieldL") AS litres, BOOL_OR(m."anomalyFlag") AS dropped
        FROM span s
        JOIN "MilkLogEntry" m
          ON m."cattleId" = s."cattleId" AND m."logDate" >= s."from" AND m."logDate" < s."to"
        GROUP BY 1, 2
      )
      SELECT "cattleId",
             COUNT(*)::int AS days,
             SUM(litres)::float8 AS litres,
             COUNT(*) FILTER (WHERE dropped)::int AS "dropDays",
             MIN("logDate") AS "firstDay",
             MAX("logDate") AS "lastDay"
      FROM per_day GROUP BY "cattleId"`;
  }

  /** Latest weight per animal; calves have their own weight table. */
  private weights(farmId: string, ids?: string[]) {
    const only = ids
      ? Prisma.sql`AND c."id" IN (${Prisma.join(ids)})`
      : Prisma.empty;
    return this.prisma.$queryRaw<
      { cattleId: string; kg: number; date: Date }[]
    >`
      SELECT DISTINCT ON (w."cattleId") w."cattleId", w.kg, w.date
      FROM (
        SELECT "cattleId", "weightKg"::float8 AS kg, "recordedDate" AS date FROM "WeightRecord"
        UNION ALL
        SELECT "calfId", "weightKg"::float8, "measuredDate" FROM "CalfWeightRecord"
      ) w
      JOIN "Cattle" c ON c."id" = w."cattleId"
      WHERE c."farmId" = ${farmId} ${only}
      ORDER BY w."cattleId", w.date DESC`;
  }
}
