import { base32Decode, base32Encode, generateSecret, hotp, totp, verifyTotp } from "./totp";

describe("base32", () => {
  it("round-trips the RFC 4648 example", () => {
    const raw = Buffer.from("Hello!\xDE\xAD\xBE\xEF", "latin1");
    expect(base32Encode(raw)).toBe("JBSWY3DPEHPK3PXP");
    expect(base32Decode("JBSWY3DPEHPK3PXP").equals(raw)).toBe(true);
  });
  it("ignores padding/formatting and case", () => {
    expect(base32Decode("jbsw y3dp ehpk 3pxp").equals(base32Decode("JBSWY3DPEHPK3PXP"))).toBe(true);
  });
});

describe("TOTP/HOTP", () => {
  // RFC 6238 appendix B (SHA-1, 8 digits, secret "12345678901234567890").
  const secret = Buffer.from("12345678901234567890", "ascii");
  const vectors: [number, string][] = [
    [59, "94287082"], [1111111109, "07081804"], [1111111111, "14050471"],
    [1234567890, "89005924"], [2000000000, "69279037"], [20000000000, "65353130"],
  ];
  it.each(vectors)("matches RFC 6238 at T=%i", (t, expected) => {
    expect(hotp(secret, Math.floor(t / 30), 8)).toBe(expected);
  });

  it("totp equals hotp for the current step", () => {
    expect(totp(secret, 59000)).toBe(hotp(secret, Math.floor(59 / 30)));
  });

  it("accepts ±1 step within the window and rejects outside it", () => {
    const at = 59_000; // step 1
    const prev = hotp(secret, 0), cur = hotp(secret, 1), next = hotp(secret, 2);
    expect(verifyTotp(secret, cur, { at }).ok).toBe(true);
    expect(verifyTotp(secret, prev, { at }).ok).toBe(true);
    expect(verifyTotp(secret, next, { at }).ok).toBe(true);
    expect(verifyTotp(secret, hotp(secret, 3), { at }).ok).toBe(false);
  });

  it("rejects a replayed code (counter <= lastCounter)", () => {
    const at = 59_000, code = hotp(secret, 1);
    expect(verifyTotp(secret, code, { at, lastCounter: 1 }).ok).toBe(false);
    expect(verifyTotp(secret, code, { at, lastCounter: 0 })).toEqual({ ok: true, counter: 1 });
  });

  it("rejects malformed codes", () => {
    for (const bad of ["", "12345", "1234567", "abcdef"]) expect(verifyTotp(secret, bad, { at: 59_000 }).ok).toBe(false);
  });

  it("generates a decodable 160-bit secret", () => {
    const s = generateSecret();
    expect(s).toMatch(/^[A-Z2-7]+$/);
    expect(base32Decode(s)).toHaveLength(20);
    expect(generateSecret()).not.toBe(s);
  });
});
