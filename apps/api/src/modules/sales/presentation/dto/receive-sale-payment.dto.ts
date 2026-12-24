import { PaymentMethod } from '@prisma/client';
import {
  IsDateString,
  IsEnum,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { trimString } from 'src/common/dto';

/**
 * `POST /sales/:id/payments`. Body of one payment received against a sale's receivable; the sale id comes from the
 * route and the farm from the access token. Replaces the web's two calls (`POST /finance/payments` then
 * `/allocations`), which could leave a payment recorded but unallocated.
 */
export class ReceiveSalePaymentDto {
  /** Optional: a farm has one account and the server uses it when this is omitted. */
  @IsOptional()
  @Transform(trimString)
  @IsString()
  financialAccountId?: string;

  @IsNumber()
  @IsPositive()
  amount!: number;

  @IsEnum(PaymentMethod)
  method!: PaymentMethod;

  @IsDateString()
  transactionDate!: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  referenceNumber?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  notes?: string;
}
