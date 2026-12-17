import { Injectable, UnauthorizedException } from "@nestjs/common";
import * as crypto from "crypto";
import { PrismaService } from "../prisma.service";
import { AuditService, durationMs } from "../common/helpers";
import { signAccess } from "../common/auth";

/** Refresh/reset tokens are stored hashed (SHA-256); they are 48+ random bytes, so no password KDF is needed. */
export const hashToken = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

// Cookie lifetimes and stored refresh expiry follow configuration (JWT_EXPIRES_IN / REFRESH_TOKEN_DAYS).
const accessMaxAge = () => durationMs(process.env.JWT_EXPIRES_IN, 15 * 60 * 1000);
const refreshMaxAge = () => Math.max(1, parseInt(process.env.REFRESH_TOKEN_DAYS || "7", 10)) * 86400 * 1000;

@Injectable() export class AuthService {
  constructor(private db: PrismaService, private audit: AuditService) {}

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
    const stored = await this.db.refreshToken.findUnique({ where: { tokenHash: hashToken(raw) }, include: { user: true } });
    if (!stored) throw new UnauthorizedException("Refresh token invalid/expired");
    if (stored.revokedAt) {
      await this.db.refreshToken.updateMany({ where: { userId: stored.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.log(stored.userId, "REFRESH_TOKEN_REUSE_DETECTED", "User", stored.userId, null, req);
      throw new UnauthorizedException("Refresh token reuse detected; all sessions revoked");
    }
    if (stored.expiresAt < new Date() || !stored.user.isActive || stored.user.deletedAt) throw new UnauthorizedException("Refresh token invalid/expired");
    const full = await this.loadUser(stored.userId);
    const rec = await this.issue(full, res);
    await this.db.refreshToken.update({ where: { id: stored.id }, data: { revokedAt: new Date(), replacedById: rec.id } });
    return full;
  }
}
