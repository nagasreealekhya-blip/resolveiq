import { BadRequestException, HttpException, HttpStatus, Injectable, UnauthorizedException } from "@nestjs/common";
import * as crypto from "crypto";
import * as bcrypt from "bcryptjs";
import { PrismaService } from "../prisma.service";
import { invalidateClaimsCache } from "../common/auth";
import { MfaCryptoService } from "./mfa-crypto.service";
import { base32Decode, generateSecret, verifyTotp } from "./totp";

export const RECOVERY_CODE_COUNT = 10;
const MAX_FAILED = 5;
const LOCK_BASE_MS = 5 * 60_000;
const LOCK_MAX_MS = 60 * 60_000;

/** Recovery codes are high-entropy; normalized then SHA-256 hashed (never stored in plaintext). */
export const normalizeRecoveryCode = (c: string) => c.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
export const hashRecoveryCode = (c: string) => crypto.createHash("sha256").update(normalizeRecoveryCode(c)).digest("hex");
export function generateRecoveryCodes(n = RECOVERY_CODE_COUNT): string[] {
  return Array.from({ length: n }, () => crypto.randomBytes(10).toString("hex").toUpperCase().match(/.{1,5}/g)!.join("-"));
}

@Injectable() export class MfaService {
  constructor(private db: PrismaService, private crypto: MfaCryptoService) {}

  /** Re-authentication for MFA lifecycle changes: the caller must prove the account password. */
  async checkPassword(userId: string, password: string) {
    const u = await this.db.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
    if (!u || !(await bcrypt.compare(password, u.passwordHash))) throw new BadRequestException("Invalid password");
  }

  /** Any MFA lifecycle change revokes existing sessions; the current access token expires naturally. */
  async revokeSessions(userId: string) {
    await this.db.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    invalidateClaimsCache(userId);
  }

  private provisioningUri(secret: string, email: string) {
    return `otpauth://totp/${encodeURIComponent("ResolveIQ:" + email)}?secret=${secret}&issuer=ResolveIQ&algorithm=SHA1&digits=6&period=30`;
  }
  private decrypt(row: any): Buffer {
    // Stored secret is base32 text; HMAC (and authenticator apps) use the decoded raw bytes.
    return base32Decode(this.crypto.decrypt({ cipher: row.secretCipher, iv: row.secretIv, tag: row.secretTag, keyVersion: row.keyVersion }));
  }

  /** Start (or restart) enrollment. The secret is returned only inside the provisioning URI and stored encrypted. */
  async enroll(userId: string, email: string) {
    const existing = await this.db.userMfa.findUnique({ where: { userId } });
    if (existing?.enabledAt) throw new BadRequestException("MFA is already enabled");
    const secret = generateSecret();
    const enc = this.crypto.encrypt(secret);
    const data = { secretCipher: enc.cipher, secretIv: enc.iv, secretTag: enc.tag, keyVersion: enc.keyVersion, enabledAt: null, lastUsedCounter: null, failedAttempts: 0, lockedUntil: null };
    await this.db.userMfa.upsert({ where: { userId }, update: data, create: { userId, ...data } });
    return { otpauthUri: this.provisioningUri(secret, email) };
  }

  /** Verify a code before activation; only then persist enabledAt and the one-time recovery codes. */
  async activate(userId: string, code: string) {
    const row = await this.db.userMfa.findUnique({ where: { userId } });
    if (!row) throw new BadRequestException("Start MFA enrollment first");
    if (row.enabledAt) throw new BadRequestException("MFA is already enabled");
    const check = verifyTotp(this.decrypt(row), code);
    if (!check.ok) throw new UnauthorizedException("Invalid code");
    const codes = generateRecoveryCodes();
    await this.db.$transaction(async (tx: any) => {
      await tx.userMfa.update({ where: { userId }, data: { enabledAt: new Date(), lastUsedCounter: BigInt(check.counter), failedAttempts: 0, lockedUntil: null } });
      await tx.recoveryCode.deleteMany({ where: { userMfaId: row.id } });
      await tx.recoveryCode.createMany({ data: codes.map(c => ({ userMfaId: row.id, codeHash: hashRecoveryCode(c) })) });
    });
    return { recoveryCodes: codes }; // shown exactly once
  }

  /** Verify a TOTP for an enabled user, with replay protection and per-user backoff. */
  async verify(userId: string, code: string) {
    const row = await this.db.userMfa.findUnique({ where: { userId } });
    if (!row?.enabledAt) throw new BadRequestException("MFA is not enabled");
    if (row.lockedUntil && row.lockedUntil > new Date()) throw new HttpException("Too many attempts; try again later", HttpStatus.TOO_MANY_REQUESTS);
    const check = verifyTotp(this.decrypt(row), code, { lastCounter: row.lastUsedCounter != null ? Number(row.lastUsedCounter) : null });
    if (!check.ok) {
      const attempts = row.failedAttempts + 1;
      const lockedUntil = attempts >= MAX_FAILED ? new Date(Date.now() + Math.min(LOCK_MAX_MS, LOCK_BASE_MS * 2 ** (attempts - MAX_FAILED))) : null;
      await this.db.userMfa.update({ where: { userId }, data: { failedAttempts: attempts, lockedUntil } });
      throw new UnauthorizedException("Invalid code");
    }
    // Atomic claim: the conditional update is the arbiter between concurrent submissions of the
    // same code. The loser (counter already consumed by the winner) is rejected as a replay
    // instead of both requests minting a session from one code.
    const claimed = await this.db.userMfa.updateMany({
      where: { userId, OR: [{ lastUsedCounter: null }, { lastUsedCounter: { lt: BigInt(check.counter) } }] },
      data: { lastUsedCounter: BigInt(check.counter), failedAttempts: 0, lockedUntil: null },
    });
    if (claimed.count !== 1) throw new UnauthorizedException("Invalid code");
    return true;
  }

  /** Atomic single-use recovery: the conditional update decides the winner between concurrent requests. */
  async consumeRecoveryCode(userId: string, code: string) {
    const row = await this.db.userMfa.findUnique({ where: { userId } });
    if (!row?.enabledAt) throw new BadRequestException("MFA is not enabled");
    const match = await this.db.recoveryCode.findFirst({ where: { userMfaId: row.id, codeHash: hashRecoveryCode(code), usedAt: null } });
    if (!match) throw new UnauthorizedException("Invalid recovery code");
    const consumed = await this.db.recoveryCode.updateMany({ where: { id: match.id, usedAt: null }, data: { usedAt: new Date() } });
    if (consumed.count === 0) throw new UnauthorizedException("Recovery code already used");
    await this.db.userMfa.update({ where: { userId }, data: { failedAttempts: 0, lockedUntil: null } });
    return true;
  }

  async regenerateRecoveryCodes(userId: string) {
    const row = await this.db.userMfa.findUnique({ where: { userId } });
    if (!row?.enabledAt) throw new BadRequestException("MFA is not enabled");
    const codes = generateRecoveryCodes();
    await this.db.$transaction(async (tx: any) => {
      await tx.recoveryCode.deleteMany({ where: { userMfaId: row.id } });
      await tx.recoveryCode.createMany({ data: codes.map(c => ({ userMfaId: row.id, codeHash: hashRecoveryCode(c) })) });
    });
    return { recoveryCodes: codes };
  }

  async disable(userId: string) {
    // Recovery codes cascade with the UserMfa row.
    await this.db.userMfa.deleteMany({ where: { userId } });
  }

  async status(userId: string) {
    const row = await this.db.userMfa.findUnique({ where: { userId }, select: { enabledAt: true } });
    return { enabled: !!row?.enabledAt };
  }
}
