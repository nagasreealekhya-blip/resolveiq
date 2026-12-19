import { BadRequestException } from "@nestjs/common";
import * as bcrypt from "bcryptjs";
import { AuthService } from "./auth.service";
import { signMfaChallenge } from "../mfa/mfa-challenge";

process.env.JWT_SECRET = "test-secret-for-unit-tests";
const REQ = { ip: "127.0.0.1", headers: { "user-agent": "jest" } };

async function setup(opts: { mfaEnabled?: boolean } = {}) {
  const passwordHash = await bcrypt.hash("correct-password", 10);
  const db: any = {
    user: {
      findUnique: jest.fn(async () => ({ id: "u1", email: "u1@example.com", passwordHash, deletedAt: null, isActive: true, userRoles: [{ role: { name: "AGENT", permissions: [] } }] })),
      update: jest.fn(async () => ({})),
    },
    loginHistory: { create: jest.fn(async () => ({})), count: jest.fn(async () => 0) },
    refreshToken: { updateMany: jest.fn(async () => ({ count: 1 })), create: jest.fn(async ({ data }: any) => ({ id: "rt1", ...data })) },
  };
  const audit = { log: jest.fn(async () => {}) };
  const email = { sendTemplate: jest.fn(async () => ({})) };
  const mfa: any = {
    status: jest.fn(async () => ({ enabled: !!opts.mfaEnabled })),
    verify: jest.fn(async () => true),
    consumeRecoveryCode: jest.fn(async () => true),
  };
  const res = { cookie: jest.fn(), clearCookie: jest.fn() };
  return { s: new AuthService(db, audit as any, email as any, mfa), db, audit, mfa, res };
}

describe("AuthService MFA login flow", () => {
  it("returns a challenge instead of a session when MFA is enabled", async () => {
    const { s, res, db, audit } = await setup({ mfaEnabled: true });
    const out: any = await s.login({ email: "u1@example.com", password: "correct-password" } as any, res, REQ);
    expect(out.mfaRequired).toBe(true);
    expect(out.challengeToken).toBeTruthy();
    expect(db.refreshToken.create).not.toHaveBeenCalled();
    expect(res.cookie).not.toHaveBeenCalled();
    expect(db.user.update).not.toHaveBeenCalled(); // login not completed before the second factor
    expect(audit.log).toHaveBeenCalledWith("u1", "MFA_CHALLENGE_ISSUED", "User", "u1", null, expect.anything());
  });

  it("issues a session directly when MFA is not enabled", async () => {
    const { s, res, db } = await setup({ mfaEnabled: false });
    const out: any = await s.login({ email: "u1@example.com", password: "correct-password" } as any, res, REQ);
    expect(out.user).toBeTruthy();
    expect(db.refreshToken.create).toHaveBeenCalled();
    expect(res.cookie).toHaveBeenCalled();
  });

  it("rejects a wrong password and records the failure", async () => {
    const { s, res, db, audit } = await setup();
    await expect(s.login({ email: "u1@example.com", password: "nope" } as any, res, REQ)).rejects.toThrow("Invalid credentials");
    expect(db.loginHistory.create).toHaveBeenCalled();
    expect(audit.log).toHaveBeenCalledWith("u1", "LOGIN_FAILED", "User", "u1", { email: "u1@example.com" }, REQ);
  });

  it("consumes a recovery code, revokes other sessions and issues a session", async () => {
    const { s, mfa, res, db, audit } = await setup();
    const out: any = await s.verifyMfa({ challengeToken: signMfaChallenge("u1"), recoveryCode: "AAAAA-BBBBB-CCCCC" } as any, res, REQ);
    expect(mfa.consumeRecoveryCode).toHaveBeenCalledWith("u1", "AAAAA-BBBBB-CCCCC");
    expect(mfa.verify).not.toHaveBeenCalled();
    expect(db.refreshToken.updateMany).toHaveBeenCalledWith({ where: { userId: "u1", revokedAt: null }, data: { revokedAt: expect.any(Date) } });
    expect(res.cookie).toHaveBeenCalled();
    expect(out.user.id).toBe("u1");
    expect(audit.log).toHaveBeenCalledWith("u1", "MFA_RECOVERY_LOGIN", "User", "u1", null, expect.anything());
  });

  it("verifies a TOTP code without revoking sessions", async () => {
    const { s, mfa, db } = await setup();
    await s.verifyMfa({ challengeToken: signMfaChallenge("u1"), code: "123456" } as any, { cookie: jest.fn() }, REQ);
    expect(mfa.verify).toHaveBeenCalledWith("u1", "123456");
    expect(db.refreshToken.updateMany).not.toHaveBeenCalled();
  });

  it("rejects a missing code and an invalid challenge", async () => {
    const { s, res } = await setup();
    await expect(s.verifyMfa({ challengeToken: signMfaChallenge("u1") } as any, res, REQ)).rejects.toThrow(BadRequestException);
    await expect(s.verifyMfa({ challengeToken: "not-a-jwt", code: "123456" } as any, res, REQ)).rejects.toThrow();
  });
});
