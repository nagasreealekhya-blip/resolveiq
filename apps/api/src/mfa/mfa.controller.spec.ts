import { BadRequestException } from "@nestjs/common";
import { MfaController } from "./mfa.controller";
import { verifyStepUp } from "../common/step-up";

process.env.JWT_SECRET = "test-secret-for-unit-tests";
const u = { sub: "u1", email: "u1@example.com", roles: ["AGENT"], permissions: [] } as any;
const req = { ip: "127.0.0.1", headers: { "user-agent": "jest" } };

async function setup(opts: { mfaEnabled?: boolean } = {}) {
  const db: any = { refreshToken: { updateMany: jest.fn(async () => ({ count: 1 })) } };
  const audit = { log: jest.fn(async () => {}) };
  const mfa: any = {
    checkPassword: jest.fn(async (_id: string, pw: string) => { if (pw !== "pw") throw new BadRequestException("Invalid password"); }),
    revokeSessions: jest.fn(async () => { await db.refreshToken.updateMany({ where: { userId: "u1", revokedAt: null }, data: { revokedAt: new Date() } }); }),
    status: jest.fn(async () => ({ enabled: !!opts.mfaEnabled })),
    enroll: jest.fn(async () => ({ otpauthUri: "otpauth://totp/x?secret=ABC" })),
    activate: jest.fn(async () => ({ recoveryCodes: ["A"] })),
    verify: jest.fn(async () => true),
    disable: jest.fn(async () => {}),
    regenerateRecoveryCodes: jest.fn(async () => ({ recoveryCodes: ["B"] })),
  };
  return { c: new MfaController(mfa, audit as any), db, audit, mfa };
}

describe("MfaController", () => {
  it("rejects enrollment with a wrong password", async () => {
    const { c, mfa } = await setup();
    await expect(c.enroll({ password: "wrong" } as any, u)).rejects.toThrow(BadRequestException);
    expect(mfa.enroll).not.toHaveBeenCalled();
  });

  it("enrolls with the correct password and returns the provisioning URI", async () => {
    const { c, mfa } = await setup();
    await expect(c.enroll({ password: "pw" } as any, u)).resolves.toEqual({ otpauthUri: expect.stringContaining("otpauth://") });
    expect(mfa.enroll).toHaveBeenCalledWith("u1", "u1@example.com");
  });

  it("activates, revokes sessions and audits", async () => {
    const { c, mfa, db, audit } = await setup();
    await expect(c.activate({ code: "123456" } as any, u, req)).resolves.toEqual({ recoveryCodes: ["A"] });
    expect(db.refreshToken.updateMany).toHaveBeenCalledWith({ where: { userId: "u1", revokedAt: null }, data: { revokedAt: expect.any(Date) } });
    expect(audit.log).toHaveBeenCalledWith("u1", "MFA_ENABLED", "User", "u1", null, req);
  });

  it("disables only after password + code, then revokes and audits", async () => {
    const { c, mfa, audit } = await setup();
    await expect(c.disable({ password: "pw", code: "123456" } as any, u, req)).resolves.toEqual({ success: true });
    expect(mfa.verify).toHaveBeenCalledWith("u1", "123456");
    expect(mfa.disable).toHaveBeenCalledWith("u1");
    expect(audit.log).toHaveBeenCalledWith("u1", "MFA_DISABLED", "User", "u1", null, req);
    await expect(c.disable({ password: "wrong", code: "123456" } as any, u, req)).rejects.toThrow(BadRequestException);
  });

  it("regenerates recovery codes after re-authentication", async () => {
    const { c, mfa, audit } = await setup();
    await expect(c.regenerate({ password: "pw", code: "123456" } as any, u, req)).resolves.toEqual({ recoveryCodes: ["B"] });
    expect(mfa.regenerateRecoveryCodes).toHaveBeenCalledWith("u1");
    expect(audit.log).toHaveBeenCalledWith("u1", "RECOVERY_CODES_REGENERATED", "User", "u1", null, req);
  });

  it("step-up requires the password and, when MFA is enabled, a valid code", async () => {
    const noMfa = await setup();
    await expect(noMfa.c.stepUp({ password: "wrong" } as any, u, req)).rejects.toThrow(BadRequestException);
    const granted = await noMfa.c.stepUp({ password: "pw" } as any, u, req);
    expect(verifyStepUp(granted.stepUpToken)).toEqual({ sub: "u1", mfa: false });

    const withMfa = await setup({ mfaEnabled: true });
    await expect(withMfa.c.stepUp({ password: "pw" } as any, u, req)).rejects.toThrow("code required");
    const granted2 = await withMfa.c.stepUp({ password: "pw", code: "123456" } as any, u, req);
    expect(withMfa.mfa.verify).toHaveBeenCalledWith("u1", "123456");
    expect(verifyStepUp(granted2.stepUpToken)).toEqual({ sub: "u1", mfa: true });
  });

  it("reports status", async () => {
    const { c } = await setup({ mfaEnabled: true });
    await expect(c.status(u)).resolves.toEqual({ enabled: true });
  });
});
