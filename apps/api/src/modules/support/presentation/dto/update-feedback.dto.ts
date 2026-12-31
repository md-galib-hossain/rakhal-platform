import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { FeedbackStatus } from '@prisma/client';
import { trimString } from 'src/common/dto';

/** `PATCH /admin/feedback/:id` — triage: move status and/or add an internal note. */
export class UpdateFeedbackDto {
  @IsEnum(FeedbackStatus)
  status!: FeedbackStatus;

  /** The status the admin was looking at. A save from a stale page is refused (409). */
  @IsOptional()
  @IsEnum(FeedbackStatus)
  expectedStatus?: FeedbackStatus;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(2000)
  adminNote?: string;

  /** Shown to the person who reported the ticket, and notifies them. */
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(2000)
  reply?: string;
}
