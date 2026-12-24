import { FixedAssetCategory } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  registerDecorator,
  ValidationArguments,
} from 'class-validator';
import { trimString } from 'src/common/dto';
import { localDateIso } from 'src/common/farm-time/farm-time';

/** An asset is bought today or earlier (the farm's calendar day, not the UTC one). */
function IsNotFutureDate() {
  return (target: object, propertyName: string) =>
    registerDecorator({
      name: 'isNotFutureDate',
      target: target.constructor,
      propertyName,
      validator: {
        validate: (value: unknown) =>
          typeof value === 'string' && value.slice(0, 10) <= localDateIso(),
        defaultMessage: () => 'purchaseDate cannot be in the future',
      },
    });
}

function NotAbovePurchasePrice() {
  return (target: object, propertyName: string) =>
    registerDecorator({
      name: 'notAbovePurchasePrice',
      target: target.constructor,
      propertyName,
      validator: {
        validate: (value: number, args: ValidationArguments) =>
          value <= (args.object as { purchasePrice: number }).purchasePrice,
        defaultMessage: () => 'salvageValue cannot exceed purchasePrice',
      },
    });
}

export class CreateFixedAssetDto {
  @IsString()
  @MaxLength(120)
  @Transform(trimString)
  name!: string;

  @IsOptional()
  @IsEnum(FixedAssetCategory)
  category?: FixedAssetCategory;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsDateString()
  @IsNotFutureDate()
  purchaseDate!: string;

  @IsNumber()
  @Min(0)
  purchasePrice!: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  usefulLifeYears?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @NotAbovePurchasePrice()
  salvageValue?: number;
}
