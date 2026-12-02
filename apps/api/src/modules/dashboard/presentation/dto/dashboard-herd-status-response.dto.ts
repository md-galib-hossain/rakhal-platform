import { ApiProperty } from '@nestjs/swagger';

export class DashboardProductionBreakdownDto {
  @ApiProperty()
  milking!: number;

  @ApiProperty()
  dry!: number;

  @ApiProperty()
  fresh!: number;
}

export class DashboardCategoryBreakdownDto {
  @ApiProperty()
  calf!: number;

  @ApiProperty()
  heifer!: number;

  @ApiProperty()
  cow!: number;

  @ApiProperty()
  bull!: number;

  @ApiProperty()
  steer!: number;
}

export class DashboardReproductiveBreakdownDto {
  @ApiProperty()
  open!: number;

  @ApiProperty()
  inseminated!: number;

  @ApiProperty()
  pregnant!: number;

  @ApiProperty()
  dryPeriod!: number;
}

export class DashboardHealthBreakdownDto {
  @ApiProperty()
  healthy!: number;

  @ApiProperty()
  sick!: number;

  @ApiProperty()
  inTreatment!: number;

  @ApiProperty()
  withholding!: number;
}

export class DashboardCalvesBreakdownDto {
  @ApiProperty()
  total!: number;

  @ApiProperty()
  newborn_0_7!: number;

  @ApiProperty()
  young_7_60!: number;

  @ApiProperty()
  pre_weaning_60_90!: number;

  @ApiProperty()
  post_weaning_90plus!: number;
}

export class DashboardDisposedBreakdownDto {
  @ApiProperty()
  total!: number;

  @ApiProperty()
  sold!: number;

  @ApiProperty()
  culled!: number;

  @ApiProperty()
  deceased!: number;
}

export class DashboardHerdStatusResponseDto {
  @ApiProperty()
  totalActive!: number;

  @ApiProperty({ type: DashboardProductionBreakdownDto })
  productionBreakdown!: DashboardProductionBreakdownDto;

  @ApiProperty({ type: DashboardCategoryBreakdownDto })
  categoryBreakdown!: DashboardCategoryBreakdownDto;

  @ApiProperty({ type: DashboardReproductiveBreakdownDto })
  reproductiveBreakdown!: DashboardReproductiveBreakdownDto;

  @ApiProperty({ type: DashboardHealthBreakdownDto })
  healthBreakdown!: DashboardHealthBreakdownDto;

  @ApiProperty({ type: DashboardCalvesBreakdownDto })
  calves!: DashboardCalvesBreakdownDto;

  @ApiProperty({ type: DashboardDisposedBreakdownDto })
  disposedBreakdown!: DashboardDisposedBreakdownDto;

  @ApiProperty()
  fatteningCount!: number;

  @ApiProperty()
  repeatBreederCount!: number;
}
