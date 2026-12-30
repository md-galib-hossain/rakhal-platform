import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FarmProfile } from '@prisma/client';
import {
  CursorPaginationQueryDto,
  getCursorArgs,
  toCursorPage,
} from 'src/common/pagination';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { UpdateSharingDto } from '../presentation/dto/farm-profile.dto';

/** Raise when what a published profile shows changes meaning: farms then have to accept again. */
export const SHARING_CONSENT_VERSION = 1;

/** The farm's own side: what it shares, and who follows it. */
@Injectable()
export class SharingService {
  constructor(private readonly prisma: PrismaService) {}

  async get(farmId: string) {
    const [farm, row, followers] = await Promise.all([
      this.prisma.farm.findUniqueOrThrow({
        where: { id: farmId },
        select: { publicId: true },
      }),
      this.prisma.farmProfile.findUnique({ where: { farmId } }),
      this.prisma.farmFollow.count({
        where: { farmId, blockedAt: null, follower: { deletedAt: null } },
      }),
    ]);
    return { public_id: farm.publicId, ...shape(row), followers };
  }

  async update(farmId: string, userId: string, dto: UpdateSharingDto) {
    if (dto.published && !dto.accept_data_visibility_terms) {
      throw new BadRequestException(
        'You must accept the data-visibility terms to publish the farm profile',
      );
    }
    const now = new Date();
    const data = {
      shareAnimals: dto.share_animals,
      shareMilk: dto.share_milk,
      shareKpis: dto.share_kpis,
      shareAchievements: dto.share_achievements,
      shareRank: dto.share_rank,
      ...(dto.published === true && {
        publishedAt: now,
        consentAt: now,
        consentBy: userId,
        consentVersion: SHARING_CONSENT_VERSION,
      }),
      ...(dto.published === false && { publishedAt: null }),
    };
    await this.prisma.farmProfile.upsert({
      where: { farmId },
      create: { farmId, ...data },
      update: data,
    });
    return this.get(farmId);
  }

  /** Names only: a follower's account, email and own farms stay private. */
  async followers(farmId: string, query: CursorPaginationQueryDto) {
    const rows = await this.prisma.farmFollow.findMany({
      where: { farmId, follower: { deletedAt: null } },
      orderBy: [{ createdAt: query.sortOrder }, { id: query.sortOrder }],
      ...getCursorArgs(query),
      select: {
        id: true,
        createdAt: true,
        blockedAt: true,
        follower: { select: { name: true } },
      },
    });
    const page = toCursorPage(rows, query);
    return {
      ...page,
      items: page.items.map((f) => ({
        id: f.id,
        name: f.follower.name,
        followed_at: f.createdAt,
        blocked: f.blockedAt !== null,
      })),
    };
  }

  async setBlocked(farmId: string, followId: string, blocked: boolean) {
    const { count } = await this.prisma.farmFollow.updateMany({
      where: { id: followId, farmId },
      data: { blockedAt: blocked ? new Date() : null },
    });
    if (count === 0) throw new NotFoundException('Follower not found');
    return { blocked };
  }
}

function shape(row: FarmProfile | null) {
  return {
    published: !!row?.publishedAt,
    /** Published under older terms: hidden from others until accepted again. */
    needs_acceptance:
      !!row?.publishedAt && row.consentVersion !== SHARING_CONSENT_VERSION,
    blocked_by_admin: !!row?.blockedAt,
    share_animals: row?.shareAnimals ?? false,
    share_milk: row?.shareMilk ?? false,
    share_kpis: row?.shareKpis ?? false,
    share_achievements: row?.shareAchievements ?? false,
    share_rank: row?.shareRank ?? false,
  };
}
