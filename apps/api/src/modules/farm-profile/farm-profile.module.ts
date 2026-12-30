import { Module } from '@nestjs/common';
import { LoggerModule } from 'src/core/logger/logger/logger.module';
import { AuthModule } from '../auth/auth.module';
import { MediaModule } from '../media/media.module';
import { PermissionModule } from '../permission/permission.module';
import { ScoreboardModule } from '../scoreboard/scoreboard.module';
import { TenantAccessModule } from '../tenant-access/tenant-access.module';
import { SharingService } from './application/sharing.service';
import { SocialService } from './application/social.service';
import { FarmProfilesController } from './presentation/controllers/farm-profiles.controller';
import { MyFarmProfileController } from './presentation/controllers/my-farm-profile.controller';

/** Follow and sharing between farms (ADR-010). Behind `FARM_PROFILE_SOCIAL_ENABLED`. */
@Module({
  imports: [
    AuthModule,
    LoggerModule,
    TenantAccessModule,
    PermissionModule,
    MediaModule,
    ScoreboardModule,
  ],
  controllers: [MyFarmProfileController, FarmProfilesController],
  providers: [SharingService, SocialService],
})
export class FarmProfileModule {}
