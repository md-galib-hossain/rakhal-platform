import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Matches, Max, Min } from 'class-validator';
import type {
  HerdSize,
  RatingCategory,
} from 'src/modules/rating/domain/aqr-rules';
import {
  HERD_SIZES,
  RATING_CATEGORIES,
} from 'src/modules/rating/domain/aqr-rules';

export type ScoreboardScope = 'national' | 'district' | 'division';
export type ScoreboardView = 'star_cows' | 'top_firms';

/** `GET /scoreboard/animals` — the farm's own animals. Offset-paged: ranks are absolute. */
export class FarmBoardQueryDto {
  @IsOptional()
  @IsIn(RATING_CATEGORIES)
  category: RatingCategory = 'COW';

  /** Season `YYYY-MM`; the running month when omitted. */
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
  month?: string;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(50)
  per_page = 50;
}

/** `GET /scoreboard/leaderboard` — animals or farms of every farm that joined. */
export class LeaderboardQueryDto extends FarmBoardQueryDto {
  @IsOptional()
  @IsIn(['national', 'district', 'division'])
  scope: ScoreboardScope = 'national';

  @IsOptional()
  @IsIn(['star_cows', 'top_firms'])
  view: ScoreboardView = 'star_cows';

  /** `top_firms` only; the viewer's own bracket when omitted. */
  @IsOptional()
  @IsIn(HERD_SIZES)
  herd_size?: HerdSize;
}
