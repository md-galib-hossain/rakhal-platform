import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsNumber, IsOptional, Max, Min } from 'class-validator';
import { toNumber, trimString } from 'src/common/dto';

export type DashboardPeriod = 'today' | 'week' | 'month';

/** Widget frequency selector (PRD §7.3 — Today / Week / Month). */
export class DashboardPeriodQueryDto {
  @IsOptional()
  @Transform(trimString)
  @IsIn(['today', 'week', 'month'])
  period: DashboardPeriod = 'today';
}

export class DashboardWeatherQueryDto {
  @ApiPropertyOptional({
    description: 'Latitude (defaults to 23.8103 for Dhaka, Bangladesh)',
    default: 23.8103,
  })
  @IsOptional()
  @Transform(toNumber)
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat?: number;

  @ApiPropertyOptional({
    description: 'Longitude (defaults to 90.4125 for Dhaka, Bangladesh)',
    default: 90.4125,
  })
  @IsOptional()
  @Transform(toNumber)
  @IsNumber()
  @Min(-180)
  @Max(180)
  lon?: number;
}
