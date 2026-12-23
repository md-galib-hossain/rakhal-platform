import { Transform, Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  FeedConcentrationKind,
  FeedTargetType,
  PaymentMethod,
} from '@prisma/client';
import { toBoolean, trimString } from 'src/common/dto';
import { CursorPaginationQueryDto } from 'src/common/pagination';

/** Query for `GET /feed/concentrations` (RAKHAL-310 — not cursor-paginated, this list is small and
 * farm-scoped, so it stays a plain array response; only the archived-toggle was missing). */
export class ListConcentrationsQueryDto {
  @IsOptional()
  @IsEnum(FeedConcentrationKind)
  kind?: FeedConcentrationKind;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  includeArchived = false;
}

/** Query for `GET /feed/concentrations/page`: the same list as above, but cursor-paged and searchable by name
 * (the plain array route returns every row of the farm, which is thousands on a busy one). */
export class ListConcentrationsPageQueryDto extends CursorPaginationQueryDto {
  @IsOptional()
  @IsEnum(FeedConcentrationKind)
  kind?: FeedConcentrationKind;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  includeArchived = false;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(80)
  search?: string;
}

/** One recipe line: exactly one of `feedItemId` (an inventory feed item, stocked or not) or `feedStockId` (a prepared batch). */
export class ConcentrationItemDto {
  @IsNumber()
  @Min(0)
  amountKg!: number;

  /** The inventory feed item this line uses. Nutrition and price come from the item (its profile and
   * effective price) — stock is NOT required to formulate. Mutually exclusive with `feedStockId`. */
  @IsOptional()
  @Transform(trimString)
  @IsString()
  feedItemId?: string;

  /** RAKHAL-447: pin the line to one lot of `feedItemId`; omitted = the FIFO head at the time of use. */
  @IsOptional()
  @Transform(trimString)
  @IsString()
  feedItemBatchId?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  feedStockId?: string;
}

/** `POST /feed/concentrations` — create a concentration template (RAKHAL-082, §12.4). */
export class CreateConcentrationDto {
  /** Explicit "Concentrate Mixer" vs "Feed Mixture" discriminator (user request 2026-07-18) — see
   * `FeedConcentration.kind`'s Prisma doc comment. The service nulls out every target field below
   * when this is `CONCENTRATE_TEMPLATE`, regardless of what the caller sends. */
  @IsEnum(FeedConcentrationKind)
  kind!: FeedConcentrationKind;

  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  durationDays?: number;

  @IsOptional()
  @IsEnum(FeedTargetType)
  targetType?: FeedTargetType;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  cattleId?: string;

  /** W1: required with `targetType: GROUP`; the live members of the group are the target. */
  @IsOptional()
  @Transform(trimString)
  @IsString()
  animalGroupId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  targetWeightKg?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  targetMilkL?: number;

  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => ConcentrationItemDto)
  items!: ConcentrationItemDto[];
}

/** `POST /feed/concentrations/:id/finalize` body. `paymentMethod` is required only when
 * finalizing a `FEED_MIXTURE` (TMR) — that's the only kind that incurs a real cost against the
 * farm's money; a `CONCENTRATE_TEMPLATE` finalize never posts a journal entry and ignores this
 * field. Service-level check (not `@IsNotEmpty`), since the requirement is conditional on the
 * row's own `kind`, not statically knowable from the body alone.
 *
 * `batchQuantityKg` (RAKHAL-406): only meaningful for `CONCENTRATE_TEMPLATE` — how many kg of
 * this concentrate mix the farmer actually produced this batch, becomes the new `FeedItem`'s
 * `currentStock`. Optional — defaults to the formula's own `totalAsFedKg` (sum of item
 * `amountKg`) when omitted, so most calls need no override. Ignored for `FEED_MIXTURE`, which
 * already derives its `FeedStock` quantity from `totalAsFedKg` unconditionally. */
export class FinalizeConcentrationDto {
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  /** RAKHAL-393 (closes RD-066): the real `FinancialAccount` to pay a Total Mixed Ration finalize
   * from (`AccountPicker`) — required (service-level) when finalizing a `FEED_MIXTURE`. Replaces
   * the deleted `resolveFinancialAccountId` "oldest active account of that type" stopgap. */
  @IsOptional()
  @Transform(trimString)
  @IsString()
  financialAccountId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0.001)
  batchQuantityKg?: number;
}

/** `PATCH /feed/concentrations/:id` — partial update; `items` replaces the lines if present. */
export class UpdateConcentrationDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  name?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  durationDays?: number;

  @IsOptional()
  @IsEnum(FeedTargetType)
  targetType?: FeedTargetType;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  cattleId?: string;

  /** W1: required with `targetType: GROUP`; the live members of the group are the target. */
  @IsOptional()
  @Transform(trimString)
  @IsString()
  animalGroupId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  targetWeightKg?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  targetMilkL?: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ConcentrationItemDto)
  items?: ConcentrationItemDto[];
}

/** `POST /feed/concentrations/bulk-delete` — multi-select delete (user request 2026-07-18); soft-deletes
 * every id that belongs to the caller's farm and is still active, silently ignoring any id that
 * doesn't (another farm's row, already-archived, or unknown) rather than erroring the whole batch. */
export class BulkDeleteConcentrationDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  ids!: string[];
}

/** `POST /feed/concentrations/normalize` — scale a draft formula to meet requirements. */
export class NormalizeConcentrationDto {
  @IsNumber()
  @Min(1)
  weightKg!: number;

  @IsNumber()
  @Min(0)
  milkTargetL!: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  milkFatPct?: number;

  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => ConcentrationItemDto)
  items!: ConcentrationItemDto[];
}
