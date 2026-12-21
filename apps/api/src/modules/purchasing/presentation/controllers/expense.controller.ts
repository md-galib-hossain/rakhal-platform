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
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentFarmId, CurrentUserId } from 'src/common/decorators';
import { JwtAuthGuard } from 'src/modules/auth/presentation/guards/jwt-auth.guard';
import { SessionGuard } from 'src/modules/auth/presentation/guards/session.guard';
import { FarmContextGuard } from 'src/modules/tenant-access/presentation/guards/farm-context.guard';
import { PermissionGuard } from 'src/modules/permission/presentation/guards/permission.guard';
import { SubscriptionGuard } from 'src/modules/subscription/presentation/guards/subscription.guard';
import { RequirePermission } from 'src/modules/permission/presentation/decorators/require-permission.decorator';
import { ExpenseService } from '../../application/expense.service';
import { VoidDocumentUseCase } from '../../application/use-cases/void-document/void-document.use-case';
import { RecordExpenseDto } from '../dto/record-expense.dto';
import { ListExpensesQueryDto } from '../dto/list-expenses-query.dto';

/**
 * Purchasing module → Expenses (RAKHAL-348, `FINANCE_V2_DESIGN.md` §5.1).
 * Routes resolve under the global prefix as `/api/v1/purchasing/expenses`.
 * Guard chain + permission reuse identical to `PurchaseController`.
 *
 * RAKHAL-377 (MILESTONE 22) added `POST :id/void` — `finance.reverse`
 * (owner-only), the only correction mechanism for a posted `Expense`.
 */
@ApiTags('Purchasing')
@ApiBearerAuth()
@Controller('purchasing/expenses')
@UseGuards(
  JwtAuthGuard,
  SessionGuard,
  FarmContextGuard,
  PermissionGuard,
  SubscriptionGuard,
)
export class ExpenseController {
  constructor(
    private readonly expenses: ExpenseService,
    private readonly voidDocument: VoidDocumentUseCase,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Post()
  @RequirePermission('purchasing.create')
  @ApiIdempotencyKey()
  async create(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
    @Body() dto: RecordExpenseDto,
  ) {
    const outcome = await this.idempotency.run(
      {
        farmId,
        userId,
        endpoint: 'purchasing.recordExpense',
        key: idempotencyKey,
        body: dto,
      },
      () => this.expenses.recordExpense(farmId, userId, dto),
    );
    return unwrapIdempotent(res, outcome);
  }

  @Get()
  @RequirePermission('purchasing.read')
  findAll(
    @CurrentFarmId() farmId: string,
    @Query() query: ListExpensesQueryDto,
  ) {
    return this.expenses.findAll(farmId, query);
  }

  @Get(':id')
  @RequirePermission('purchasing.read')
  findOne(@CurrentFarmId() farmId: string, @Param('id') id: string) {
    return this.expenses.findOneDetailed(farmId, id);
  }

  @Post(':id/void')
  @RequirePermission('finance.reverse')
  void(
    @CurrentFarmId() farmId: string,
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ) {
    return this.voidDocument.voidExpense(farmId, userId, id);
  }
}
