import { BadRequestException, HttpException, UnauthorizedException } from "@nestjs/common";
import { MfaCryptoService } from "./mfa-crypto.service";
import { MfaService, generateRecoveryCodes, hashRecoveryCode, normalizeRecoveryCode } from "./mfa.service";
import { base32Decode, totp } from "./totp";

process.env.MFA_ENCRYPTION_KEY = "a".repeat(64);
const crypto = new MfaCryptoService();
const SECRET = "JBSWY3DPEHPK3PXP";
const secretBuf = base32Decode(SECRET);
const currentCounter = () => BigInt(Math.floor(Date.now() / 1000 / 30));

function row(over: any = {}) {
  const e = crypto.encrypt(SECRET);
  return { id: "mfa1", userId: "u1", secretCipher: e.cipher, secretIv: e.iv, secretTag: e.tag, keyVersion: 1, enabledAt: new Date(), lastUsedCounter: null, failedAttempts: 0, lockedUntil: null, ...over };
}
function setup(opts: { mfa?: any; recovery?: any; consumeCount?: number; claim?: number } = {}) {
  const tx: any = {
    userMfa: { update: jest.fn(async () => ({})) },
    recoveryCode: { deleteMany: jest.fn(async () => ({ count: 0 })), createMany: jest.fn(async () => ({ count: 10 })) },
  };
  const db: any = {
    userMfa: { findUnique: jest.fn(async () => opts.mfa ?? null), upsert: jest.fn(async () => ({})), update: jest.fn(async () => ({})), updateMany: jest.fn(async () => ({ count: opts.claim ?? 1 })), deleteMany: jest.fn(async () => ({ count: 1 })) },
    recoveryCode: { findFirst: jest.fn(async () => opts.recovery ?? null), updateMany: jest.fn(async () => ({ count: opts.consumeCount ?? 1 })) },
    $transaction: jest.fn(async (fn: any) => fn(tx)),
  };
  return { svc: new MfaService(db, crypto), db, tx };
}

beforeEach(() => jest.clearAllMocks());

describe("MfaService enrollment", () => {
  it("stores only the encrypted secret and returns a provisioning URI", async () => {
    const { svc, db } = setup();
    const out = await svc.enroll("u1", "u1@example.com");
    expect(out.otpauthUri).toMatch(/^otpauth:\/\/totp\//);
    const saved = db.userMfa.upsert.mock.calls[0][0].create;
    const uriSecret = new URL(out.otpauthUri).searchParams.get("secret");
    expect(crypto.decrypt({ cipher: saved.secretCipher, iv: saved.secretIv, tag: saved.secretTag, keyVersion: 1 })).toBe(uriSecret);
    expect(JSON.stringify(saved)).not.toContain(uriSecret!);
  });
  it("refuses to re-enroll an already enabled user", async () => {
    const { svc } = setup({ mfa: row() });
    await expect(svc.enroll("u1", "u1@example.com")).rejects.toThrow(BadRequestException);
  });
  it("requires a valid code before activation and stores hashed recovery codes", async () => {
    const { svc, tx } = setup({ mfa: row({ enabledAt: null }) });
    await expect(svc.activate("u1", "000000")).rejects.toThrow(UnauthorizedException);
    expect(tx.userMfa.update).not.toHaveBeenCalled();
    const out = await svc.activate("u1", totp(secretBuf));
    expect(out.recoveryCodes).toHaveLength(10);
    expect(tx.userMfa.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ enabledAt: expect.any(Date), lastUsedCounter: expect.any(BigInt) }) }));
    const created = tx.recoveryCode.createMany.mock.calls[0][0].data;
    expect(created).toHaveLength(10);
    for (const c of created) expect(c.codeHash).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(created)).not.toContain(normalizeRecoveryCode(out.recoveryCodes[0]));
  });
  it("rejects activation without a pending enrollment", async () => {
    const { svc } = setup();
    await expect(svc.activate("u1", "123456")).rejects.toThrow("Start MFA enrollment first");
  });
});

describe("MfaService verification", () => {
  it("accepts a valid code, stores the counter and clears failures", async () => {
    const { svc, db } = setup({ mfa: row({ failedAttempts: 2 }) });
    await expect(svc.verify("u1", totp(secretBuf))).resolves.toBe(true);
    expect(db.userMfa.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ lastUsedCounter: expect.any(BigInt), failedAttempts: 0, lockedUntil: null }) }));
  });
  it("rejects a code lost to a concurrent request instead of accepting it twice", async () => {
    // Both requests read the same lastUsedCounter; the conditional update lets only one win.
    const { svc } = setup({ mfa: row(), claim: 0 });
    await expect(svc.verify("u1", totp(secretBuf))).rejects.toThrow(UnauthorizedException);
  });
  it("rejects a replayed code and increments failures", async () => {
    const { svc, db } = setup({ mfa: row({ lastUsedCounter: currentCounter() }) });
    await expect(svc.verify("u1", totp(secretBuf))).rejects.toThrow(UnauthorizedException);
    expect(db.userMfa.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ failedAttempts: 1 }) }));
  });
  it("locks after repeated failures with exponential backoff", async () => {
    const { svc, db } = setup({ mfa: row({ failedAttempts: 4 }) });
    await expect(svc.verify("u1", "not-a-code")).rejects.toThrow(UnauthorizedException);
    const data = db.userMfa.update.mock.calls[0][0].data;
    expect(data.failedAttempts).toBe(5);
    expect(data.lockedUntil.getTime()).toBeGreaterThan(Date.now());
  });
  it("returns 429 while locked", async () => {
    const { svc } = setup({ mfa: row({ lockedUntil: new Date(Date.now() + 60000) }) });
    await expect(svc.verify("u1", totp(secretBuf))).rejects.toThrow(HttpException);
  });
  it("rejects verification when MFA is not enabled", async () => {
    const { svc } = setup({ mfa: row({ enabledAt: null }) });
    await expect(svc.verify("u1", "123456")).rejects.toThrow("MFA is not enabled");
  });
});

describe("MfaService recovery codes", () => {
  it("consumes a matching unused code atomically", async () => {
    const { svc, db } = setup({ mfa: row(), recovery: { id: "rc1" }, consumeCount: 1 });
    await expect(svc.consumeRecoveryCode("u1", "AAAAA-BBBBB-CCCCC-DDDDD")).resolves.toBe(true);
    expect(db.recoveryCode.updateMany).toHaveBeenCalledWith({ where: { id: "rc1", usedAt: null }, data: { usedAt: expect.any(Date) } });
  });
  it("rejects a code lost to a concurrent request (conditional update count 0)", async () => {
    const { svc } = setup({ mfa: row(), recovery: { id: "rc1" }, consumeCount: 0 });
    await expect(svc.consumeRecoveryCode("u1", "AAAAA-BBBBB-CCCCC-DDDDD")).rejects.toThrow("Recovery code already used");
  });
  it("rejects unknown codes", async () => {
    const { svc } = setup({ mfa: row(), recovery: null });
    await expect(svc.consumeRecoveryCode("u1", "nope")).rejects.toThrow(UnauthorizedException);
  });
  it("normalizes and hashes codes consistently", () => {
    expect(hashRecoveryCode("abcde-12345")).toBe(hashRecoveryCode("ABCDE12345"));
    expect(generateRecoveryCodes(3)).toHaveLength(3);
    expect(new Set(generateRecoveryCodes(10)).size).toBe(10);
  });
});

describe("MfaService lifecycle", () => {
  it("regenerates recovery codes, replacing the previous set", async () => {
    const { svc, tx } = setup({ mfa: row() });
    const out = await svc.regenerateRecoveryCodes("u1");
    expect(out.recoveryCodes).toHaveLength(10);
    expect(tx.recoveryCode.deleteMany).toHaveBeenCalledWith({ where: { userMfaId: "mfa1" } });
    expect(tx.recoveryCode.createMany).toHaveBeenCalled();
  });
  it("refuses to regenerate codes when MFA is not enabled", async () => {
    const { svc } = setup({ mfa: row({ enabledAt: null }) });
    await expect(svc.regenerateRecoveryCodes("u1")).rejects.toThrow("MFA is not enabled");
  });
  it("disables by deleting the MFA row (recovery codes cascade)", async () => {
    const { svc, db } = setup();
    await svc.disable("u1");
    expect(db.userMfa.deleteMany).toHaveBeenCalledWith({ where: { userId: "u1" } });
  });
  it("reports status without leaking the secret", async () => {
    const { svc } = setup({ mfa: row() });
    await expect(svc.status("u1")).resolves.toEqual({ enabled: true });
  });
});
