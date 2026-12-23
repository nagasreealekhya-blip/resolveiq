import { Controller, Post, Get, Patch, Body, Query, Res, Req, NotFoundException } from "@nestjs/common";
import { ApiTags, ApiOperation } from "@nestjs/swagger";
import { Public, CurrentUser, JwtUser } from "../common/auth";
import { AuthService } from "./auth.service";
import { ChangePwDto, ForgotDto, LoginDto, ProfileDto, RegisterDto, ResetDto } from "./dto";
import { VerifyMfaDto } from "../mfa/dto";

@ApiTags("auth") @Controller("auth") export class AuthController {
  constructor(private auth: AuthService) {}
  @Public() @Post("register") @ApiOperation({ summary: "Register employee account" })
  register(@Body() dto: RegisterDto, @Res({ passthrough: true }) res: any, @Req() req: any) { return this.auth.register(dto, res, req); }
  @Public() @Post("login")
  login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: any, @Req() req: any) { return this.auth.login(dto, res, req); }
  @Public() @Post("refresh")
  async refresh(@Req() req: any, @Res({ passthrough: true }) res: any) { const full = await this.auth.rotate(req.cookies?.refresh_token, res, req); return { user: full }; }
  @Public() @Post("mfa/verify")
  verifyMfa(@Body() dto: VerifyMfaDto, @Res({ passthrough: true }) res: any, @Req() req: any) { return this.auth.verifyMfa(dto, res, req); }
  @Post("logout")
  logout(@Req() req: any, @Res({ passthrough: true }) res: any, @CurrentUser() u: JwtUser) { return this.auth.logout(req, res, u); }
  @Public() @Post("forgot-password")
  forgot(@Body() dto: ForgotDto, @Req() req: any) { return this.auth.requestPasswordReset(dto.email, req); }
  @Public() @Post("reset-password")
  reset(@Body() dto: ResetDto, @Req() req: any) { return this.auth.resetPassword(dto.token, dto.password, req); }
  @Get("me") async me(@CurrentUser() u: JwtUser) { const f = await this.auth.loadUser(u.sub); if (!f) throw new NotFoundException(); return f; }
  @Patch("me/profile")
  profile(@CurrentUser() u: JwtUser, @Body() dto: ProfileDto, @Req() req: any) { return this.auth.profile(u, dto, req); }
  @Post("change-password")
  changePw(@CurrentUser() u: JwtUser, @Body() dto: ChangePwDto, @Req() req: any) { return this.auth.changePassword(u.sub, dto.currentPassword, dto.newPassword, req); }
  @Get("sessions")
  sessions(@CurrentUser() u: JwtUser, @Query() q: any) { return this.auth.sessions(u, q); }
  @Post("sessions/revoke-all")
  revokeAll(@CurrentUser() u: JwtUser, @Req() req: any) { return this.auth.revokeAll(u, req); }
}
