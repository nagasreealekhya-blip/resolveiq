import { IsEmail, IsOptional, IsString, MinLength } from "class-validator";

export class RegisterDto{ @IsString() firstName!:string; @IsString() lastName!:string; @IsEmail() email!:string; @IsString() @MinLength(8) password!:string; @IsOptional() phone?:string; }
export class LoginDto{ @IsEmail() email!:string; @IsString() password!:string; }
export class ChangePwDto{ @IsString() currentPassword!:string; @IsString() @MinLength(8) newPassword!:string; }
export class ForgotDto{ @IsEmail() email!:string; }
export class ResetDto{ @IsString() token!:string; @IsString() @MinLength(8) password!:string; }
export class ProfileDto{ @IsOptional() @IsString() firstName?:string; @IsOptional() @IsString() lastName?:string; @IsOptional() @IsString() phone?:string; @IsOptional() @IsString() avatarUrl?:string; }
