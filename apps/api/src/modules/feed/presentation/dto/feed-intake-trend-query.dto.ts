import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

/** `GET /feed/cattle/:cattleId/intake-trend` — trailing `days`-day DMI trend (1..30, default 7). */
export class FeedIntakeTrendQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(30)
  days?: number;
}
