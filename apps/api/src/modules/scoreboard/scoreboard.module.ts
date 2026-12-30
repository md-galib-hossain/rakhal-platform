import { Module } from '@nestjs/common';
import { LoggerModule } from 'src/core/logger/logger/logger.module';
import { AuthModule } from '../auth/auth.module';
import { TenantAccessModule } from '../tenant-access/tenant-access.module';
import { PermissionModule } from '../permission/permission.module';
import { SubscriptionModule } from '../subscription/subscription.module';
import { RatingModule } from '../rating/rating.module';
import { ScoreboardProfileService } from './application/services/scoreboard-profile.service';
import { ScoreboardService } from './application/services/scoreboard.service';
import { ScoreboardController } from './presentation/controllers/scoreboard.controller';

/**
 * Scoreboard / national leaderboard (PRD §18 / API §14, V1.5). Ranks the season
 * rows kept by `RatingModule` (ADR-009).
 */
@Module({
  imports: [
    AuthModule,
    LoggerModule,
    TenantAccessModule,
    PermissionModule,
    SubscriptionModule,
    RatingModule,
  ],
  controllers: [ScoreboardController],
  providers: [ScoreboardService, ScoreboardProfileService],
  exports: [ScoreboardProfileService],
})
export class ScoreboardModule {}
