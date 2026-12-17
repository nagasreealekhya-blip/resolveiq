import { MfaCryptoService } from "./mfa-crypto.service";

const KEY_HEX = "a".repeat(64);
describe("MfaCryptoService (AES-256-GCM)", () => {
  const prev = process.env.MFA_ENCRYPTION_KEY;
  const svc = new MfaCryptoService();
  beforeEach(() => { process.env.MFA_ENCRYPTION_KEY = KEY_HEX; });
  afterAll(() => { if (prev === undefined) delete process.env.MFA_ENCRYPTION_KEY; else process.env.MFA_ENCRYPTION_KEY = prev; });

  it("round-trips a TOTP secret", () => {
    const e = svc.encrypt("JBSWY3DPEHPK3PXP");
    expect(e.keyVersion).toBe(1);
    expect(svc.decrypt(e)).toBe("JBSWY3DPEHPK3PXP");
    expect(JSON.stringify(e)).not.toContain("JBSWY3DPEHPK3PXP");
  });

  it("uses a fresh IV per encryption", () => {
    const a = svc.encrypt("same"), b = svc.encrypt("same");
    expect(a.iv).not.toBe(b.iv);
    expect(a.cipher).not.toBe(b.cipher);
  });

  it("rejects tampered ciphertext or tag", () => {
    const e = svc.encrypt("secret");
    const badCipher = { ...e, cipher: Buffer.from(Buffer.from(e.cipher, "base64")).toString("base64").replace(/^./, c => c === "A" ? "B" : "A") };
    expect(() => svc.decrypt(badCipher)).toThrow();
    expect(() => svc.decrypt({ ...e, tag: Buffer.alloc(16).toString("base64") })).toThrow();
  });

  it("rejects a different key and an unsupported key version", () => {
    const e = svc.encrypt("secret");
    process.env.MFA_ENCRYPTION_KEY = "b".repeat(64);
    expect(() => svc.decrypt(e)).toThrow();
    process.env.MFA_ENCRYPTION_KEY = KEY_HEX;
    expect(() => svc.decrypt({ ...e, keyVersion: 99 })).toThrow("Unsupported MFA key version");
  });

  it("fails closed without a valid key", () => {
    delete process.env.MFA_ENCRYPTION_KEY;
    expect(() => svc.encrypt("x")).toThrow("MFA_ENCRYPTION_KEY is required");
    process.env.MFA_ENCRYPTION_KEY = "too-short";
    expect(() => svc.encrypt("x")).toThrow("32 bytes");
  });
});
