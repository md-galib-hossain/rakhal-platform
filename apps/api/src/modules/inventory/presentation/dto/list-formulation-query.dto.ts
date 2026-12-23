import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { FeedClass } from '@prisma/client';
import { trimString } from 'src/common/dto';

/**
 * Query for `GET /inventory/feed-items/formulation`. Every param is optional: with none, the first page
 * (up to 500 items, feed class then name) comes back and `meta.hasNextPage` / `meta.endCursor` say
 * whether more exist.
 */
export class ListFormulationQueryDto {
  /** Case-insensitive "name contains" filter. */
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(120)
  search?: string;

  /** Restrict to one feed class. */
  @IsOptional()
  @IsEnum(FeedClass)
  feedClass?: FeedClass;

  /** Page size, 1..500 (default 500). */
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;

  /** Opaque cursor from the previous response's `meta.endCursor`. Omit for page 1. */
  @IsOptional()
  @IsString()
  cursor?: string;
}
