import { BadRequestException } from "@nestjs/common";
import * as bcrypt from "bcryptjs";
import { AuthController } from "./auth.controller";
import { signMfaChallenge } from "../mfa/mfa-challenge";

process.env.JWT_SECRET = "test-secret-for-unit-tests";
const REQ = { ip: "127.0.0.1", headers: { "user-agent": "jest" } };

async function setup(opts: { mfaEnabled?: boolean } = {}) {
  const passwordHash = await bcrypt.hash("correct-password", 10);
  const db: any = {
    user: { findUnique: jest.fn(async () => ({ id: "u1", email: "u1@example.com", passwordHash, deletedAt: null, isActive: true })), update: jest.fn(async () => ({})) },
    loginHistory: { create: jest.fn(async () => ({})), count: jest.fn(async () => 0) },
    refreshToken: { updateMany: jest.fn(async () => ({ count: 1 })) },
  };
  const audit = { log: jest.fn(async () => {}) };
  const auth: any = { assertLoginAllowed: jest.fn(async () => {}), loadUser: jest.fn(async () => ({ id: "u1", email: "u1@example.com", roles: ["AGENT"], permissions: [] })), issue: jest.fn(async () => ({})) };
  const mfa: any = {
    status: jest.fn(async () => ({ enabled: !!opts.mfaEnabled })),
    verify: jest.fn(async () => true),
    consumeRecoveryCode: jest.fn(async () => true),
  };
  const res = { cookie: jest.fn() };
  return { c: new AuthController(db, audit as any, auth, mfa), db, audit, auth, mfa, res };
}

describe("AuthController MFA login flow", () => {
  it("returns a challenge instead of a session when MFA is enabled", async () => {
    const { c, auth, res, db, audit } = await setup({ mfaEnabled: true });
    const out: any = await c.login({ email: "u1@example.com", password: "correct-password" } as any, res, REQ);
    expect(out.mfaRequired).toBe(true);
    expect(out.challengeToken).toBeTruthy();
    expect(auth.issue).not.toHaveBeenCalled();
    expect(res.cookie).not.toHaveBeenCalled();
    expect(db.user.update).not.toHaveBeenCalled(); // login not completed before the second factor
    expect(audit.log).toHaveBeenCalledWith("u1", "MFA_CHALLENGE_ISSUED", "User", "u1", null, expect.anything());
  });

  it("issues a session directly when MFA is not enabled", async () => {
    const { c, auth, res } = await setup({ mfaEnabled: false });
    const out: any = await c.login({ email: "u1@example.com", password: "correct-password" } as any, res, REQ);
    expect(out.user).toBeTruthy();
    expect(auth.issue).toHaveBeenCalled();
  });

  it("consumes a recovery code, revokes other sessions and issues a session", async () => {
    const { c, mfa, auth, res, db, audit } = await setup();
    const out: any = await c.verifyMfa({ challengeToken: signMfaChallenge("u1"), recoveryCode: "AAAAA-BBBBB-CCCCC" } as any, res, REQ);
    expect(mfa.consumeRecoveryCode).toHaveBeenCalledWith("u1", "AAAAA-BBBBB-CCCCC");
    expect(mfa.verify).not.toHaveBeenCalled();
    expect(db.refreshToken.updateMany).toHaveBeenCalledWith({ where: { userId: "u1", revokedAt: null }, data: { revokedAt: expect.any(Date) } });
    expect(auth.issue).toHaveBeenCalled();
    expect(out.user.id).toBe("u1");
    expect(audit.log).toHaveBeenCalledWith("u1", "MFA_RECOVERY_LOGIN", "User", "u1", null, expect.anything());
  });

  it("verifies a TOTP code without revoking sessions", async () => {
    const { c, mfa, db } = await setup();
    await c.verifyMfa({ challengeToken: signMfaChallenge("u1"), code: "123456" } as any, { cookie: jest.fn() }, REQ);
    expect(mfa.verify).toHaveBeenCalledWith("u1", "123456");
    expect(db.refreshToken.updateMany).not.toHaveBeenCalled();
  });

  it("rejects a missing code, an invalid challenge, and a reused challenge is single-use by TTL/signature only", async () => {
    const { c, res } = await setup();
    await expect(c.verifyMfa({ challengeToken: signMfaChallenge("u1") } as any, res, REQ)).rejects.toThrow(BadRequestException);
    await expect(c.verifyMfa({ challengeToken: "not-a-jwt", code: "123456" } as any, res, REQ)).rejects.toThrow();
  });
});


