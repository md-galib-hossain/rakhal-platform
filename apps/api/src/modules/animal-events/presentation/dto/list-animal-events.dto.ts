import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import {
  ANIMAL_EVENT_TYPES,
  type AnimalEventTypeKey,
} from '../../domain/catalogue';
import { EVENT_GROUPS } from './list-cattle-events.dto';

export class ListFarmEventsDto {
  @ApiPropertyOptional({ description: 'Opaque cursor from a previous page.' })
  @IsOptional()
  @IsString()
  cursor?: string;

  @ApiPropertyOptional({ default: 30, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 30;

  @ApiPropertyOptional({ enum: EVENT_GROUPS, enumName: 'TimelineGroup' })
  @IsOptional()
  @IsIn(EVENT_GROUPS)
  group?: (typeof EVENT_GROUPS)[number];

  @ApiPropertyOptional({
    enum: ANIMAL_EVENT_TYPES,
    enumName: 'AnimalEventType',
  })
  @IsOptional()
  @IsIn(ANIMAL_EVENT_TYPES)
  type?: AnimalEventTypeKey;

  @ApiPropertyOptional({ description: 'Filter to a single animal.' })
  @IsOptional()
  @IsString()
  cattleId?: string;

  @ApiPropertyOptional({ description: 'Filter by the animal current shed.' })
  @IsOptional()
  @IsString()
  shedId?: string;

  @ApiPropertyOptional({ description: 'Filter by animal group membership.' })
  @IsOptional()
  @IsString()
  groupId?: string;

  @ApiPropertyOptional({ description: 'Inclusive lower bound (ISO-8601).' })
  @IsOptional()
  @IsISO8601()
  from?: string;

  @ApiPropertyOptional({ description: 'Inclusive upper bound (ISO-8601).' })
  @IsOptional()
  @IsISO8601()
  to?: string;

  @ApiPropertyOptional({
    description: 'Include VOIDED events (default: hidden).',
  })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  includeVoided?: boolean;
}

const NULLABLE_STRING = { type: String, nullable: true } as const;
const NULLABLE_DATE = { type: Date, nullable: true } as const;

export class AnimalEventCattleDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  tagNumber!: string;

  @ApiProperty(NULLABLE_STRING)
  name!: string | null;

  @ApiProperty(NULLABLE_STRING)
  shedName!: string | null;
}

export class AnimalEventCreatedByDto {
  @ApiProperty()
  id!: string;

  @ApiProperty(NULLABLE_STRING)
  name!: string | null;
}

export class AnimalEventListItemDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  cattleId!: string;

  @ApiProperty({ type: () => AnimalEventCattleDto })
  cattle!: AnimalEventCattleDto;

  @ApiProperty({ enum: ANIMAL_EVENT_TYPES, enumName: 'AnimalEventType' })
  type!: AnimalEventTypeKey;

  @ApiProperty({ enum: EVENT_GROUPS, enumName: 'TimelineGroup' })
  group!: (typeof EVENT_GROUPS)[number];

  @ApiProperty({ type: Date })
  eventAt!: Date;

  @ApiProperty({ enum: ['RECORDED', 'HISTORICAL'] })
  provenance!: 'RECORDED' | 'HISTORICAL';

  @ApiProperty({ enum: ['ACTIVE', 'VOIDED'] })
  status!: 'ACTIVE' | 'VOIDED';

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    nullable: true,
  })
  payload!: Record<string, unknown> | null;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    nullable: true,
  })
  detail!: Record<string, unknown> | null;

  @ApiProperty(NULLABLE_STRING)
  notes!: string | null;

  @ApiProperty(NULLABLE_STRING)
  batchId!: string | null;

  @ApiProperty(NULLABLE_STRING)
  customTypeId!: string | null;

  @ApiProperty(NULLABLE_DATE)
  voidedAt!: Date | null;

  @ApiProperty({ type: () => AnimalEventCreatedByDto })
  createdBy!: AnimalEventCreatedByDto;
}
