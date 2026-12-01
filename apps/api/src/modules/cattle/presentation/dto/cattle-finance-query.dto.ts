import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, Matches } from 'class-validator';
import { toBoolean } from 'src/common/dto';

export class CattleFinanceQueryDto {
  /** YYYY-MM filter (e.g. "2026-01"). Defaults to the current month. */
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}$/, { message: 'period must be YYYY-MM' })
  period?: string;

  /** Start date filter (YYYY-MM-DD, inclusive). */
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'from must be YYYY-MM-DD' })
  from?: string;

  /** End date filter (YYYY-MM-DD, inclusive). */
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'to must be YYYY-MM-DD' })
  to?: string;

  /** When true, return all-time totals instead of a single month or date range. */
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  allTime?: boolean;
}
