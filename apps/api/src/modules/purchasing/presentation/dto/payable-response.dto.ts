import { ApiProperty } from '@nestjs/swagger';
import type { Prisma } from '@prisma/client';
import type { CursorPage } from 'src/common/pagination/cursor-page.type';
import type { PayableService } from '../../application/payable.service';
import { PayableStatus } from '../../domain/payable-status';

/** A payable list / detail row (`GET /purchasing/payables[/:id]`). */
export class PayableRowResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() farmId!: string;
  @ApiProperty({ type: String, nullable: true }) purchaseId!: string | null;
  @ApiProperty({ type: String, nullable: true }) expenseId!: string | null;
  @ApiProperty({ type: String, nullable: true }) supplierId!: string | null;
  @ApiProperty({ type: String, description: 'Decimal string.' })
  totalAmount!: Prisma.Decimal;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  dueDate!: Date | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  closedAt!: Date | null;
  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;
  @ApiProperty({ type: String, description: 'Decimal string.' })
  outstanding!: string;
  @ApiProperty({ enum: PayableStatus, enumName: 'PayableStatus' })
  status!: PayableStatus;
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Purchase number, or the description of an expense.',
  })
  documentReference!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'Supplier name.' })
  partyName!: string | null;
}

// Compile-time guard: the class must keep matching the service's return types.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Assert<T extends true> = T;
export type PayableShapeGuards = [
  Assert<
    Same<Awaited<ReturnType<PayableService['findOne']>>, PayableRowResponseDto>
  >,
  Assert<
    Same<
      Awaited<ReturnType<PayableService['listPayables']>>,
      CursorPage<PayableRowResponseDto>
    >
  >,
];
