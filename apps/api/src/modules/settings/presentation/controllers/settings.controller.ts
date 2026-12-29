import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { env } from 'src/core/config/env';
import { ThrottleUpload } from 'src/common/decorators';
import { SkipSubscription } from 'src/modules/subscription/presentation/decorators/skip-subscription.decorator';
import { CurrentFarmId, CurrentUserId } from 'src/common/decorators';
import { JwtAuthGuard } from 'src/modules/auth/presentation/guards/jwt-auth.guard';
import { SessionGuard } from 'src/modules/auth/presentation/guards/session.guard';
import { FarmContextGuard } from 'src/modules/tenant-access/presentation/guards/farm-context.guard';
import { PermissionGuard } from 'src/modules/permission/presentation/guards/permission.guard';
import { SubscriptionGuard } from 'src/modules/subscription/presentation/guards/subscription.guard';
import { RequirePermission } from 'src/modules/permission/presentation/decorators/require-permission.decorator';
import { SettingsService } from '../../application/services/settings.service';
import { UpdateFarmSettingsDto } from '../dto/update-farm-settings.dto';
import { CreateShedDto } from '../dto/create-shed.dto';
import { UpdateShedDto } from '../dto/update-shed.dto';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ApiEnvelopeResponse } from 'src/common/swagger/api-envelope';
import {
  FarmSettingsResponseDto,
  FarmUpdateResponseDto,
  ShedListItemDto,
  ShedResponseDto,
  SoftDeleteResponseDto,
} from '../dto/settings-response.dto';

const IMAGE_UPLOAD = FileInterceptor('file', {
  limits: { fileSize: env.MEDIA_MAX_UPLOAD_BYTES },
});

/** Settings (PRD Â§21 / API Â§18). `/api/v1/settings`. Token tenancy + RBAC. */
@ApiTags('Settings')
@ApiBearerAuth()
@Controller('settings')
@UseGuards(
  JwtAuthGuard,
  SessionGuard,
  FarmContextGuard,
  PermissionGuard,
  SubscriptionGuard,
)
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  // â”€â”€ Farm workspace â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  @Get('farm')
  @RequirePermission('settings.read')
  @ApiEnvelopeResponse(FarmSettingsResponseDto)
  getFarm(@CurrentFarmId() farmId: string, @CurrentUserId() userId: string) {
    return this.settingsService.getFarm(farmId, userId);
  }

  // Farm profile pictures: multipart field `file`, processed like the animal photo. Owner only (service).
  @Post('farm/logo')
  @RequirePermission('settings.update')
  @ThrottleUpload()
  @UseInterceptors(IMAGE_UPLOAD)
  setLogo(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.settingsService.setImage(farmId, userId, 'logo', file);
  }

  @Post('farm/cover')
  @RequirePermission('settings.update')
  @ThrottleUpload()
  @UseInterceptors(IMAGE_UPLOAD)
  setCover(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.settingsService.setImage(farmId, userId, 'cover', file);
  }

  @Delete('farm/logo')
  @SkipSubscription()
  @RequirePermission('settings.update')
  removeLogo(@CurrentFarmId() farmId: string, @CurrentUserId() userId: string) {
    return this.settingsService.removeImage(farmId, userId, 'logo');
  }

  @Delete('farm/cover')
  @SkipSubscription()
  @RequirePermission('settings.update')
  removeCover(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
  ) {
    return this.settingsService.removeImage(farmId, userId, 'cover');
  }

  @Patch('farm')
  @RequirePermission('settings.update')
  @ApiEnvelopeResponse(FarmUpdateResponseDto)
  updateFarm(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Body() dto: UpdateFarmSettingsDto,
  ) {
    return this.settingsService.updateFarm(farmId, userId, dto);
  }

  // â”€â”€ Sheds â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  @Get('sheds')
  @RequirePermission('settings.read')
  @ApiEnvelopeResponse(ShedListItemDto, { isArray: true })
  listSheds(@CurrentFarmId() farmId: string) {
    return this.settingsService.listSheds(farmId);
  }

  @Post('sheds')
  @RequirePermission('settings.update')
  @ApiEnvelopeResponse(ShedResponseDto, { status: 201 })
  createShed(@CurrentFarmId() farmId: string, @Body() dto: CreateShedDto) {
    return this.settingsService.createShed(farmId, dto);
  }

  @Patch('sheds/:id')
  @RequirePermission('settings.update')
  @ApiEnvelopeResponse(ShedResponseDto)
  updateShed(
    @CurrentFarmId() farmId: string,
    @Param('id') id: string,
    @Body() dto: UpdateShedDto,
  ) {
    return this.settingsService.updateShed(farmId, id, dto);
  }

  @Delete('sheds/:id')
  @RequirePermission('settings.update')
  @ApiEnvelopeResponse(SoftDeleteResponseDto)
  deleteShed(@CurrentFarmId() farmId: string, @Param('id') id: string) {
    return this.settingsService.deleteShed(farmId, id);
  }

  // â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
}
