import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentFarmId, CurrentUserId } from 'src/common/decorators';
import { IdParamDto } from 'src/common/dto';
import { CursorPaginationQueryDto } from 'src/common/pagination';
import { JwtAuthGuard } from 'src/modules/auth/presentation/guards/jwt-auth.guard';
import { SessionGuard } from 'src/modules/auth/presentation/guards/session.guard';
import { RequirePermission } from 'src/modules/permission/presentation/decorators/require-permission.decorator';
import { PermissionGuard } from 'src/modules/permission/presentation/guards/permission.guard';
import { FarmContextGuard } from 'src/modules/tenant-access/presentation/guards/farm-context.guard';
import { SharingService } from '../../application/sharing.service';
import { UpdateSharingDto } from '../dto/farm-profile.dto';
import { FarmSocialFlagGuard } from '../guards/farm-social-flag.guard';

/**
 * `/api/v1/farm-profiles/mine` (ADR-010). Changing what other farms see and blocking followers = owner only, the same
 * permission as joining the Scoreboard.
 */
@ApiTags('Farm profiles')
@ApiBearerAuth()
@Controller('farm-profiles/mine')
@UseGuards(
  FarmSocialFlagGuard,
  JwtAuthGuard,
  SessionGuard,
  FarmContextGuard,
  PermissionGuard,
)
export class MyFarmProfileController {
  constructor(private readonly sharing: SharingService) {}

  @Get('sharing')
  @RequirePermission('settings.read')
  get(@CurrentFarmId() farmId: string) {
    return this.sharing.get(farmId);
  }

  @Put('sharing')
  @RequirePermission('scoreboard.join')
  update(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Body() dto: UpdateSharingDto,
  ) {
    return this.sharing.update(farmId, userId, dto);
  }

  @Get('followers')
  @RequirePermission('settings.read')
  followers(
    @CurrentFarmId() farmId: string,
    @Query() query: CursorPaginationQueryDto,
  ) {
    return this.sharing.followers(farmId, query);
  }

  @Put('followers/:id/block')
  @RequirePermission('scoreboard.join')
  block(@CurrentFarmId() farmId: string, @Param() { id }: IdParamDto) {
    return this.sharing.setBlocked(farmId, id, true);
  }

  @Delete('followers/:id/block')
  @RequirePermission('scoreboard.join')
  unblock(@CurrentFarmId() farmId: string, @Param() { id }: IdParamDto) {
    return this.sharing.setBlocked(farmId, id, false);
  }
}
