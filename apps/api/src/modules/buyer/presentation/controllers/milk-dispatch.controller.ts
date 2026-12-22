import {
  Body,
  Controller,
  Get,
  Headers,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { IdempotencyService } from 'src/common/idempotency/application/idempotency.service';
import {
  ApiIdempotencyKey,
  unwrapIdempotent,
} from 'src/common/idempotency/idempotency.http';
import { CurrentFarmId, CurrentUserId } from 'src/common/decorators';
import { JwtAuthGuard } from 'src/modules/auth/presentation/guards/jwt-auth.guard';
import { SessionGuard } from 'src/modules/auth/presentation/guards/session.guard';
import { FarmContextGuard } from 'src/modules/tenant-access/presentation/guards/farm-context.guard';
import { PermissionGuard } from 'src/modules/permission/presentation/guards/permission.guard';
import { SubscriptionGuard } from 'src/modules/subscription/presentation/guards/subscription.guard';
import { RequirePermission } from 'src/modules/permission/presentation/decorators/require-permission.decorator';
import { BuyerService } from '../../application/services/buyer.service';
import { RecordDispatchDto } from '../dto/record-dispatch.dto';
import { DispatchQueryDto } from '../dto/dispatch-query.dto';
import { ApiEnvelopeResponse } from 'src/common/swagger/api-envelope';
import { RecordDispatchResponseDto } from '../dto/buyer-response.dto';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

/** Milk dispatch (PRD Â§11.2). `/api/v1/milk/dispatch`. Token tenancy + RBAC. */
@ApiTags('Milk Dispatch')
@ApiBearerAuth()
@Controller('milk/dispatch')
@UseGuards(
  JwtAuthGuard,
  SessionGuard,
  FarmContextGuard,
  PermissionGuard,
  SubscriptionGuard,
)
export class MilkDispatchController {
  constructor(
    private readonly buyerService: BuyerService,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Post()
  @RequirePermission('finance.create')
  @ApiEnvelopeResponse(RecordDispatchResponseDto, { status: 201 })
  @ApiIdempotencyKey()
  async record(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
    @Body() dto: RecordDispatchDto,
  ) {
    const outcome = await this.idempotency.run(
      {
        farmId,
        userId,
        endpoint: 'buyers.recordDispatch',
        key: idempotencyKey,
        body: dto,
      },
      () => this.buyerService.recordDispatch(farmId, userId, dto),
    );
    return unwrapIdempotent(res, outcome);
  }

  @Get()
  @RequirePermission('finance.read')
  history(@CurrentFarmId() farmId: string, @Query() query: DispatchQueryDto) {
    return this.buyerService.listDispatches(farmId, query);
  }
}
