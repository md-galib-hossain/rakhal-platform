import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsIn, IsOptional, IsString } from 'class-validator';
import { EquipmentType } from '@prisma/client';
import { CursorPaginationQueryDto } from 'src/common/pagination';
import { toBoolean, trimString } from 'src/common/dto';
import type { StockStatus } from '../../domain/medicine-status';

/** Query for `GET /inventory/equipment` — cursor-paginated with search + type. */
export class ListEquipmentQueryDto extends CursorPaginationQueryDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  search?: string;

  @IsOptional()
  @IsEnum(EquipmentType)
  type?: EquipmentType;

  /** Derived stock level: out (stock ≤ 0) · low (0 < stock ≤ threshold) · adequate (stock > threshold). */
  @IsOptional()
  @Transform(trimString)
  @IsIn(['out', 'low', 'adequate'])
  stock?: StockStatus;

  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean()
  includeArchived = false;
}
