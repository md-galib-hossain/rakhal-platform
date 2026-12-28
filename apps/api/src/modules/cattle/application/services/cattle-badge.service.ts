import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { ANIMAL_BADGE_CODES } from 'src/modules/rating/application/badge.service';

/** The badges one animal has earned (awarded by the rating module) and which of them the farm shows. */
@Injectable()
export class CattleBadgeService {
  constructor(private readonly prisma: PrismaService) {}

  async list(farmId: string, cattleId: string) {
    const cattle = await this.prisma.cattle.findFirst({
      where: { id: cattleId, farmId },
      select: {
        hiddenBadgeCodes: true,
        ratingBadges: {
          where: { farmId },
          orderBy: { earnedAt: 'desc' },
          select: { code: true, earnedAt: true },
        },
      },
    });
    if (!cattle) throw new NotFoundException('Cattle not found');
    return {
      badges: ANIMAL_BADGE_CODES.flatMap((code) => {
        const earned = cattle.ratingBadges.filter((b) => b.code === code);
        return earned.length
          ? [
              {
                code,
                /** The latest time it was earned. */
                earned_at: earned[0].earnedAt,
                times: earned.length,
                shown: !cattle.hiddenBadgeCodes.includes(code),
              },
            ]
          : [];
      }),
    };
  }

  async setHidden(farmId: string, cattleId: string, hiddenCodes: string[]) {
    // `updatedAt` is left alone on purpose: what an animal shows is not an edit of the animal (see AqrRatingService).
    const changed = await this.prisma.$executeRaw`
      UPDATE "Cattle" SET "hiddenBadgeCodes" = ${hiddenCodes}::text[]
      WHERE "id" = ${cattleId} AND "farmId" = ${farmId}`;
    if (!changed) throw new NotFoundException('Cattle not found');
    return this.list(farmId, cattleId);
  }
}
