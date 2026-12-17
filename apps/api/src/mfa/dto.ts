import { IsOptional, IsString, Length, MinLength } from "class-validator";

export class MfaPasswordDto { @IsString() password!: string; }
export class MfaCodeDto { @IsString() @Length(6, 6) code!: string; }
export class MfaDisableDto { @IsString() password!: string; @IsString() @Length(6, 6) code!: string; }
export class MfaRegenerateDto { @IsString() password!: string; @IsString() @Length(6, 6) code!: string; }
export class StepUpDto { @IsString() password!: string; @IsOptional() @IsString() code?: string; }
export class VerifyMfaDto {
  @IsString() challengeToken!: string;
  @IsOptional() @IsString() @Length(6, 6) code?: string;
  @IsOptional() @IsString() @MinLength(10) recoveryCode?: string;
}
