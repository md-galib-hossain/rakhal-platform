import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class GoogleLoginDto {
  /** The ID token (JWT) the client got from Google. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(4096)
  idToken!: string;

  /** Same meaning as on `POST /auth/login`. */
  @IsOptional()
  @IsString()
  farmId?: string;
}
