import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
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
import {
  ApiEnvelopeResponse,
  ApiPaginatedResponse,
} from 'src/common/swagger/api-envelope';
import {
  ReceiveSalePaymentResponseDto,
  SaleListRowResponseDto,
  SalePaymentResponseDto,
} from '../dto/sale-response.dto';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentFarmId, CurrentUserId } from 'src/common/decorators';
import { JwtAuthGuard } from 'src/modules/auth/presentation/guards/jwt-auth.guard';
import { SessionGuard } from 'src/modules/auth/presentation/guards/session.guard';
import { FarmContextGuard } from 'src/modules/tenant-access/presentation/guards/farm-context.guard';
import { PermissionGuard } from 'src/modules/permission/presentation/guards/permission.guard';
import { SubscriptionGuard } from 'src/modules/subscription/presentation/guards/subscription.guard';
import { RequirePermission } from 'src/modules/permission/presentation/decorators/require-permission.decorator';
import { SaleService } from '../../application/sale.service';
import { VoidSaleUseCase } from '../../application/use-cases/void-sale/void-sale.use-case';
import { ReceiveSalePaymentUseCase } from '../../application/use-cases/receive-sale-payment/receive-sale-payment.use-case';
import { ReceiveSalePaymentDto } from '../dto/receive-sale-payment.dto';
import { CreateSaleDto } from '../dto/create-sale.dto';
import { ListSalesQueryDto } from '../dto/list-sales-query.dto';

/**
 * Sales module (RAKHAL-339, `FINANCE_V2_DESIGN.md` §4.3, §5.1). Routes resolve
 * under the global prefix as `/api/v1/sales`.
 *
 * Guard chain matches every other Finance V2-adjacent controller (RAKHAL-335/337):
 * JwtAuthGuard → SessionGuard → FarmContextGuard → PermissionGuard →
 * SubscriptionGuard. The active farm is taken from the verified token context,
 * never the body.
 *
 * RAKHAL-377 (MILESTONE 22) added `POST :id/cancel`/`POST :id/refund` —
 * `finance.reverse` (owner-only), the only correction mechanism for a posted
 * `Sale` (`JournalTransaction` immutability forbids a money-changing `PATCH`,
 * see `VoidSaleUseCase`'s own doc comment).
 */
@ApiTags('Sales')
@ApiBearerAuth()
@Controller('sales')
@UseGuards(
  JwtAuthGuard,
  SessionGuard,
  FarmContextGuard,
  PermissionGuard,
  SubscriptionGuard,
)
export class SaleController {
  constructor(
    private readonly sales: SaleService,
    private readonly voidSale: VoidSaleUseCase,
    private readonly receiveSalePayment: ReceiveSalePaymentUseCase,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Post()
  @RequirePermission('sales.create')
  @ApiIdempotencyKey()
  async create(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
    @Body() dto: CreateSaleDto,
  ) {
    const outcome = await this.idempotency.run(
      {
        farmId,
        userId,
        endpoint: 'sales.create',
        key: idempotencyKey,
        body: dto,
      },
      () => this.sales.createSale(farmId, userId, dto),
    );
    return unwrapIdempotent(res, outcome);
  }

  @Get()
  @RequirePermission('sales.read')
  @ApiPaginatedResponse(SaleListRowResponseDto)
  findAll(@CurrentFarmId() farmId: string, @Query() query: ListSalesQueryDto) {
    return this.sales.findAll(farmId, query);
  }

  @Get(':id')
  @RequirePermission('sales.read')
  findOne(@CurrentFarmId() farmId: string, @Param('id') id: string) {
    return this.sales.findOne(farmId, id);
  }

  /** Payment history of one sale, oldest first (empty when the sale was paid in full at the till). */
  @Get(':id/payments')
  @RequirePermission('sales.read')
  @ApiEnvelopeResponse(SalePaymentResponseDto, { isArray: true })
  payments(@CurrentFarmId() farmId: string, @Param('id') id: string) {
    return this.receiveSalePayment.history(farmId, id);
  }

  /** Receive a payment against a sale's balance: payment + allocation in one transaction. */
  @Post(':id/payments')
  @RequirePermission('sales.create')
  @ApiEnvelopeResponse(ReceiveSalePaymentResponseDto, { status: 201 })
  @ApiIdempotencyKey()
  async receivePayment(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
    @Body() dto: ReceiveSalePaymentDto,
  ) {
    const outcome = await this.idempotency.run(
      {
        farmId,
        userId,
        endpoint: 'sales.receivePayment',
        key: idempotencyKey,
        body: { id, ...dto },
      },
      () =>
        this.receiveSalePayment.execute(farmId, userId, {
          ...dto,
          saleId: id,
        }),
    );
    return unwrapIdempotent(res, outcome);
  }

  @Post(':id/cancel')
  @RequirePermission('finance.reverse')
  cancel(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ) {
    return this.voidSale.cancelSale(farmId, userId, id);
  }

  @Post(':id/refund')
  @RequirePermission('finance.reverse')
  refund(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ) {
    return this.voidSale.refundSale(farmId, userId, id);
  }
}
