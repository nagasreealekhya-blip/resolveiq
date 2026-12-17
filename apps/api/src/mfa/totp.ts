import * as crypto from "crypto";

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** RFC 4648 base32 (no padding), as used by authenticator apps. */
export function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = "";
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Buffer {
  const clean = s.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0, value = 0; const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

/** RFC 4226 HOTP. */
export function hotp(secret: Buffer, counter: number, digits = 6): string {
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 2 ** 32), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const h = crypto.createHmac("sha1", secret).update(buf).digest();
  const off = h[h.length - 1] & 0xf;
  const code = (((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3]) % 10 ** digits;
  return String(code).padStart(digits, "0");
}

/** RFC 6238 TOTP for a 30s step (defaults). */
export function totp(secret: Buffer, timeMs = Date.now(), step = 30, digits = 6): string {
  return hotp(secret, Math.floor(timeMs / 1000 / step), digits);
}

/** New base32 secret (default 160 bits, the RFC 4226 recommendation). */
export function generateSecret(bytes = 20): string {
  return base32Encode(crypto.randomBytes(bytes));
}

/**
 * Verify a TOTP with a ±window and replay protection.
 * `lastCounter` is the last accepted time-step: any counter <= it is rejected.
 */
export function verifyTotp(secret: Buffer, code: string, opts: { at?: number; window?: number; lastCounter?: number | null; step?: number; digits?: number } = {}): { ok: true; counter: number } | { ok: false } {
  const at = opts.at ?? Date.now(), step = opts.step ?? 30, window = opts.window ?? 1, digits = opts.digits ?? 6;
  if (!new RegExp(`^\\d{${digits}}$`).test(code)) return { ok: false };
  const counter = Math.floor(at / 1000 / step);
  for (let i = -window; i <= window; i++) {
    const c = counter + i;
    if (opts.lastCounter != null && c <= opts.lastCounter) continue; // replay
    const expected = hotp(secret, c, digits);
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(code))) return { ok: true, counter: c };
  }
  return { ok: false };
}
