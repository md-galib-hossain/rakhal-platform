import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentFarmId } from 'src/common/decorators';
import { JwtAuthGuard } from 'src/modules/auth/presentation/guards/jwt-auth.guard';
import { SessionGuard } from 'src/modules/auth/presentation/guards/session.guard';
import { FarmContextGuard } from 'src/modules/tenant-access/presentation/guards/farm-context.guard';
import { PermissionGuard } from 'src/modules/permission/presentation/guards/permission.guard';
import { RequirePermission } from 'src/modules/permission/presentation/decorators/require-permission.decorator';
import { AqrRatingService } from '../application/aqr-rating.service';

/** Why an animal has her score (ADR-009). Everyone who can see the animal can see this, on every plan. */
@ApiTags('Cattle')
@ApiBearerAuth()
@Controller('cattle/:cattleId/aqr')
@UseGuards(JwtAuthGuard, SessionGuard, FarmContextGuard, PermissionGuard)
export class AqrController {
  constructor(private readonly ratings: AqrRatingService) {}

  @Get()
  @RequirePermission('cattle.read')
  breakdown(
    @CurrentFarmId() farmId: string,
    @Param('cattleId') cattleId: string,
  ) {
    return this.ratings.breakdown(farmId, cattleId);
  }
}
