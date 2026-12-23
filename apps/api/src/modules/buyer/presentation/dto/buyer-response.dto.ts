import { ApiProperty } from '@nestjs/swagger';
import { BuyerType } from '@prisma/client';

const DISPATCH_STATUSES = ['PENDING', 'DELIVERED', 'CANCELLED'] as const;
const BUYER_STATUSES = ['ACTIVE', 'INACTIVE'] as const;

/** One row of `GET /buyers`: the buyer plus its sales aggregates. */
export class BuyerListItemResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() farmId!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) contactPerson!: string | null;
  @ApiProperty({ type: String, nullable: true }) phone!: string | null;
  @ApiProperty({ type: String, nullable: true }) email!: string | null;
  @ApiProperty({ enum: BuyerType, enumName: 'BuyerType' })
  buyerType!: BuyerType;
  @ApiProperty() paymentTermsDays!: number;
  @ApiProperty() basePricePerLitre!: number;
  @ApiProperty() baseFatPct!: number;
  @ApiProperty() fatBonusPer01Pct!: number;
  @ApiProperty() sccThreshold!: number;
  @ApiProperty() sccPenaltyPer100k!: number;
  @ApiProperty({ type: [String] }) collectionDays!: string[];
  @ApiProperty({ type: String, nullable: true }) collectionTime!: string | null;
  @ApiProperty({ type: String, nullable: true }) bankDetails!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  deletedAt!: Date | null;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: Date;
  @ApiProperty({ type: String, format: 'date-time' }) updatedAt!: Date;
  @ApiProperty({ description: 'Decimal string.' }) totalPurchased!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  lastPurchaseAt!: string | null;
  @ApiProperty({ description: 'Decimal string.' }) outstanding!: string;
  @ApiProperty({ enum: BUYER_STATUSES }) status!: 'ACTIVE' | 'INACTIVE';
}

/** `GET /buyers/summary`. */
export class BuyersSummaryResponseDto {
  @ApiProperty() totalBuyers!: number;
  @ApiProperty() activeBuyers!: number;
  @ApiProperty({ description: 'Decimal string.' }) totalSales!: string;
  @ApiProperty({ description: 'Decimal string.' }) totalOutstanding!: string;
}

export class DispatchBuyerRefDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
}

/** A milk dispatch with its derived status (`GET /buyers/dispatches`, receipt and cancel responses). */
export class DispatchRowResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() farmId!: string;
  @ApiProperty() buyerId!: string;
  @ApiProperty() dispatchNumber!: string;
  @ApiProperty({ type: String, nullable: true }) driverName!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  cancelledAt!: Date | null;
  @ApiProperty({ type: String, format: 'date-time' }) dispatchedAt!: Date;
  @ApiProperty() volumeDispatchedL!: number;
  @ApiProperty({ type: Number, nullable: true }) volumeReceivedL!:
    | number
    | null;
  @ApiProperty({ type: Number, nullable: true }) fatPct!: number | null;
  @ApiProperty({ type: Number, nullable: true }) scc!: number | null;
  @ApiProperty({ type: Number, nullable: true }) discrepancyL!: number | null;
  @ApiProperty() discrepancyFlagged!: boolean;
  @ApiProperty() basePricePerLitre!: number;
  @ApiProperty() fatBonus!: number;
  @ApiProperty() sccPenalty!: number;
  @ApiProperty() calculatedAmount!: number;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  paymentDueDate!: Date | null;
  @ApiProperty() paidAmount!: number;
  @ApiProperty({ type: String, nullable: true }) saleId!: string | null;
  @ApiProperty({ type: String, nullable: true }) notes!: string | null;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: Date;
  @ApiProperty({ enum: DISPATCH_STATUSES })
  status!: 'PENDING' | 'DELIVERED' | 'CANCELLED';
}

/** A dispatch row of the list route: the dispatch plus its buyer's id and name. */
export class DispatchListRowResponseDto extends DispatchRowResponseDto {
  @ApiProperty({ type: () => DispatchBuyerRefDto })
  buyer!: DispatchBuyerRefDto;
}

export class DispatchStatShareDto {
  @ApiProperty() count!: number;
  @ApiProperty() pct!: number;
}

/** `GET /buyers/dispatches/summary`. */
export class DispatchesSummaryResponseDto {
  @ApiProperty() total!: number;
  @ApiProperty({ type: () => DispatchStatShareDto })
  delivered!: DispatchStatShareDto;
  @ApiProperty({ type: () => DispatchStatShareDto })
  inTransit!: DispatchStatShareDto;
  @ApiProperty({ type: () => DispatchStatShareDto })
  cancelled!: DispatchStatShareDto;
}

/** `POST /milk/dispatch` payload: what the farmer needs to confirm the sale. */
export class RecordDispatchResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() dispatchNumber!: string;
  @ApiProperty() buyerName!: string;
  @ApiProperty({ type: String, nullable: true }) driverName!: string | null;
  @ApiProperty() volumeDispatchedL!: number;
  @ApiProperty({ type: Number, nullable: true }) volumeReceivedL!:
    | number
    | null;
  @ApiProperty({ type: Number, nullable: true }) discrepancyL!: number | null;
  @ApiProperty() discrepancyFlagged!: boolean;
  @ApiProperty() calculatedAmount!: number;
  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    description:
      'Per-component price breakdown (base, fat bonus, SCC penalty, total).',
  })
  priceBreakdown!: Record<string, unknown>;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  paymentDueDate!: Date | null;
  @ApiProperty() amountReceived!: number;
  @ApiProperty() tankUpdated!: boolean;
  @ApiProperty({ type: String, nullable: true }) saleId!: string | null;
  @ApiProperty({ enum: DISPATCH_STATUSES })
  status!: 'PENDING' | 'DELIVERED' | 'CANCELLED';
}
