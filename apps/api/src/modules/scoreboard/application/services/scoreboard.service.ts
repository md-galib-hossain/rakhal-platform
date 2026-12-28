import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { LoggerService } from 'src/core/logger/logger/logger.service';
import { AqrRatingService } from 'src/modules/rating/application/aqr-rating.service';
import {
  ANIMAL_PLACE_ORDER,
  FARM_PLACE_ORDER,
} from 'src/modules/rating/application/place-order';
import {
  previousSeason,
  seasonDaysLeft,
  seasonOf,
} from 'src/modules/rating/application/season';
import { FARM_RULES, HerdSize } from 'src/modules/rating/domain/aqr-rules';
import { JoinScoreboardDto } from '../../presentation/dto/join-scoreboard.dto';
import {
  FarmBoardQueryDto,
  LeaderboardQueryDto,
  ScoreboardScope,
} from '../../presentation/dto/leaderboard-query.dto';

interface AnimalRow {
  rank: number;
  previousRank: number | null;
  total: number;
  cattleId: string;
  publicId: string;
  farmPublicId: string;
  farmId: string;
  score: number;
  litresPerDay: number | null;
  name: string | null;
  tagNumber: string;
  farmName: string;
  district: string | null;
}
interface FarmRow {
  rank: number;
  previousRank: number | null;
  total: number;
  farmPublicId: string;
  farmId: string;
  score: number;
  farmName: string;
  district: string | null;
}

const change = (r: { rank: number; previousRank: number | null }) =>
  r.previousRank === null ? null : r.previousRank - r.rank;

/**
 * Scoreboard (PRD §18, ADR-009). Reads the season rows `AqrRatingService` keeps.
 *
 * Own-farm views are open to every plan. The leaderboard is a deliberate **cross-tenant** read: it only contains farms
 * whose owner joined (`ScoreboardParticipation`), and shows other farms' animals by name, Rakhal ID, farm, district and
 * score only, never their internal ids, tags, litres or anything about money.
 */
@Injectable()
export class ScoreboardService {
  private readonly log: LoggerService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly ratings: AqrRatingService,
    logger: LoggerService,
  ) {
    this.log = logger.setContext(ScoreboardService.name);
  }

  async join(farmId: string, userId: string, dto: JoinScoreboardDto) {
    if (!dto.accept_data_visibility_terms) {
      throw new BadRequestException(
        'You must accept the data-visibility terms to join the leaderboard',
      );
    }
    const farm = await this.prisma.farm.findUniqueOrThrow({
      where: { id: farmId },
      select: { district: true },
    });
    if (!farm.district) {
      throw new BadRequestException(
        'Set the farm district before joining the leaderboard',
      );
    }
    const now = new Date();
    const row = await this.prisma.scoreboardParticipation.upsert({
      where: { farmId },
      create: { farmId, joinedBy: userId, acceptedTermsAt: now },
      update: { joinedBy: userId, acceptedTermsAt: now },
    });
    this.log.info('Farm joined scoreboard', { farmId });
    return { leaderboard_joined: true, visible_from: row.joinedAt };
  }

  async leave(farmId: string) {
    await this.prisma.scoreboardParticipation.deleteMany({ where: { farmId } });
    this.log.info('Farm left scoreboard', { farmId });
    return { leaderboard_joined: false };
  }

  /** The farm's own score this season, part by part, its streak and its standing. */
  async summary(farmId: string) {
    const now = new Date();
    const month = seasonOf(now);
    await this.ratings.ensureFresh(farmId, now);
    const [farm, row, previous, seasons] = await Promise.all([
      this.prisma.farm.findUniqueOrThrow({
        where: { id: farmId },
        select: {
          name: true,
          publicId: true,
          district: true,
          division: true,
          scoreboardParticipation: { select: { id: true } },
        },
      }),
      this.prisma.farmRatingMonth.findUniqueOrThrow({
        where: { farmId_month: { farmId, month } },
      }),
      this.prisma.farmRatingMonth.findUnique({
        where: { farmId_month: { farmId, month: previousSeason(month) } },
        select: { score: true },
      }),
      this.prisma.farmRatingMonth.findMany({
        where: { farmId, month: { lt: month } },
        orderBy: { month: 'desc' },
        take: 12,
        select: { month: true },
      }),
    ]);
    return {
      month,
      days_left: seasonDaysLeft(now),
      past_months: seasons.map((s) => s.month),
      farm_name: farm.name,
      farm_public_id: farm.publicId,
      district: farm.district,
      division: farm.division,
      leaderboard_joined: farm.scoreboardParticipation !== null,
      score: row.score,
      previous_score: previous?.score ?? null,
      parts: [
        { key: 'milk', points: row.milkPoints, max: FARM_RULES.milkMax },
        { key: 'health', points: row.healthPoints, max: FARM_RULES.healthMax },
        {
          key: 'breeding',
          points: row.breedingPoints,
          max: FARM_RULES.breedingMax,
        },
        {
          key: 'records',
          points: row.recordPoints,
          max: FARM_RULES.recordsMax,
        },
      ],
      litres_per_cow:
        row.litresPerCow === null
          ? null
          : Math.round(row.litresPerCow * 10) / 10,
      full_litres: FARM_RULES.fullLitres,
      logged_days: row.loggedDays,
      window_days: FARM_RULES.windowDays,
      min_logged_days: FARM_RULES.minLoggedDays,
      streak_days: row.streakDays,
      animals: row.animals,
      herd_size: row.herdSize as HerdSize,
    };
  }

  /** The farm's own animals, best first. */
  async animals(farmId: string, query: FarmBoardQueryDto) {
    await this.ratings.ensureFresh(farmId);
    const month = query.month ?? seasonOf(new Date());
    const rows = await this.animalRows(
      Prisma.sql`r."farmId" = ${farmId}`,
      month,
      query,
    );
    return {
      month,
      category: query.category,
      entries: rows.map((r) => this.animalEntry(r, farmId)),
      meta: this.meta(query, rows),
    };
  }

  async badges(farmId: string) {
    await this.ratings.ensureFresh(farmId);
    const rows = await this.prisma.ratingBadge.findMany({
      where: { farmId },
      orderBy: [{ earnedAt: 'desc' }, { id: 'asc' }],
      take: 100,
      select: {
        code: true,
        subjectKey: true,
        earnedAt: true,
        cattle: { select: { id: true, name: true, tagNumber: true } },
      },
    });
    return {
      entries: rows.map((b) => ({
        code: b.code,
        key: b.subjectKey,
        earned_at: b.earnedAt,
        cattle_id: b.cattle?.id ?? null,
        name: b.cattle ? (b.cattle.name ?? b.cattle.tagNumber) : null,
      })),
    };
  }

  async leaderboard(farmId: string, query: LeaderboardQueryDto) {
    await this.ratings.ensureFresh(farmId);
    const month = query.month ?? seasonOf(new Date());
    const scope = await this.scopeSql(farmId, query.scope);
    const common = { scope: query.scope, view: query.view, month };
    if (query.view === 'top_firms') {
      const size =
        query.herd_size ??
        (
          await this.prisma.farmRatingMonth.findUnique({
            where: { farmId_month: { farmId, month } },
            select: { herdSize: true },
          })
        )?.herdSize ??
        '1-10';
      const [rows, own] = await Promise.all([
        this.farmRows(scope, month, size, query),
        this.farmRows(scope, month, size, query, farmId),
      ]);
      return {
        ...common,
        herd_size: size as HerdSize,
        entries: rows.map((r) => this.farmEntry(r, farmId)),
        own: own.map((r) => this.farmEntry(r, farmId)),
        meta: this.meta(query, rows),
      };
    }
    // Animals compete only from farms that keep enough records to be ranked themselves.
    const where = Prisma.sql`${scope} AND EXISTS (
      SELECT 1 FROM "FarmRatingMonth" fr
      WHERE fr."farmId" = r."farmId" AND fr."month" = r."month" AND fr."score" IS NOT NULL)`;
    const [rows, own] = await Promise.all([
      this.animalRows(where, month, query),
      this.animalRows(where, month, query, farmId),
    ]);
    return {
      ...common,
      category: query.category,
      entries: rows.map((r) => this.animalEntry(r, farmId)),
      own: own.map((r) => this.animalEntry(r, farmId)),
      meta: this.meta(query, rows),
    };
  }

  // ---- queries ------------------------------------------------------------

  /** Joined farms, narrowed to the viewer's own district or division. */
  private async scopeSql(farmId: string, scope: ScoreboardScope) {
    const joined = Prisma.sql`f."deletedAt" IS NULL AND EXISTS (
      SELECT 1 FROM "ScoreboardParticipation" p WHERE p."farmId" = f."id")`;
    if (scope === 'national') return joined;
    const me = await this.prisma.farm.findUniqueOrThrow({
      where: { id: farmId },
      select: { district: true, division: true },
    });
    const place = scope === 'district' ? me.district : me.division;
    // `= NULL` matches nothing: a farm without a district sees an empty list, not everyone.
    return scope === 'district'
      ? Prisma.sql`${joined} AND f."district" = ${place}`
      : Prisma.sql`${joined} AND f."division" = ${place}`;
  }

  /** A page of ranked animals, or the best three of `ownFarmId` with their rank in the same list. */
  private animalRows(
    where: Prisma.Sql,
    month: string,
    q: FarmBoardQueryDto,
    ownFarmId?: string,
  ) {
    const ranked = (m: string) => Prisma.sql`
      SELECT r."cattleId", r."farmId", r."score", r."litresPerDay",
             (ROW_NUMBER() OVER (ORDER BY ${ANIMAL_PLACE_ORDER}))::int AS rank, COUNT(*) OVER ()::int AS total
      FROM "AnimalRatingMonth" r JOIN "Farm" f ON f."id" = r."farmId"
      WHERE r."month" = ${m} AND r."category" = ${q.category} AND r."score" IS NOT NULL AND ${where}`;
    return this.prisma.$queryRaw<AnimalRow[]>`
      WITH cur AS (${ranked(month)}), prev AS (${ranked(previousSeason(month))})
      SELECT cur.*, prev.rank AS "previousRank", c."name", c."tagNumber", c."publicId",
        f."publicId" AS "farmPublicId", f."name" AS "farmName", f."district"
      FROM cur
      LEFT JOIN prev ON prev."cattleId" = cur."cattleId"
      JOIN "Cattle" c ON c."id" = cur."cattleId"
      JOIN "Farm" f ON f."id" = cur."farmId"
      ${ownFarmId ? Prisma.sql`WHERE cur."farmId" = ${ownFarmId}` : Prisma.empty}
      ORDER BY cur.rank
      ${this.window(q, ownFarmId)}`;
  }

  private farmRows(
    where: Prisma.Sql,
    month: string,
    herdSize: string,
    q: FarmBoardQueryDto,
    ownFarmId?: string,
  ) {
    const ranked = (m: string) => Prisma.sql`
      SELECT r."farmId", r."score", f."publicId" AS "farmPublicId", f."name" AS "farmName", f."district",
             (ROW_NUMBER() OVER (ORDER BY ${FARM_PLACE_ORDER}))::int AS rank, COUNT(*) OVER ()::int AS total
      FROM "FarmRatingMonth" r JOIN "Farm" f ON f."id" = r."farmId"
      WHERE r."month" = ${m} AND r."herdSize" = ${herdSize} AND r."score" IS NOT NULL AND ${where}`;
    return this.prisma.$queryRaw<FarmRow[]>`
      WITH cur AS (${ranked(month)}), prev AS (${ranked(previousSeason(month))})
      SELECT cur.*, prev.rank AS "previousRank"
      FROM cur LEFT JOIN prev ON prev."farmId" = cur."farmId"
      ${ownFarmId ? Prisma.sql`WHERE cur."farmId" = ${ownFarmId}` : Prisma.empty}
      ORDER BY cur.rank
      ${this.window(q, ownFarmId)}`;
  }

  private window(q: FarmBoardQueryDto, ownFarmId?: string) {
    return ownFarmId
      ? Prisma.sql`LIMIT 3`
      : Prisma.sql`LIMIT ${q.per_page} OFFSET ${(q.page - 1) * q.per_page}`;
  }

  // ---- shapes -------------------------------------------------------------

  private animalEntry(r: AnimalRow, viewer: string) {
    const own = r.farmId === viewer;
    return {
      rank: r.rank,
      /** Places gained since last month; null = not ranked then. */
      rank_change: change(r),
      /** The tag stands in for a missing name on the own farm only; null for others. */
      public_id: r.publicId,
      farm_public_id: r.farmPublicId,
      name: r.name ?? (own ? r.tagNumber : null),
      farm_name: r.farmName,
      district: r.district,
      score: r.score,
      is_own: own,
      cattle_id: own ? r.cattleId : null,
      tag: own ? r.tagNumber : null,
      litres_per_day: own ? r.litresPerDay : null,
    };
  }

  private farmEntry(r: FarmRow, viewer: string) {
    return {
      rank: r.rank,
      rank_change: change(r),
      farm_public_id: r.farmPublicId,
      farm_name: r.farmName,
      district: r.district,
      score: r.score,
      is_own: r.farmId === viewer,
    };
  }

  private meta(q: FarmBoardQueryDto, rows: { total: number }[]) {
    return {
      page: q.page,
      per_page: q.per_page,
      total: rows[0]?.total ?? 0,
      has_more: (rows[0]?.total ?? 0) > q.page * q.per_page,
    };
  }
}
