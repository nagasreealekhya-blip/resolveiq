import { BadRequestException } from "@nestjs/common";
import * as bcrypt from "bcryptjs";
import { MfaCryptoService } from "./mfa-crypto.service";
import { MfaService } from "./mfa.service";

process.env.MFA_ENCRYPTION_KEY = "a".repeat(64);
const crypto = new MfaCryptoService();

function setup(opts: { user?: any } = {}) {
  const db: any = {
    user: { findUnique: jest.fn(async () => "user" in opts ? opts.user : ({ passwordHash: bcrypt.hashSync("Right@123", 4) })) },
    refreshToken: { updateMany: jest.fn(async () => ({ count: 2 })) },
  };
  return { svc: new MfaService(db, crypto), db };
}

describe("MfaService password and session guards", () => {
  it("accepts the account password and rejects a wrong one", async () => {
    const { svc } = setup();
    await expect(svc.checkPassword("u1", "Right@123")).resolves.toBeUndefined();
    await expect(svc.checkPassword("u1", "wrong")).rejects.toBeInstanceOf(BadRequestException);
  });
  it("rejects when the user does not exist", async () => {
    const { svc } = setup({ user: null });
    await expect(svc.checkPassword("u1", "Right@123")).rejects.toBeInstanceOf(BadRequestException);
  });
  it("revokes every active refresh token for the user", async () => {
    const { svc, db } = setup();
    await svc.revokeSessions("u1");
    expect(db.refreshToken.updateMany).toHaveBeenCalledWith({ where: { userId: "u1", revokedAt: null }, data: { revokedAt: expect.any(Date) } });
  });
});
