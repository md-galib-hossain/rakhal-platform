import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { Matches } from 'class-validator';

const upper = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

export class FarmPublicIdParamDto {
  @ApiProperty({ example: 'F-7K4M2', description: 'Rakhal ID of a farm' })
  @Transform(upper)
  @Matches(/^F-[0-9A-Z]{5}$/)
  publicId!: string;
}

export class AnimalPublicIdParamDto {
  @ApiProperty({ example: 'A-7K4M2X', description: 'Rakhal ID of an animal' })
  @Transform(upper)
  @Matches(/^A-[0-9A-Z]{6}$/)
  publicId!: string;
}
