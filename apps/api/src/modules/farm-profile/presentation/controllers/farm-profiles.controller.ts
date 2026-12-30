import {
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
import { CursorPaginationQueryDto } from 'src/common/pagination';
import { JwtAuthGuard } from 'src/modules/auth/presentation/guards/jwt-auth.guard';
import { SessionGuard } from 'src/modules/auth/presentation/guards/session.guard';
import { FarmPublicIdParamDto } from 'src/modules/scoreboard/presentation/dto/profile-param.dto';
import { FarmContextGuard } from 'src/modules/tenant-access/presentation/guards/farm-context.guard';
import { SocialService } from '../../application/social.service';
import { FarmSocialFlagGuard } from '../guards/farm-social-flag.guard';

/** `/api/v1/farm-profiles` (ADR-010): any logged-in member of any farm, as a person. No farm permission applies. */
@ApiTags('Farm profiles')
@ApiBearerAuth()
@Controller('farm-profiles')
@UseGuards(FarmSocialFlagGuard, JwtAuthGuard, SessionGuard, FarmContextGuard)
export class FarmProfilesController {
  constructor(private readonly social: SocialService) {}

  @Get('following')
  following(
    @CurrentUserId() userId: string,
    @Query() query: CursorPaginationQueryDto,
  ) {
    return this.social.following(userId, query);
  }

  @Get(':publicId')
  view(
    @CurrentUserId() userId: string,
    @CurrentFarmId() farmId: string,
    @Param() { publicId }: FarmPublicIdParamDto,
  ) {
    return this.social.view(userId, farmId, publicId);
  }

  @Put(':publicId/follow')
  follow(
    @CurrentUserId() userId: string,
    @Param() { publicId }: FarmPublicIdParamDto,
  ) {
    return this.social.follow(userId, publicId);
  }

  @Delete(':publicId/follow')
  unfollow(
    @CurrentUserId() userId: string,
    @Param() { publicId }: FarmPublicIdParamDto,
  ) {
    return this.social.unfollow(userId, publicId);
  }
}
