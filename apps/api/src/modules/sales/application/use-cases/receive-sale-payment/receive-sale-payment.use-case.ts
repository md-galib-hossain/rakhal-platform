import { BadRequestException, Injectable } from '@nestjs/common';
import {
  ActivityLogModule,
  FinancePayment,
  PaymentDirection,
  PaymentMethod,
} from '@prisma/client';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { LoggerService } from 'src/core/logger/logger/logger.service';
import { gt } from 'src/common/money';
import { PaymentService } from 'src/modules/finance-v2/payments/application/payment.service';
import {
  ReceivableService,
  ReceivableWithDerived,
} from 'src/modules/finance-v2/receivables/application/receivable.service';
import { ActivityLogService } from 'src/modules/activity/application/services/activity-log.service';
import { SaleService } from '../../sale.service';

export interface ReceiveSalePaymentInput {
  saleId: string;
  financialAccountId?: string;
  amount: number;
  method: PaymentMethod;
  transactionDate: string;
  referenceNumber?: string;
  notes?: string;
}

export interface ReceiveSalePaymentResult {
  payment: FinancePayment;
  receivable: ReceivableWithDerived;
}

/**
 * Receive a payment against one sale (the customer-side twin of `PaySupplierUseCase`). One `$transaction` records an
 * INCOMING `FinancePayment` and allocates it to the sale's `Receivable`, so a failure can never leave money recorded
 * but unallocated. `PaymentService.allocatePayment` rejects an over-allocation and closes the receivable when it
 * is settled; either way the whole transaction rolls back or commits together.
 */
@Injectable()
export class ReceiveSalePaymentUseCase {
  private readonly log: LoggerService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly paymentService: PaymentService,
    private readonly receivableService: ReceivableService,
    private readonly saleService: SaleService,
    private readonly activityLog: ActivityLogService,
    logger: LoggerService,
  ) {
    this.log = logger.setContext(ReceiveSalePaymentUseCase.name);
  }

  /** Payments taken against a sale, oldest first. A sale with no receivable (paid in full at the till) has none. */
  async history(farmId: string, saleId: string) {
    await this.saleService.findOne(farmId, saleId);
    const receivable = await this.prisma.receivable.findFirst({
      where: { farmId, saleId },
      select: { id: true },
    });
    if (!receivable) return [];
    return this.receivableService.listPayments(farmId, receivable.id);
  }

  async execute(
    farmId: string,
    userId: string,
    input: ReceiveSalePaymentInput,
  ): Promise<ReceiveSalePaymentResult> {
    if (!gt(input.amount, 0)) {
      throw new BadRequestException('amount must be greater than zero');
    }
    // 404 for an unknown or foreign-farm sale, before any write.
    await this.saleService.findOne(farmId, input.saleId);
    const receivableRow = await this.prisma.receivable.findFirst({
      where: { farmId, saleId: input.saleId },
      select: { id: true },
    });
    if (!receivableRow) {
      throw new BadRequestException(
        'This sale has no balance to collect (it was paid in full or cancelled)',
      );
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const payment = await this.paymentService.recordPayment(
        farmId,
        userId,
        {
          direction: PaymentDirection.INCOMING,
          financialAccountId: input.financialAccountId,
          amount: input.amount,
          method: input.method,
          transactionDate: input.transactionDate,
          referenceNumber: input.referenceNumber,
          notes: input.notes,
        },
        tx,
      );
      await this.paymentService.allocatePayment(
        farmId,
        payment.id,
        [{ receivableId: receivableRow.id, amount: input.amount }],
        tx,
      );
      // Re-derived on `tx`: `findOne` reads through the outer connection and would miss the uncommitted write.
      const row = await tx.receivable.findFirstOrThrow({
        where: { id: receivableRow.id, farmId },
      });
      const outstanding = await this.receivableService.getOutstanding(
        farmId,
        row.id,
        tx,
      );
      const status = await this.receivableService.getStatus(farmId, row.id, tx);
      const receivable: ReceivableWithDerived = {
        ...row,
        outstanding: outstanding.toString(),
        status,
      };
      return { payment, receivable };
    });

    // The payment is committed: a failed audit write must not turn it into a 500 (a retry would collect twice).
    try {
      await this.activityLog.record({
        farmId,
        module: ActivityLogModule.FINANCE,
        eventTitle: 'Sale Payment Received',
        actionDetails: `Received ৳${input.amount} against sale ${input.saleId} via ${input.method}. Status now ${result.receivable.status}.`,
        actorId: userId,
        financialImpact: Number(input.amount),
      });
    } catch (error) {
      this.log.error('Sale payment activity log failed', {
        farmId,
        saleId: input.saleId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return result;
  }
}
