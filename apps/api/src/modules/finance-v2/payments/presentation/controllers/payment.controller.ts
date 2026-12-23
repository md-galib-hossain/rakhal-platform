import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { IdempotencyService } from 'src/common/idempotency/application/idempotency.service';
import {
  ApiIdempotencyKey,
  unwrapIdempotent,
} from 'src/common/idempotency/idempotency.http';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentFarmId, CurrentUserId } from 'src/common/decorators';
import { JwtAuthGuard } from 'src/modules/auth/presentation/guards/jwt-auth.guard';
import { SessionGuard } from 'src/modules/auth/presentation/guards/session.guard';
import { FarmContextGuard } from 'src/modules/tenant-access/presentation/guards/farm-context.guard';
import { PermissionGuard } from 'src/modules/permission/presentation/guards/permission.guard';
import { SubscriptionGuard } from 'src/modules/subscription/presentation/guards/subscription.guard';
import { RequirePermission } from 'src/modules/permission/presentation/decorators/require-permission.decorator';
import { PaymentService } from '../../application/payment.service';
import { CreatePaymentDto } from '../dto/create-payment.dto';
import { AllocatePaymentDto } from '../dto/allocate-payment.dto';
import { ApiEnvelopeResponse } from 'src/common/swagger/api-envelope';
import {
  PaymentAllocationDto,
  PaymentResponseDto,
  PaymentWithAllocationsResponseDto,
} from 'src/modules/finance-v2/presentation/dto/finance-response.dto';

/**
 * Finance V2 → Payments (RAKHAL-337, `FINANCE_V2_DESIGN.md` §4.5, §4.6).
 * Routes resolve under the global prefix as `/api/v1/finance/payments`.
 *
 * Guard chain matches every other Finance V2 controller (RAKHAL-335/336):
 * JwtAuthGuard → SessionGuard → FarmContextGuard → PermissionGuard →
 * SubscriptionGuard. The active farm is taken from the verified token
 * context, never the body.
 */
@ApiTags('Finance V2')
@ApiBearerAuth()
@Controller('finance/payments')
@UseGuards(
  JwtAuthGuard,
  SessionGuard,
  FarmContextGuard,
  PermissionGuard,
  SubscriptionGuard,
)
export class PaymentController {
  constructor(
    private readonly payments: PaymentService,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Post()
  @RequirePermission('finance.create')
  @ApiEnvelopeResponse(PaymentResponseDto, { status: 201 })
  @ApiIdempotencyKey()
  async record(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
    @Body() dto: CreatePaymentDto,
  ) {
    const outcome = await this.idempotency.run(
      {
        farmId,
        userId,
        endpoint: 'finance.recordPayment',
        key: idempotencyKey,
        body: dto,
      },
      () => this.payments.recordPayment(farmId, userId, dto),
    );
    return unwrapIdempotent(res, outcome);
  }

  @Get()
  @RequirePermission('finance.read')
  @ApiEnvelopeResponse(PaymentResponseDto, { isArray: true })
  findAll(@CurrentFarmId() farmId: string) {
    return this.payments.findAll(farmId);
  }

  @Get(':id')
  @RequirePermission('finance.read')
  @ApiEnvelopeResponse(PaymentWithAllocationsResponseDto)
  findOne(@CurrentFarmId() farmId: string, @Param('id') id: string) {
    return this.payments.findOne(farmId, id);
  }

  @Post(':id/allocations')
  @RequirePermission('finance.create')
  @ApiEnvelopeResponse(PaymentAllocationDto, { status: 201, isArray: true })
  @ApiIdempotencyKey()
  async allocate(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
    @Body() dto: AllocatePaymentDto,
  ) {
    const outcome = await this.idempotency.run(
      {
        farmId,
        userId,
        endpoint: 'finance.allocatePayment',
        key: idempotencyKey,
        body: { id, ...dto },
      },
      () => this.payments.allocatePayment(farmId, id, dto.allocations),
    );
    return unwrapIdempotent(res, outcome);
  }
}
