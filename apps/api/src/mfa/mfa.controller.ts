import { Controller, Get, Post, Body, Req, BadRequestException } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import * as bcrypt from "bcryptjs";
import { PrismaService } from "../prisma.service";
import { CurrentUser, JwtUser, invalidateClaimsCache } from "../common/auth";
import { AuditService } from "../common/helpers";
import { signStepUp } from "../common/step-up";
import { MfaService } from "./mfa.service";
import { MfaCodeDto, MfaDisableDto, MfaPasswordDto, MfaRegenerateDto, StepUpDto } from "./dto";

@ApiTags("mfa") @Controller("auth") export class MfaController {
  constructor(private db: PrismaService, private audit: AuditService, private mfa: MfaService) {}

  private async checkPassword(userId: string, password: string) {
    const u = await this.db.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
    if (!u || !(await bcrypt.compare(password, u.passwordHash))) throw new BadRequestException("Invalid password");
  }
  /** Any MFA lifecycle change revokes existing sessions; the current access token expires naturally. */
  private async revokeSessions(userId: string) {
    await this.db.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    invalidateClaimsCache(userId);
  }

  @Get("mfa/status") status(@CurrentUser() u: JwtUser) { return this.mfa.status(u.sub); }

  @Post("mfa/enroll")
  async enroll(@Body() dto: MfaPasswordDto, @CurrentUser() u: JwtUser) {
    await this.checkPassword(u.sub, dto.password);
    return this.mfa.enroll(u.sub, u.email);
  }

  @Post("mfa/activate")
  async activate(@Body() dto: MfaCodeDto, @CurrentUser() u: JwtUser, @Req() req: any) {
    const out = await this.mfa.activate(u.sub, dto.code);
    await this.revokeSessions(u.sub);
    await this.audit.log(u.sub, "MFA_ENABLED", "User", u.sub, null, req);
    return out;
  }

  @Post("mfa/disable")
  async disable(@Body() dto: MfaDisableDto, @CurrentUser() u: JwtUser, @Req() req: any) {
    await this.checkPassword(u.sub, dto.password);
    await this.mfa.verify(u.sub, dto.code);
    await this.mfa.disable(u.sub);
    await this.revokeSessions(u.sub);
    await this.audit.log(u.sub, "MFA_DISABLED", "User", u.sub, null, req);
    return { success: true };
  }

  @Post("mfa/recovery-codes/regenerate")
  async regenerate(@Body() dto: MfaRegenerateDto, @CurrentUser() u: JwtUser, @Req() req: any) {
    await this.checkPassword(u.sub, dto.password);
    await this.mfa.verify(u.sub, dto.code);
    const out = await this.mfa.regenerateRecoveryCodes(u.sub);
    await this.revokeSessions(u.sub);
    await this.audit.log(u.sub, "RECOVERY_CODES_REGENERATED", "User", u.sub, null, req);
    return out;
  }

  /** Short-lived grant for sensitive admin actions. Requires the password and, when enabled, a TOTP. */
  @Post("step-up")
  async stepUp(@Body() dto: StepUpDto, @CurrentUser() u: JwtUser, @Req() req: any) {
    await this.checkPassword(u.sub, dto.password);
    const st = await this.mfa.status(u.sub);
    if (st.enabled) {
      if (!dto.code) throw new BadRequestException("code required");
      await this.mfa.verify(u.sub, dto.code);
    }
    const stepUpToken = signStepUp(u.sub, st.enabled);
    await this.audit.log(u.sub, "STEP_UP_GRANTED", "User", u.sub, { mfa: st.enabled }, req);
    return { stepUpToken, expiresIn: 300 };
  }
}
