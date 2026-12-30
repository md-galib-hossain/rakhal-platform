import { IsIn, IsOptional } from 'class-validator';
import { CursorPaginationQueryDto } from 'src/common/pagination';

/** `GET /health/withholding`. Soonest to be free first; `sortOrder` is ignored. */
export class WithholdingQueryDto extends CursorPaginationQueryDto {
  /** Only animals with this held. */
  @IsOptional()
  @IsIn(['milk', 'meat'])
  kind?: 'milk' | 'meat';
}
