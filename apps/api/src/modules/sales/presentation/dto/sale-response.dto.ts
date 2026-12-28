import { ApiProperty } from '@nestjs/swagger';
import { PaymentMethod, SaleLineType, SaleStatus } from '@prisma/client';
import type { SaleListRow } from '../../application/sale.service';
import { ReceivableStatus } from 'src/modules/finance-v2/receivables/domain/receivable-status';

export class SaleCustomerRefDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
}

export class SaleLineSummaryDto {
  @ApiProperty({ enum: SaleLineType, enumName: 'SaleLineType', nullable: true })
  type!: SaleLineType | null;
  @ApiProperty({ type: String, nullable: true })
  description!: string | null;
  @ApiProperty() quantity!: number;
}

export class SaleDeliveryDto {
  @ApiProperty() id!: string;
  @ApiProperty() dispatchNumber!: string;
  @ApiProperty() volumeDispatchedL!: number;
  @ApiProperty({ type: Number, nullable: true })
  volumeReceivedL!: number | null;
  @ApiProperty({ type: String, nullable: true })
  driverName!: string | null;
  @ApiProperty({ enum: ['PENDING', 'DELIVERED', 'CANCELLED'] })
  status!: 'PENDING' | 'DELIVERED' | 'CANCELLED';
}

/** One row of `GET /sales`. Documents `SaleListRow`. */
export class SaleListRowResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() saleNumber!: string;
  @ApiProperty({ type: String, format: 'date-time' }) saleDate!: Date;
  @ApiProperty({ enum: SaleStatus, enumName: 'SaleStatus' })
  status!: SaleStatus;
  @ApiProperty({ type: () => SaleCustomerRefDto, nullable: true })
  customer!: SaleCustomerRefDto | null;
  @ApiProperty({ description: 'Decimal string.' }) totalAmount!: string;
  @ApiProperty({ description: 'Decimal string.' }) paidAmount!: string;
  @ApiProperty({ description: 'Decimal string.' }) dueAmount!: string;
  @ApiProperty({ enum: ReceivableStatus, enumName: 'ReceivableStatus' })
  paymentStatus!: ReceivableStatus;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  dueDate!: Date | null;
  @ApiProperty({ type: () => SaleLineSummaryDto })
  lineSummary!: SaleLineSummaryDto;
  @ApiProperty({ type: () => SaleDeliveryDto, nullable: true })
  delivery!: SaleDeliveryDto | null;
}

/** One payment taken against a sale, oldest first (`GET /sales/:id/payments`). */
export class SalePaymentResponseDto {
  @ApiProperty() paymentId!: string;
  @ApiProperty({ description: 'Decimal string.' }) amount!: string;
  @ApiProperty({ enum: PaymentMethod, enumName: 'PaymentMethod' })
  method!: PaymentMethod;
  @ApiProperty({ type: String, format: 'date-time' })
  transactionDate!: Date;
  @ApiProperty({ type: String, nullable: true })
  referenceNumber!: string | null;
  @ApiProperty() financialAccountId!: string;
}

/** The sale's receivable after a payment, with the derived balance. */
export class SaleReceivableResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() saleId!: string;
  @ApiProperty({ type: String, nullable: true }) customerId!: string | null;
  @ApiProperty({ description: 'Decimal string.' }) totalAmount!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  dueDate!: Date | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  closedAt!: Date | null;
  @ApiProperty({ description: 'Decimal string.' }) outstanding!: string;
  @ApiProperty({ enum: ReceivableStatus, enumName: 'ReceivableStatus' })
  status!: ReceivableStatus;
}

export class ReceivedPaymentResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty({ description: 'Decimal string.' }) amount!: string;
  @ApiProperty({ enum: PaymentMethod, enumName: 'PaymentMethod' })
  method!: PaymentMethod;
  @ApiProperty({ type: String, format: 'date-time' })
  transactionDate!: Date;
  @ApiProperty() financialAccountId!: string;
}

/** `POST /sales/:id/payments` payload. */
export class ReceiveSalePaymentResponseDto {
  @ApiProperty({ type: () => ReceivedPaymentResponseDto })
  payment!: ReceivedPaymentResponseDto;
  @ApiProperty({ type: () => SaleReceivableResponseDto })
  receivable!: SaleReceivableResponseDto;
}

// Compile-time guard (RD-140): the list row must keep matching the service's `SaleListRow`.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Assert<T extends true> = T;
export type SaleListRowShapeGuard = Assert<
  Same<SaleListRow, SaleListRowResponseDto>
>;
