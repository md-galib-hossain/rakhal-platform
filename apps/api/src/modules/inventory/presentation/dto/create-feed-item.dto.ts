import { Transform, Type } from 'class-transformer';
import {
  IsDefined,
  IsEnum,
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { FeedClass, FeedSubType } from '@prisma/client';
import { trimString } from 'src/common/dto';
import { NutritionInputDto } from './nutrition-input.dto';

/** Create a feed inventory item — the single definition of a feed (forage, concentrate, mineral,
 * vitamin or additive; `feedClass` is the scientific class). Tenant comes from the token. The item exists
 * independent of stock: nutrition is required, stock is optional (`initialStock` > 0 also creates a first
 * lot). `defaultCostPerUnit` is the reference price (Tk per `unit`) used for formulation cost when no lot
 * exists. */
export class CreateFeedItemDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsEnum(FeedClass)
  feedClass!: FeedClass;

  @IsOptional()
  @IsEnum(FeedSubType)
  feedSubType?: FeedSubType;

  /** The item's nutrition profile (dm, cp, me required; the rest optional, null = not measured). */
  @IsDefined()
  @ValidateNested()
  @Type(() => NutritionInputDto)
  nutrition!: NutritionInputDto;

  /** Reference price in Tk per `unit` — works with zero stock. Defaults to `costPerUnit` when omitted. */
  @IsOptional()
  @IsNumber()
  @Min(0)
  defaultCostPerUnit?: number;

  /** Free-text lot code for the first batch, if any (indexed, recall lookup). */
  @IsOptional()
  @Transform(trimString)
  @IsString()
  batchCode?: string;

  /** Unit catalog id (`Unit.id`, `GET /inventory/units`) — replaces the old free-text unit label. */
  @IsString()
  @IsNotEmpty()
  unitId!: string;

  /** Kg per unit, for bag → kg equivalent display. */
  @IsOptional()
  @IsNumber()
  @Min(0)
  kgPerUnit?: number;

  /** Optional opening stock; > 0 creates a first lot, 0/omitted creates the item with no lot. */
  @IsOptional()
  @IsNumber()
  @Min(0)
  initialStock?: number;

  /** First lot's cost per unit (only used when `initialStock` > 0; defaults to `defaultCostPerUnit`). */
  @IsOptional()
  @IsNumber()
  @Min(0)
  costPerUnit?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  lowStockThreshold?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  moisturePct?: number;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  supplier?: string;

  /** First lot's purchase date (defaults to today). */
  @IsOptional()
  @IsISO8601()
  purchaseDate?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  notes?: string;
}
