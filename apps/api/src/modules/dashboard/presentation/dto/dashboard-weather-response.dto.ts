import { ApiProperty } from '@nestjs/swagger';

export class DashboardWeatherResponseDto {
  @ApiProperty({ type: Number, nullable: true })
  tempC!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  humidityPct!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  weatherCode!: number | null;
}
