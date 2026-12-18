import { IsOptional, IsString, Length, MaxLength, MinLength } from "class-validator";

export class MfaPasswordDto { @IsString() @MaxLength(200) password!: string; }
export class MfaCodeDto { @IsString() @Length(6, 6) code!: string; }
export class MfaDisableDto { @IsString() @MaxLength(200) password!: string; @IsString() @Length(6, 6) code!: string; }
export class MfaRegenerateDto { @IsString() @MaxLength(200) password!: string; @IsString() @Length(6, 6) code!: string; }
export class StepUpDto { @IsString() @MaxLength(200) password!: string; @IsOptional() @IsString() @Length(6, 6) code?: string; }
export class VerifyMfaDto {
  @IsString() @MaxLength(2000) challengeToken!: string;
  @IsOptional() @IsString() @Length(6, 6) code?: string;
  @IsOptional() @IsString() @MinLength(10) @MaxLength(100) recoveryCode?: string;
}
