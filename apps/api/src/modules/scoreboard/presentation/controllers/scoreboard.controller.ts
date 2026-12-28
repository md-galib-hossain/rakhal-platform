import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentFarmId, CurrentUserId } from 'src/common/decorators';
import { JwtAuthGuard } from 'src/modules/auth/presentation/guards/jwt-auth.guard';
import { SessionGuard } from 'src/modules/auth/presentation/guards/session.guard';
import { FarmContextGuard } from 'src/modules/tenant-access/presentation/guards/farm-context.guard';
import { PermissionGuard } from 'src/modules/permission/presentation/guards/permission.guard';
import { RequirePermission } from 'src/modules/permission/presentation/decorators/require-permission.decorator';
import { SubscriptionGuard } from 'src/modules/subscription/presentation/guards/subscription.guard';
import { SubscriptionFeatureGuard } from 'src/modules/subscription/presentation/guards/subscription-feature.guard';
import { SkipSubscription } from 'src/modules/subscription/presentation/decorators/skip-subscription.decorator';
import { RequireFeature } from 'src/modules/subscription/presentation/decorators/require-feature.decorator';
import { ScoreboardProfileService } from '../../application/services/scoreboard-profile.service';
import { ScoreboardService } from '../../application/services/scoreboard.service';
import { JoinScoreboardDto } from '../dto/join-scoreboard.dto';
import {
  FarmBoardQueryDto,
  LeaderboardQueryDto,
} from '../dto/leaderboard-query.dto';
import {
  AnimalPublicIdParamDto,
  FarmPublicIdParamDto,
} from '../dto/profile-param.dto';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

/**
 * Scoreboard (PRD §18, ADR-009). `/api/v1/scoreboard`. View = `scoreboard.read` (Owner/Manager); join/leave =
 * `scoreboard.join` (Owner only). A farm's own ranking, badges and streak are open to every plan; comparing with other
 * farms (`leaderboard`, `join`) is the Pro feature `scoreboard.read`. Leaving is never locked: a farm that stops paying
 * must still be able to take its data off the board.
 */
@ApiTags('Scoreboard')
@ApiBearerAuth()
@Controller('scoreboard')
@UseGuards(
  JwtAuthGuard,
  SessionGuard,
  FarmContextGuard,
  PermissionGuard,
  SubscriptionGuard,
  SubscriptionFeatureGuard,
)
export class ScoreboardController {
  constructor(
    private readonly scoreboard: ScoreboardService,
    private readonly profiles: ScoreboardProfileService,
  ) {}

  @Get('summary')
  @RequirePermission('scoreboard.read')
  summary(@CurrentFarmId() farmId: string) {
    return this.scoreboard.summary(farmId);
  }

  @Get('animals')
  @RequirePermission('scoreboard.read')
  animals(@CurrentFarmId() farmId: string, @Query() query: FarmBoardQueryDto) {
    return this.scoreboard.animals(farmId, query);
  }

  @Get('badges')
  @RequirePermission('scoreboard.read')
  badges(@CurrentFarmId() farmId: string) {
    return this.scoreboard.badges(farmId);
  }

  @Get('leaderboard')
  @RequireFeature('scoreboard.read')
  @RequirePermission('scoreboard.read')
  leaderboard(
    @CurrentFarmId() farmId: string,
    @Query() query: LeaderboardQueryDto,
  ) {
    return this.scoreboard.leaderboard(farmId, query);
  }

  @Get('farms/:publicId')
  @RequireFeature('scoreboard.read')
  @RequirePermission('scoreboard.read')
  farmProfile(
    @CurrentFarmId() farmId: string,
    @Param() { publicId }: FarmPublicIdParamDto,
  ) {
    return this.profiles.farm(farmId, publicId);
  }

  @Get('animals/:publicId')
  @RequireFeature('scoreboard.read')
  @RequirePermission('scoreboard.read')
  animalProfile(
    @CurrentFarmId() farmId: string,
    @Param() { publicId }: AnimalPublicIdParamDto,
  ) {
    return this.profiles.animal(farmId, publicId);
  }

  @Post('join')
  @RequireFeature('scoreboard.read')
  @RequirePermission('scoreboard.join')
  join(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Body() dto: JoinScoreboardDto,
  ) {
    return this.scoreboard.join(farmId, userId, dto);
  }

  @Delete('join')
  @SkipSubscription()
  @RequirePermission('scoreboard.join')
  leave(@CurrentFarmId() farmId: string) {
    return this.scoreboard.leave(farmId);
  }
}
