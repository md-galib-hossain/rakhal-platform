import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsIn, IsOptional, IsString } from 'class-validator';
import { FeedClass } from '@prisma/client';
import { CursorPaginationQueryDto } from 'src/common/pagination';
import { toBoolean, trimString } from 'src/common/dto';
import type { StockStatus } from '../../domain/medicine-status';

/** Query for `GET /inventory/feed-items` — cursor-paginated with search + class filter. */
export class ListFeedItemQueryDto extends CursorPaginationQueryDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  search?: string;

  @IsOptional()
  @IsEnum(FeedClass)
  feedClass?: FeedClass;

  /** Derived stock level: out (stock ≤ 0) · low (0 < stock ≤ threshold) · adequate (stock > threshold). */
  @IsOptional()
  @Transform(trimString)
  @IsIn(['out', 'low', 'adequate'])
  stock?: StockStatus;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  includeArchived = false;

  /** `false` hides the zero-stock items auto-created for finalized concentrates. Default: shown. */
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  includePromoted?: boolean;
}
