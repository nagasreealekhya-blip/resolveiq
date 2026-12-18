import { IsEmail, IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export class RegisterDto{ @IsString() @MaxLength(100) firstName!:string; @IsString() @MaxLength(100) lastName!:string; @IsEmail() @MaxLength(254) email!:string; @IsString() @MinLength(8) @MaxLength(200) password!:string; @IsOptional() @IsString() @MaxLength(32) phone?:string; }
export class LoginDto{ @IsEmail() @MaxLength(254) email!:string; @IsString() @MaxLength(200) password!:string; }
export class ChangePwDto{ @IsString() @MaxLength(200) currentPassword!:string; @IsString() @MinLength(8) @MaxLength(200) newPassword!:string; }
export class ForgotDto{ @IsEmail() @MaxLength(254) email!:string; }
export class ResetDto{ @IsString() @MaxLength(500) token!:string; @IsString() @MinLength(8) @MaxLength(200) password!:string; }
export class ProfileDto{ @IsOptional() @IsString() @MaxLength(100) firstName?:string; @IsOptional() @IsString() @MaxLength(100) lastName?:string; @IsOptional() @IsString() @MaxLength(32) phone?:string; @IsOptional() @IsString() @MaxLength(2048) avatarUrl?:string; }
