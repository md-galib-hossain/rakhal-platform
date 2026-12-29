import { ArrayUnique, IsArray, IsIn } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { ANIMAL_BADGE_CODES } from 'src/modules/rating/application/badge.service';

export class UpdateCattleBadgesDto {
  /** Every badge of this animal to keep hidden; an empty list shows them all. */
  @ApiProperty({ type: [String], enum: ANIMAL_BADGE_CODES })
  @IsArray()
  @ArrayUnique()
  @IsIn(ANIMAL_BADGE_CODES, { each: true })
  hiddenCodes!: string[];
}
