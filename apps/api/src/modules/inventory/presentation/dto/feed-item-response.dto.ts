import { ApiProperty } from '@nestjs/swagger';
import { FeedClass, FeedSubType, NutritionSource } from '@prisma/client';
import type { CursorPage } from 'src/common/pagination/cursor-page.type';
import type { FeedItemService } from '../../application/services/feed-item.service';
import type { StockStatus } from '../../domain/medicine-status';
import { UnitResponseDto } from './inventory-response.dto';

/**
 * Documented response shapes for the Inventory feed-item routes (RD-140). Every class mirrors what
 * `FeedItemService` returns and is pinned to it by a compile-time guard at the bottom of this file. This
 * service returns camelCase keys. `Date` fields are ISO-8601 strings on the wire; quantities and costs are
 * plain JSON numbers.
 */

const DATE_TIME = { type: String, format: 'date-time' } as const;
const NULLABLE_NUMBER = { type: Number, nullable: true } as const;
const NULLABLE_STRING = { type: String, nullable: true } as const;
const STOCK_STATUS = ['out', 'low', 'adequate'] as const;

/** One nutrition profile (a snapshot of the nutrient figures, % of dry matter). */
export class FeedItemNutritionDto {
  @ApiProperty() id!: string;
  @ApiProperty() dmPct!: number;
  @ApiProperty() cpPct!: number;
  @ApiProperty() meMjPerKgDm!: number;
  @ApiProperty(NULLABLE_NUMBER) fatPct!: number | null;
  @ApiProperty(NULLABLE_NUMBER) ndfPct!: number | null;
  @ApiProperty(NULLABLE_NUMBER) adfPct!: number | null;
  @ApiProperty(NULLABLE_NUMBER) rdpPct!: number | null;
  @ApiProperty(NULLABLE_NUMBER) rupPct!: number | null;
  @ApiProperty(NULLABLE_NUMBER) starchPct!: number | null;
  @ApiProperty(NULLABLE_NUMBER) sugarsPct!: number | null;
  @ApiProperty(NULLABLE_NUMBER) calciumPct!: number | null;
  @ApiProperty(NULLABLE_NUMBER) phosphorusPct!: number | null;
  @ApiProperty(NULLABLE_NUMBER) tdnPct!: number | null;
  @ApiProperty() moisturePct!: number;
  @ApiProperty({ enum: NutritionSource, enumName: 'NutritionSource' })
  nutritionSource!: NutritionSource;
  @ApiProperty(NULLABLE_STRING) sourceRef!: string | null;
  @ApiProperty(NULLABLE_STRING) note!: string | null;
  @ApiProperty(NULLABLE_STRING) supersedesId!: string | null;
  @ApiProperty(DATE_TIME) createdAt!: Date;
}

/** One purchased batch of a feed item with its own nutrition profile. */
export class FeedItemBatchDto {
  @ApiProperty() id!: string;
  @ApiProperty(NULLABLE_STRING) batchCode!: string | null;
  @ApiProperty() currentStock!: number;
  @ApiProperty() costPerUnit!: number;
  @ApiProperty(DATE_TIME) purchaseDate!: Date;
  @ApiProperty(NULLABLE_STRING) notes!: string | null;
  @ApiProperty(DATE_TIME) createdAt!: Date;
  @ApiProperty(DATE_TIME) updatedAt!: Date;
  @ApiProperty() nutritionProfileId!: string;
  @ApiProperty({ type: () => FeedItemNutritionDto })
  nutrition!: FeedItemNutritionDto;
}

/** A feed item with its batches and the figures rolled up from them. */
export class FeedItemResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() farmId!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: FeedClass, enumName: 'FeedClass' })
  feedClass!: FeedClass;
  @ApiProperty({ enum: FeedSubType, enumName: 'FeedSubType', nullable: true })
  feedSubType!: FeedSubType | null;
  @ApiProperty({
    description: "The item's current (immutable) nutrition profile.",
  })
  nutritionProfileId!: string;
  @ApiProperty({
    ...NULLABLE_NUMBER,
    description:
      'Reference price in Tk per unit, used when the item has no lot.',
  })
  defaultCostPerUnit!: number | null;
  @ApiProperty({
    ...NULLABLE_STRING,
    description:
      'Set on the zero-stock item promoted from a finalized concentrate.',
  })
  sourceConcentrationId!: string | null;
  @ApiProperty() unitId!: string;
  @ApiProperty(NULLABLE_NUMBER) kgPerUnit!: number | null;
  @ApiProperty() lowStockThreshold!: number;
  @ApiProperty(NULLABLE_STRING) supplier!: string | null;
  @ApiProperty(NULLABLE_STRING) notes!: string | null;
  @ApiProperty({ ...DATE_TIME, nullable: true }) deletedAt!: Date | null;
  @ApiProperty() createdBy!: string;
  @ApiProperty(DATE_TIME) createdAt!: Date;
  @ApiProperty(DATE_TIME) updatedAt!: Date;
  @ApiProperty({ type: () => UnitResponseDto }) unit!: UnitResponseDto;
  @ApiProperty({
    description:
      'Sum of the batches (0 for an item with no stock); for a promoted concentrate item also its prepared batches (see preparedStockKg).',
  })
  currentStock!: number;
  @ApiProperty({ description: 'currentStock > 0; never hides the item.' })
  inStock!: boolean;
  @ApiProperty({
    ...NULLABLE_NUMBER,
    description:
      'Items promoted from a concentrate only (sourceConcentrationId set): sum of the live prepared batches (FeedStock.currentStockKg) of that concentrate, in kg; null for every other item. Already counted into currentStock / inStock / stockStatus / kgEquivalent.',
  })
  preparedStockKg!: number | null;
  @ApiProperty({
    description:
      "Newest lot's cost when any lot exists, else defaultCostPerUnit, else 0.",
  })
  costPerUnit!: number;
  @ApiProperty({ description: 'Same as costPerUnit (explicit name).' })
  effectiveCostPerUnit!: number;
  @ApiProperty({
    ...NULLABLE_NUMBER,
    description:
      'effectiveCostPerUnit / kg-per-unit; null when the unit has no kg weight.',
  })
  effectivePricePerKg!: number | null;
  @ApiProperty(DATE_TIME) purchaseDate!: Date;
  @ApiProperty() moisturePct!: number;
  @ApiProperty({ enum: STOCK_STATUS, enumName: 'StockStatus' })
  stockStatus!: StockStatus;
  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'Stock converted to kilograms; null when the unit has no kg weight.',
  })
  kgEquivalent!: number | null;
  @ApiProperty({
    type: () => FeedItemNutritionDto,
    description: "The item's current nutrition profile.",
  })
  nutrition!: FeedItemNutritionDto;
  @ApiProperty({ type: () => [FeedItemBatchDto] })
  batches!: FeedItemBatchDto[];
}

export class FeedItemBatchOwnerDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: FeedClass, enumName: 'FeedClass' })
  feedClass!: FeedClass;
  @ApiProperty({ type: () => UnitResponseDto }) unit!: UnitResponseDto;
  @ApiProperty({ ...DATE_TIME, nullable: true }) deletedAt!: Date | null;
}

/** One row of GET /inventory/feed-items/by-batch-code. */
export class FeedItemBatchLookupDto extends FeedItemBatchDto {
  @ApiProperty({ type: () => FeedItemBatchOwnerDto })
  feedItem!: FeedItemBatchOwnerDto;
}

// ─── Compile-time guards (RD-140) ───────────────────────────────────────────
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Assert<T extends true> = T;
type Ret<K extends keyof FeedItemService> = FeedItemService[K] extends (
  ...args: never[]
) => infer R
  ? Awaited<R>
  : never;

export type FeedItemShapeGuards = [
  Assert<Same<Ret<'create'>, FeedItemResponseDto>>,
  Assert<Same<Ret<'findAll'>, CursorPage<FeedItemResponseDto>>>,
  Assert<Same<Ret<'findOne'>, FeedItemResponseDto>>,
  Assert<Same<Ret<'listForFormulation'>, CursorPage<FeedItemResponseDto>>>,
  Assert<Same<Ret<'update'>, FeedItemResponseDto>>,
  Assert<Same<Ret<'createBatch'>, FeedItemResponseDto>>,
  Assert<Same<Ret<'reviseBatchNutrition'>, FeedItemResponseDto>>,
  Assert<Same<Ret<'revertBatchNutrition'>, FeedItemResponseDto>>,
  Assert<Same<Ret<'archive'>, FeedItemResponseDto>>,
  Assert<Same<Ret<'restore'>, FeedItemResponseDto>>,
  Assert<Same<Ret<'remove'>, FeedItemResponseDto>>,
  Assert<Same<Ret<'findByBatchCode'>, FeedItemBatchLookupDto[]>>,
];
