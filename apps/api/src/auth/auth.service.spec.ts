import { BadRequestException, UnauthorizedException } from "@nestjs/common";
import * as bcrypt from "bcryptjs";
import { AuthService, hashToken } from "./auth.service";
import { accessTtl } from "../common/auth";

process.env.JWT_SECRET = "test-secret-for-unit-tests";

const dbUser = (over: any = {}) => ({
  id: "u1", email: "u1@example.com", firstName: "U", lastName: "One", passwordHash: "secret-hash",
  userRoles: [{ role: { name: "AGENT", permissions: [{ permission: { code: "incidents:read" } }] } }],
  ...over,
});

function setup(opts: { user?: any; stored?: any } = {}) {
  const res = { cookie: jest.fn() };
  const db: any = {
    user: { findUnique: jest.fn(async () => opts.user ?? null), findUniqueOrThrow: jest.fn(async () => opts.user), update: jest.fn(async ({ data }: any) => ({ id: "u1", ...data })) },
    refreshToken: {
      findUnique: jest.fn(async () => opts.stored ?? null),
      create: jest.fn(async ({ data }: any) => ({ id: "new-token", ...data })),
      update: jest.fn(async () => ({})),
      updateMany: jest.fn(async () => ({ count: (opts as any).claim ?? 1 })),
    },
    passwordResetToken: {
      create: jest.fn(async ({ data }: any) => ({ id: "pr1", ...data })),
      findUnique: jest.fn(async () => (opts as any).reset ?? null),
      updateMany: jest.fn(async () => ({ count: (opts as any).claim ?? 1 })),
    },
    $transaction: jest.fn(async (fn: any) => fn(db)),
    loginHistory: { count: jest.fn(async () => (opts as any).failedLogins ?? 0) },
  };
  const audit = { log: jest.fn(async () => {}) };
  const email = { sendTemplate: jest.fn(async () => ({ sent: true })) };
  const mfa = { status: jest.fn(async () => ({ enabled: false })), verify: jest.fn(async () => true), consumeRecoveryCode: jest.fn(async () => true) };
  return { svc: new AuthService(db, audit as any, email as any, mfa as any), db, audit, email, mfa, res };
}

describe("AuthService", () => {
  describe("token + user helpers", () => {
    it("hashes tokens deterministically (SHA-256 hex)", () => {
      expect(hashToken("abc")).toBe(hashToken("abc"));
      expect(hashToken("abc")).toMatch(/^[a-f0-9]{64}$/);
      expect(hashToken("abc")).not.toBe(hashToken("abd"));
    });
    it("loadUser strips passwordHash/userRoles and derives roles + permissions", async () => {
      const { svc } = setup({ user: dbUser() });
      const u: any = await svc.loadUser("u1");
      expect(u.passwordHash).toBeUndefined();
      expect(u.userRoles).toBeUndefined();
      expect(u.roles).toEqual(["AGENT"]);
      expect(u.permissions).toEqual(["incidents:read"]);
    });
    it("loadUser returns null for a missing user", async () => {
      const { svc } = setup();
      await expect(svc.loadUser("nope")).resolves.toBeNull();
    });
    it("issue stores only the hashed refresh token and sets httpOnly cookies", async () => {
      const { svc, db, res } = setup();
      const user = { id: "u1", email: "u1@example.com", roles: ["AGENT"], permissions: ["incidents:read"] };
      await svc.issue(user, res);
      const created = db.refreshToken.create.mock.calls[0][0].data;
      expect(created.tokenHash).toMatch(/^[a-f0-9]{64}$/);
      expect(created.expiresAt.getTime()).toBeGreaterThan(Date.now() + 6 * 864e5);
      expect(res.cookie).toHaveBeenCalledWith("access_token", expect.any(String), expect.objectContaining({ httpOnly: true, sameSite: "lax", path: "/" }));
      expect(res.cookie).toHaveBeenCalledWith("refresh_token", expect.any(String), expect.objectContaining({ httpOnly: true, path: "/api/v1/auth" }));
    });
    it("cookie maxAge follows JWT_EXPIRES_IN", async () => {
      const prev = process.env.JWT_EXPIRES_IN;
      process.env.JWT_EXPIRES_IN = "2h";
      try {
        const { svc, res } = setup();
        await svc.issue({ id: "u1", email: "e", roles: [], permissions: [] }, res);
        expect(res.cookie).toHaveBeenCalledWith("access_token", expect.any(String), expect.objectContaining({ maxAge: 2 * 3600 * 1000 }));
      } finally { if (prev === undefined) delete process.env.JWT_EXPIRES_IN; else process.env.JWT_EXPIRES_IN = prev; }
    });
    it("falls back to 15m when JWT_EXPIRES_IN is malformed (e.g. the string 'undefined')", async () => {
      const prev = process.env.JWT_EXPIRES_IN;
      // Assigning an unset variable to process.env stores the literal string "undefined".
      process.env.JWT_EXPIRES_IN = String(prev);
      try {
        expect(accessTtl()).toBe(prev && /^\d+(ms|s|m|h|d)?$/.test(prev) ? prev : "15m");
        const { svc, res } = setup();
        await svc.issue({ id: "u1", email: "e", roles: [], permissions: [] }, res);
        expect(res.cookie).toHaveBeenCalledWith("access_token", expect.any(String), expect.objectContaining({ maxAge: 15 * 60 * 1000 }));
      } finally { if (prev === undefined) delete process.env.JWT_EXPIRES_IN; else process.env.JWT_EXPIRES_IN = prev; }
    });
  });

  describe("refresh rotation", () => {
    it("rejects a missing token", async () => {
      const { svc, db, res } = setup();
      await expect(svc.rotate(undefined, res)).rejects.toThrow(UnauthorizedException);
      expect(db.refreshToken.findUnique).not.toHaveBeenCalled();
    });
    it("rejects an unknown token", async () => {
      const { svc, res } = setup();
      await expect(svc.rotate("raw", res)).rejects.toThrow("Refresh token invalid/expired");
    });
    it("revokes the whole family and audits when a rotated token is reused", async () => {
      const { svc, db, audit, res } = setup({ stored: { id: "t1", userId: "u1", revokedAt: new Date(), expiresAt: new Date(Date.now() + 1e6), user: dbUser() } });
      await expect(svc.rotate("raw", res, { ip: "127.0.0.1" })).rejects.toThrow("reuse detected");
      expect(db.refreshToken.updateMany).toHaveBeenCalledWith({ where: { userId: "u1", revokedAt: null }, data: { revokedAt: expect.any(Date) } });
      expect(audit.log).toHaveBeenCalledWith("u1", "REFRESH_TOKEN_REUSE_DETECTED", "User", "u1", null, expect.anything());
      expect(db.refreshToken.create).not.toHaveBeenCalled();
    });
    it("rejects expired tokens and inactive users without issuing", async () => {
      for (const stored of [
        { id: "t1", userId: "u1", revokedAt: null, expiresAt: new Date(Date.now() - 1000), user: dbUser({ isActive: true, deletedAt: null }) },
        { id: "t1", userId: "u1", revokedAt: null, expiresAt: new Date(Date.now() + 1e6), user: dbUser({ isActive: false, deletedAt: null }) },
        { id: "t1", userId: "u1", revokedAt: null, expiresAt: new Date(Date.now() + 1e6), user: dbUser({ isActive: true, deletedAt: new Date() }) },
      ]) {
        const { svc, db, res } = setup({ stored, user: stored.user });
        await expect(svc.rotate("raw", res)).rejects.toThrow(UnauthorizedException);
        expect(db.refreshToken.create).not.toHaveBeenCalled();
      }
    });
    it("rotates a valid token: issues a new one and revokes the old with replacedById", async () => {
      const stored = { id: "t1", userId: "u1", revokedAt: null, expiresAt: new Date(Date.now() + 1e6), user: dbUser({ isActive: true, deletedAt: null }) };
      const { svc, db, res } = setup({ stored, user: dbUser() });
      const u: any = await svc.rotate("raw", res);
      expect(u.id).toBe("u1");
      expect(db.refreshToken.create).toHaveBeenCalledTimes(1);
      expect(db.refreshToken.update).toHaveBeenCalledWith({ where: { id: "t1" }, data: { replacedById: "new-token" } });
    });
    it("lets only one concurrent rotation win and treats the loser as reuse", async () => {
      // The atomic claim returns count 0: another request already rotated this token.
      const stored = { id: "t1", userId: "u1", revokedAt: null, expiresAt: new Date(Date.now() + 1e6), user: dbUser({ isActive: true, deletedAt: null }) };
      const { svc, db, audit, res } = setup({ stored, user: dbUser(), claim: 0 } as any);
      await expect(svc.rotate("raw", res, {})).rejects.toThrow("reuse detected");
      expect(db.refreshToken.create).not.toHaveBeenCalled();
      expect(audit.log).toHaveBeenCalledWith("u1", "REFRESH_TOKEN_REUSE_DETECTED", "User", "u1", null, expect.anything());
    });
  });
});

describe("AuthService password lifecycle", () => {
  const withEnv = async (env: Record<string, string | undefined>, fn: () => Promise<void>) => {
    const prev: Record<string, string | undefined> = {};
    for (const k of Object.keys(env)) { prev[k] = process.env[k]; if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]!; }
    try { await fn(); } finally { for (const k of Object.keys(env)) { if (prev[k] === undefined) delete process.env[k]; else process.env[k] = prev[k]!; } }
  };

  it("does not reveal whether an email exists", async () => {
    const { svc, db, email } = setup();
    const out: any = await svc.requestPasswordReset("nobody@example.com");
    expect(out).toEqual({ success: true, message: expect.any(String) });
    expect(db.passwordResetToken.create).not.toHaveBeenCalled();
    expect(email.sendTemplate).not.toHaveBeenCalled();
  });

  it("stores a hashed 1-hour token and returns the raw token only outside production", async () => {
    await withEnv({ NODE_ENV: "development" }, async () => {
      const { svc, db } = setup({ user: dbUser() });
      const out: any = await svc.requestPasswordReset("u1@example.com");
      const created = db.passwordResetToken.create.mock.calls[0][0].data;
      expect(created.tokenHash).toMatch(/^[a-f0-9]{64}$/);
      expect(created.tokenHash).toBe(hashToken(out.resetToken));
      expect(created.expiresAt.getTime()).toBeGreaterThan(Date.now() + 59 * 60e3);
      expect(out.resetToken).toMatch(/^[a-f0-9]{64}$/);
    });
  });

  it("omits the raw token in production", async () => {
    await withEnv({ NODE_ENV: "production" }, async () => {
      const { svc } = setup({ user: dbUser() });
      const out: any = await svc.requestPasswordReset("u1@example.com");
      expect(out.resetToken).toBeUndefined();
      expect(out.success).toBe(true);
    });
  });

  it("rejects invalid, used and expired reset tokens", async () => {
    for (const reset of [
      null,
      { id: "pr1", userId: "u1", usedAt: new Date(), expiresAt: new Date(Date.now() + 1e6) },
      { id: "pr1", userId: "u1", usedAt: null, expiresAt: new Date(Date.now() - 1000) },
    ]) {
      const { svc, db } = setup({ reset } as any);
      await expect(svc.resetPassword("raw", "new-password")).rejects.toThrow(BadRequestException);
      expect(db.user.update).not.toHaveBeenCalled();
    }
  });

  it("resets the password, burns the token and revokes every session", async () => {
    const { svc, db } = setup({ reset: { id: "pr1", userId: "u1", usedAt: null, expiresAt: new Date(Date.now() + 1e6) } } as any);
    await expect(svc.resetPassword("raw", "new-password")).resolves.toEqual({ success: true });
    const hash = db.user.update.mock.calls[0][0].data.passwordHash;
    expect(await bcrypt.compare("new-password", hash)).toBe(true);
    expect(db.passwordResetToken.updateMany).toHaveBeenCalledWith({ where: { id: "pr1", usedAt: null, expiresAt: { gt: expect.any(Date) } }, data: { usedAt: expect.any(Date) } });
    expect(db.refreshToken.updateMany).toHaveBeenCalledWith({ where: { userId: "u1", revokedAt: null }, data: { revokedAt: expect.any(Date) } });
  });

  it("redeems a reset token at most once under concurrency", async () => {
    // The conditional claim loses the race (another request already set usedAt): nothing is written.
    const { svc, db } = setup({ reset: { id: "pr1", userId: "u1", usedAt: null, expiresAt: new Date(Date.now() + 1e6) }, claim: 0 } as any);
    await expect(svc.resetPassword("raw", "new-password")).rejects.toThrow("Token invalid or expired");
    expect(db.user.update).not.toHaveBeenCalled();
    expect(db.refreshToken.updateMany).not.toHaveBeenCalled();
  });

  it("allows login below the failed-attempt threshold", async () => {
    const { svc } = setup({ failedLogins: 9 } as any);
    await expect(svc.assertLoginAllowed("u1@example.com")).resolves.toBeUndefined();
  });

  it("throttles an account after too many recent failures (429, no enumeration)", async () => {
    const { svc, db } = setup({ failedLogins: 10 } as any);
    await expect(svc.assertLoginAllowed("u1@example.com")).rejects.toMatchObject({ status: 429 });
    expect(db.loginHistory.count).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ email: "u1@example.com", success: false }) }));
  });

  it("rejects a wrong current password without writing", async () => {
    const { svc, db } = setup({ user: { id: "u1", passwordHash: await bcrypt.hash("correct", 10) } });
    await expect(svc.changePassword("u1", "wrong", "new-password")).rejects.toThrow("Current password incorrect");
    expect(db.user.update).not.toHaveBeenCalled();
    expect(db.refreshToken.updateMany).not.toHaveBeenCalled();
  });

  it("changes the password, revokes every session and audits it", async () => {
    const { svc, db, audit } = setup({ user: { id: "u1", passwordHash: await bcrypt.hash("correct", 10) } });
    await expect(svc.changePassword("u1", "correct", "new-password", { ip: "1.2.3.4" })).resolves.toEqual({ success: true });
    const hash = db.user.update.mock.calls[0][0].data.passwordHash;
    expect(await bcrypt.compare("new-password", hash)).toBe(true);
    expect(db.refreshToken.updateMany).toHaveBeenCalledWith({ where: { userId: "u1", revokedAt: null }, data: { revokedAt: expect.any(Date) } });
    expect(audit.log).toHaveBeenCalledWith("u1", "PASSWORD_CHANGED", "User", "u1", null, { ip: "1.2.3.4" });
  });
});
