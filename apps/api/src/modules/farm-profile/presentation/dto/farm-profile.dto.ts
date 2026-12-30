import { IsBoolean, ValidateIf } from 'class-validator';

/** Optional, but `null` is rejected (`IsOptional` would let it through to a non-null column). */
const Omittable = () => ValidateIf((_, value) => value !== undefined);

/** `PUT /farm-profiles/mine/sharing`. Omitted fields keep their value. */
export class UpdateSharingDto {
  /** True makes the profile visible to other farms; needs `accept_data_visibility_terms`. */
  @Omittable()
  @IsBoolean()
  published?: boolean;

  @Omittable()
  @IsBoolean()
  accept_data_visibility_terms?: boolean;

  @Omittable()
  @IsBoolean()
  share_animals?: boolean;

  @Omittable()
  @IsBoolean()
  share_milk?: boolean;

  @Omittable()
  @IsBoolean()
  share_kpis?: boolean;

  @Omittable()
  @IsBoolean()
  share_achievements?: boolean;

  @Omittable()
  @IsBoolean()
  share_rank?: boolean;
}
