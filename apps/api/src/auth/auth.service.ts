import { BadRequestException, HttpException, HttpStatus, Injectable, UnauthorizedException } from "@nestjs/common";
import * as bcrypt from "bcryptjs";
import * as crypto from "crypto";
import { PrismaService } from "../prisma.service";
import { AuditService, durationMs, pagination, paged } from "../common/helpers";
import { signAccess, JwtUser } from "../common/auth";
import { EmailService, Templates, smtpConfigured } from "../common/email.service";
import { MfaService } from "../mfa/mfa.service";
import { signMfaChallenge, verifyMfaChallenge } from "../mfa/mfa-challenge";
import { VerifyMfaDto } from "../mfa/dto";
import { LoginDto, ProfileDto, RegisterDto } from "./dto";

/** Refresh/reset tokens are stored hashed (SHA-256); they are 48+ random bytes, so no password KDF is needed. */
export const hashToken = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

// Cookie lifetimes and stored refresh expiry follow configuration (JWT_EXPIRES_IN / REFRESH_TOKEN_DAYS).
const accessMaxAge = () => durationMs(process.env.JWT_EXPIRES_IN, 15 * 60 * 1000);
const refreshMaxAge = () => Math.max(1, parseInt(process.env.REFRESH_TOKEN_DAYS || "7", 10)) * 86400 * 1000;

@Injectable() export class AuthService {
  /** Per-account brute-force window, complementary to the IP rate limiter. */
  static readonly LOGIN_WINDOW_MS = 15 * 60_000;
  static readonly MAX_FAILED_LOGINS = 10;
  constructor(private db: PrismaService, private audit: AuditService, private email: EmailService, private mfa: MfaService) {}

  /**
   * Rejects further attempts for an account with too many recent failures. The message is
   * identical whether or not the account exists, so it does not enable enumeration.
   */
  async assertLoginAllowed(email: string) {
    const failed = await this.db.loginHistory.count({ where: { email, success: false, createdAt: { gt: new Date(Date.now() - AuthService.LOGIN_WINDOW_MS) } } });
    if (failed >= AuthService.MAX_FAILED_LOGINS) throw new HttpException("Too many failed login attempts. Try again later.", HttpStatus.TOO_MANY_REQUESTS);
  }

  /** User payload with roles/permissions and without passwordHash or raw role rows. */
  async loadUser(id: string) {
    const u = await this.db.user.findUnique({ where: { id }, include: { userRoles: { include: { role: { include: { permissions: { include: { permission: true } } } } } } } });
    if (!u) return null;
    const roles = u.userRoles.map(r => r.role.name);
    const permissions = [...new Set(u.userRoles.flatMap(r => r.role.permissions.map(p => p.permission.code)))];
    const { passwordHash, ...safe } = u as any; return { ...safe, roles, permissions, userRoles: undefined };
  }

  private cookies(res: any, access: string, refresh: string) {
    const prod = process.env.NODE_ENV === "production";
    res.cookie("access_token", access, { httpOnly: true, sameSite: "lax", secure: prod, path: "/", maxAge: accessMaxAge() });
    res.cookie("refresh_token", refresh, { httpOnly: true, sameSite: "lax", secure: prod, path: "/api/v1/auth", maxAge: refreshMaxAge() });
  }

  /** Mint an access token + a rotating refresh token and set both cookies. */
  async issue(user: any, res: any) {
    const payload = { sub: user.id, email: user.email, roles: user.roles, permissions: user.roles.includes("SUPER_ADMIN") ? ["*"] : user.permissions };
    const access = signAccess(payload);
    const raw = crypto.randomBytes(48).toString("hex");
    const rec = await this.db.refreshToken.create({ data: { userId: user.id, tokenHash: hashToken(raw), expiresAt: new Date(Date.now() + refreshMaxAge()) } });
    this.cookies(res, access, raw);
    return rec;
  }

  /**
   * Rotate a refresh token. A already-rotated token being presented again is treated as theft:
   * every live token for that user is revoked before rejecting.
   */
  async rotate(raw: string | undefined, res: any, req?: any) {
    if (!raw) throw new UnauthorizedException("No refresh token");
    const stored = await this.db.refreshToken.findUnique({ where: { tokenHash: hashToken(raw) }, include: { user: { select: { isActive: true, deletedAt: true } } } });
    if (!stored) throw new UnauthorizedException("Refresh token invalid/expired");
    if (stored.revokedAt) {
      await this.db.refreshToken.updateMany({ where: { userId: stored.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.log(stored.userId, "REFRESH_TOKEN_REUSE_DETECTED", "User", stored.userId, null, req);
      throw new UnauthorizedException("Refresh token reuse detected; all sessions revoked");
    }
    if (stored.expiresAt < new Date() || !stored.user.isActive || stored.user.deletedAt) throw new UnauthorizedException("Refresh token invalid/expired");
    // Atomic claim: only one concurrent rotation of this token can win. The loser is treated
    // exactly like reuse (family revoked), so a replayed token can never mint two sessions.
    const claimed = await this.db.refreshToken.updateMany({ where: { id: stored.id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (claimed.count !== 1) {
      await this.db.refreshToken.updateMany({ where: { userId: stored.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.log(stored.userId, "REFRESH_TOKEN_REUSE_DETECTED", "User", stored.userId, null, req);
      throw new UnauthorizedException("Refresh token reuse detected; all sessions revoked");
    }
    const full = await this.loadUser(stored.userId);
    if (!full) throw new UnauthorizedException("Refresh token invalid/expired");
    const rec = await this.issue(full, res);
    await this.db.refreshToken.update({ where: { id: stored.id }, data: { replacedById: rec.id } });
    return full;
  }

  /**
   * Password-reset request. Unknown emails get the same generic response (no account enumeration).
   * The raw token is only returned outside production, where SMTP delivery is the real path.
   */
  async requestPasswordReset(email: string, req?: any) {
    const user = await this.db.user.findUnique({ where: { email } });
    if (!user) return { success: true, message: "If the account exists, a reset link has been generated (dev mode returns token)." };
    const raw = crypto.randomBytes(32).toString("hex");
    await this.db.passwordResetToken.create({ data: { userId: user.id, tokenHash: hashToken(raw), expiresAt: new Date(Date.now() + 3600e3) } });
    await this.audit.log(user.id, "PASSWORD_RESET_REQUESTED", "User", user.id, null, req);
    const origin = process.env.WEB_ORIGIN || "http://localhost:3000";
    const link = `${origin}/reset-password?token=${raw}`;
    if (smtpConfigured()) await this.email.sendTemplate(user.email, Templates.passwordReset(user.firstName, link)).catch(() => {});
    return process.env.NODE_ENV === "production" ? { success: true } : { success: true, resetToken: raw, resetLink: `/reset-password?token=${raw}` };
  }

  /**
   * Single-use, 1-hour reset token; a successful reset revokes every live session.
   * Consumption is an atomic conditional claim inside the same transaction as the
   * password write, so two concurrent requests cannot both redeem one token.
   */
  async resetPassword(token: string, password: string, req?: any) {
    if (!token || !password || password.length < 8) throw new BadRequestException("token and password (min 8) required");
    const rec = await this.db.passwordResetToken.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!rec || rec.usedAt || rec.expiresAt < new Date()) throw new BadRequestException("Token invalid or expired");
    // Hash before opening the transaction so a slow bcrypt call never holds row locks.
    const passwordHash = await bcrypt.hash(password, 10);
    const out = await this.db.$transaction(async (tx) => {
      const claimed = await tx.passwordResetToken.updateMany({ where: { id: rec.id, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
      if (claimed.count !== 1) throw new BadRequestException("Token invalid or expired");
      await tx.user.update({ where: { id: rec.userId }, data: { passwordHash } });
      await tx.refreshToken.updateMany({ where: { userId: rec.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      return { success: true };
    });
    await this.audit.log(rec.userId, "PASSWORD_RESET", "User", rec.userId, null, req);
    return out;
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string, req?: any) {
    const user = await this.db.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) throw new BadRequestException("Current password incorrect");
    // Hash before the transaction (bcrypt is slow and must not hold row locks), then write the
    // password and revoke every live session atomically, exactly like a password reset.
    const passwordHash = await bcrypt.hash(newPassword, 10);
    await this.db.$transaction(async (tx: any) => {
      await tx.user.update({ where: { id: userId }, data: { passwordHash } });
      await tx.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    });
    await this.audit.log(userId, "PASSWORD_CHANGED", "User", userId, null, req);
    return { success: true };
  }

  async register(dto: RegisterDto, res: any, req: any) {
    if (await this.db.user.findUnique({ where: { email: dto.email } })) throw new BadRequestException("Email already registered");
    const role = await this.db.role.findUniqueOrThrow({ where: { name: "EMPLOYEE" } });
    const user = await this.db.user.create({ data: { email: dto.email, firstName: dto.firstName, lastName: dto.lastName, phone: dto.phone, passwordHash: await bcrypt.hash(dto.password, 10), userRoles: { create: { roleId: role.id } } } });
    await this.audit.log(user.id, "USER_REGISTERED", "User", user.id, null, req);
    const full = await this.loadUser(user.id); await this.issue(full, res);
    return { user: full };
  }

  async login(dto: LoginDto, res: any, req: any) {
    await this.assertLoginAllowed(dto.email);
    const user = await this.db.user.findUnique({ where: { email: dto.email } });
    const ok = user && user.deletedAt === null && user.isActive && await bcrypt.compare(dto.password, user.passwordHash);
    await this.db.loginHistory.create({ data: { userId: user?.id, email: dto.email, success: !!ok, ipAddress: req.ip, userAgent: req.headers["user-agent"] } }).catch(() => {});
    if (!ok) { await this.audit.log(user?.id || null, "LOGIN_FAILED", "User", user?.id, { email: dto.email }, req); throw new UnauthorizedException("Invalid credentials"); }
    // Password accepted but a second factor is required: no session cookies are issued yet.
    const mfa = await this.mfa.status(user!.id);
    if (mfa.enabled) { await this.audit.log(user!.id, "MFA_CHALLENGE_ISSUED", "User", user!.id, null, req); return { mfaRequired: true, challengeToken: signMfaChallenge(user!.id) }; }
    await this.db.user.update({ where: { id: user!.id }, data: { lastLoginAt: new Date() } });
    await this.audit.log(user!.id, "LOGIN", "User", user!.id, null, req);
    const full = await this.loadUser(user!.id); await this.issue(full, res);
    return { user: full };
  }

  async verifyMfa(dto: VerifyMfaDto, res: any, req: any) {
    // The challenge token only proves the password step; it is not an access token (JwtAuthGuard rejects it).
    const { sub } = verifyMfaChallenge(dto.challengeToken);
    if (dto.recoveryCode) await this.mfa.consumeRecoveryCode(sub, dto.recoveryCode);
    else if (dto.code) await this.mfa.verify(sub, dto.code);
    else throw new BadRequestException("code or recoveryCode required");
    const full = await this.loadUser(sub); if (!full) throw new UnauthorizedException("Account not found");
    // A recovery-code login invalidates every other session before issuing this one.
    if (dto.recoveryCode) await this.db.refreshToken.updateMany({ where: { userId: sub, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.db.user.update({ where: { id: sub }, data: { lastLoginAt: new Date() } });
    await this.issue(full, res);
    await this.audit.log(sub, dto.recoveryCode ? "MFA_RECOVERY_LOGIN" : "MFA_LOGIN", "User", sub, null, req);
    return { user: full };
  }

  async logout(req: any, res: any, u: JwtUser) {
    const raw = req.cookies?.refresh_token;
    if (raw) await this.db.refreshToken.updateMany({ where: { tokenHash: hashToken(raw) }, data: { revokedAt: new Date() } });
    res.clearCookie("access_token"); res.clearCookie("refresh_token");
    await this.audit.log(u.sub, "LOGOUT", "User", u.sub, null, req);
    return { success: true };
  }

  async profile(u: JwtUser, dto: ProfileDto, req?: any) {
    const { passwordHash, ...safe } = await this.db.user.update({ where: { id: u.sub }, data: dto }) as any;
    await this.audit.log(u.sub, "PROFILE_UPDATED", "User", u.sub, { fields: Object.keys(dto || {}) }, req);
    return { ...safe, roles: u.roles };
  }

  async sessions(u: JwtUser, q: any) {
    const p = pagination(q); const where = { userId: u.sub, revokedAt: null, expiresAt: { gt: new Date() } };
    const [data, total] = await Promise.all([this.db.refreshToken.findMany({ where, skip: p.skip, take: p.take, orderBy: { createdAt: "desc" }, select: { id: true, createdAt: true, expiresAt: true, device: true } }), this.db.refreshToken.count({ where })]);
    return paged(data, total, p.page, p.limit);
  }

  async revokeAll(u: JwtUser, req: any) {
    await this.db.refreshToken.updateMany({ where: { userId: u.sub, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.audit.log(u.sub, "SESSIONS_REVOKED", "User", u.sub, null, req); return { success: true };
  }
}
