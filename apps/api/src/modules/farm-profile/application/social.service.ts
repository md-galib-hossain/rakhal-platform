import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FarmStatus, MediaStatus, Prisma } from '@prisma/client';
import { localDayStart } from 'src/common/farm-time/farm-time';
import {
  CursorPaginationQueryDto,
  getCursorArgs,
  toCursorPage,
} from 'src/common/pagination';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { MediaService } from 'src/modules/media/application/services/media.service';
import { PROFILE_KEY_PREFIX } from 'src/modules/media/domain/media-key';
import { seasonOf } from 'src/modules/rating/application/season';
import { ScoreboardProfileService } from 'src/modules/scoreboard/application/services/scoreboard-profile.service';

import { SHARING_CONSENT_VERSION } from './sharing.service';

const MILK_DAYS = 30;
const TOP_ANIMALS = 5;

/** A farm others may see: live, published, not taken down. */
const VISIBLE = {
  deletedAt: null,
  status: FarmStatus.ACTIVE,
  profile: {
    is: {
      publishedAt: { not: null },
      blockedAt: null,
      consentVersion: SHARING_CONSENT_VERSION,
    },
  },
} satisfies Prisma.FarmWhereInput;

/**
 * What a logged-in person sees of a farm, and following it (ADR-010). Cross-tenant on purpose: every query here is
 * bounded by `VISIBLE` and the owner's share switches, and no response carries an internal farm or animal id.
 *
 * Hidden, unpublished, blocked and unknown farms all answer the same 404.
 */
@Injectable()
export class SocialService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
    private readonly scoreboard: ScoreboardProfileService,
  ) {}

  async view(userId: string, viewerFarmId: string, publicId: string) {
    const farm = await this.findVisible(userId, publicId);
    const share = farm.profile;
    const [logo, cover, followers, follow, rank, badges, animals, milk, kpis] =
      await Promise.all([
        this.picture(farm.id, farm.logoAssetId),
        this.picture(farm.id, farm.coverAssetId),
        this.prisma.farmFollow.count({
          where: {
            farmId: farm.id,
            blockedAt: null,
            follower: { deletedAt: null },
          },
        }),
        this.prisma.farmFollow.findUnique({
          where: {
            followerId_farmId: { followerId: userId, farmId: farm.id },
          },
          select: { id: true },
        }),
        share.shareRank ? this.rank(viewerFarmId, publicId) : null,
        share.shareAchievements
          ? this.scoreboard.badges({ farmId: farm.id })
          : null,
        share.shareAnimals ? this.animals(farm.id, share.shareMilk) : null,
        share.shareMilk ? this.milk(farm.id, farm.timezone) : null,
        share.shareKpis ? this.kpis(farm.id) : null,
      ]);
    return {
      public_id: farm.publicId,
      name: farm.name,
      description: farm.description,
      division: farm.division,
      district: farm.district,
      upazila: farm.upazila,
      logo,
      cover,
      followers,
      is_following: follow !== null,
      is_own: farm.id === viewerFarmId,
      // Null = the farm does not share this part.
      rank,
      achievements: badges,
      animals,
      milk,
      kpis,
    };
  }

  async follow(userId: string, publicId: string) {
    const farm = await this.findVisible(userId, publicId);
    const member = await this.prisma.farmMember.findUnique({
      where: { farmId_userId: { farmId: farm.id, userId } },
      select: { id: true },
    });
    if (member || farm.ownerId === userId) {
      throw new BadRequestException('You cannot follow your own farm');
    }
    await this.prisma.farmFollow.upsert({
      where: { followerId_farmId: { followerId: userId, farmId: farm.id } },
      create: { followerId: userId, farmId: farm.id },
      update: {},
    });
    return { following: true };
  }

  /** Works whatever the farm's profile now shows. A block row stays, or unfollow-then-follow would undo the block. */
  async unfollow(userId: string, publicId: string) {
    await this.prisma.farmFollow.deleteMany({
      where: { followerId: userId, blockedAt: null, farm: { publicId } },
    });
    return { following: false };
  }

  async following(userId: string, query: CursorPaginationQueryDto) {
    const rows = await this.prisma.farmFollow.findMany({
      where: { followerId: userId, blockedAt: null, farm: VISIBLE },
      orderBy: [{ createdAt: query.sortOrder }, { id: query.sortOrder }],
      ...getCursorArgs(query),
      select: {
        id: true,
        farm: {
          select: {
            id: true,
            publicId: true,
            name: true,
            district: true,
            logoAssetId: true,
          },
        },
      },
    });
    const page = toCursorPage(rows, query);
    return {
      ...page,
      items: await Promise.all(
        page.items.map(async ({ farm }) => ({
          public_id: farm.publicId,
          name: farm.name,
          district: farm.district,
          logo: await this.picture(farm.id, farm.logoAssetId),
        })),
      ),
    };
  }

  private async findVisible(userId: string, publicId: string) {
    const farm = await this.prisma.farm.findFirst({
      where: {
        publicId,
        ...VISIBLE,
        followers: {
          none: { followerId: userId, blockedAt: { not: null } },
        },
      },
      include: { profile: true },
    });
    if (!farm?.profile) throw new NotFoundException('Farm not found');
    return { ...farm, profile: farm.profile };
  }

  /** Only pictures stored under keys without the farm id; older uploads stay private until uploaded again. */
  private async picture(farmId: string, assetId: string | null) {
    if (!assetId) return null;
    const asset = await this.prisma.mediaAsset.findFirst({
      where: { id: assetId, farmId, status: MediaStatus.READY },
    });
    const variants = asset?.variants as { thumb?: { key?: string } } | null;
    if (!asset || !variants?.thumb?.key?.startsWith(PROFILE_KEY_PREFIX)) {
      return null;
    }
    const { thumb_url, full_url } = await this.media.signUrls(asset, true);
    return { thumb_url, full_url };
  }

  /** The board's own facts, so only for a farm that also joined the Scoreboard (ADR-009 consent). */
  private async rank(viewerFarmId: string, publicId: string) {
    try {
      const p = await this.scoreboard.farm(viewerFarmId, publicId);
      return {
        month: p.month,
        score: p.score,
        rank: p.rank,
        total: p.total,
        history: p.history,
      };
    } catch (e) {
      if (e instanceof NotFoundException) return null;
      throw e;
    }
  }

  private async animals(farmId: string, withMilk: boolean) {
    const rows = await this.prisma.animalRatingMonth.findMany({
      where: {
        farmId,
        month: seasonOf(new Date()),
        score: { not: null },
        cattle: { deletedAt: null },
      },
      orderBy: [{ score: 'desc' }, { cattleId: 'asc' }],
      take: TOP_ANIMALS,
      select: {
        category: true,
        score: true,
        litresPerDay: true,
        cattle: { select: { publicId: true, name: true } },
      },
    });
    return rows.map((r) => ({
      public_id: r.cattle.publicId,
      name: r.cattle.name,
      category: r.category,
      score: r.score,
      litres_per_day: withMilk ? r.litresPerDay : null,
    }));
  }

  /** Submitted milk of the last days before today, per day. */
  private async milk(farmId: string, timezone: string) {
    const today = localDayStart(timezone);
    const from = new Date(today.getTime() - MILK_DAYS * 86_400_000);
    const rows = await this.prisma.milkLogEntry.groupBy({
      by: ['logDate', 'cattleId'],
      where: { farmId, submitted: true, logDate: { gte: from, lt: today } },
      _sum: { yieldL: true },
    });
    const days = new Map<string, { litres: number; cows: number }>();
    for (const row of rows) {
      const date = row.logDate.toISOString().slice(0, 10);
      const day = days.get(date) ?? { litres: 0, cows: 0 };
      day.litres += row._sum.yieldL ?? 0;
      day.cows += 1;
      days.set(date, day);
    }
    return [...days.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, d]) => ({
        date,
        litres: Math.round(d.litres * 10) / 10,
        cows: d.cows,
      }));
  }

  private async kpis(farmId: string) {
    const row = await this.prisma.farmRatingMonth.findUnique({
      where: { farmId_month: { farmId, month: seasonOf(new Date()) } },
    });
    if (!row) return null;
    return {
      animals: row.animals,
      litres_per_cow:
        row.litresPerCow === null
          ? null
          : Math.round(row.litresPerCow * 10) / 10,
      logged_days: row.loggedDays,
      streak_days: row.streakDays,
    };
  }
}
