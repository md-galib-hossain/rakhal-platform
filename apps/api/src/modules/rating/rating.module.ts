import { Module } from '@nestjs/common';
import { LoggerModule } from 'src/core/logger/logger/logger.module';
import { AuthModule } from '../auth/auth.module';
import { PermissionModule } from '../permission/permission.module';
import { TenantAccessModule } from '../tenant-access/tenant-access.module';
import { AqrRatingService } from './application/aqr-rating.service';
import { BadgeService } from './application/badge.service';
import { RatingFactsLoader } from './application/rating-facts.loader';
import { AqrController } from './presentation/aqr.controller';

/**
 * AQR rating (ADR-009): computes animal and farm ratings from records. Reads other modules' tables directly through
 * Prisma and imports none of their services, so any module may depend on it.
 */
@Module({
  imports: [AuthModule, TenantAccessModule, PermissionModule, LoggerModule],
  controllers: [AqrController],
  providers: [AqrRatingService, BadgeService, RatingFactsLoader],
  exports: [AqrRatingService],
})
export class RatingModule {}
