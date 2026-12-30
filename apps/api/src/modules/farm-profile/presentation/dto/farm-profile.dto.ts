import { IsBoolean, IsOptional } from 'class-validator';

/** `PUT /farm-profiles/mine/sharing`. Omitted fields keep their value. */
export class UpdateSharingDto {
  /** True makes the profile visible to other farms; needs `accept_data_visibility_terms`. */
  @IsOptional()
  @IsBoolean()
  published?: boolean;

  @IsOptional()
  @IsBoolean()
  accept_data_visibility_terms?: boolean;

  @IsOptional()
  @IsBoolean()
  share_animals?: boolean;

  @IsOptional()
  @IsBoolean()
  share_milk?: boolean;

  @IsOptional()
  @IsBoolean()
  share_kpis?: boolean;

  @IsOptional()
  @IsBoolean()
  share_achievements?: boolean;

  @IsOptional()
  @IsBoolean()
  share_rank?: boolean;
}
