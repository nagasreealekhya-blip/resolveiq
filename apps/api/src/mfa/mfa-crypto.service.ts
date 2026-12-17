import { Injectable } from "@nestjs/common";
import * as crypto from "crypto";

export interface EncryptedSecret { cipher: string; iv: string; tag: string; keyVersion: number }

const CURRENT_KEY_VERSION = 1;

/**
 * AES-256-GCM for TOTP secrets. The key is a dedicated deployment secret
 * (`MFA_ENCRYPTION_KEY`, 32 bytes hex/base64) and is never derived from JWT_SECRET.
 * `keyVersion` is stored alongside the ciphertext to allow future key rotation.
 */
@Injectable() export class MfaCryptoService {
  private key(): Buffer {
    const raw = process.env.MFA_ENCRYPTION_KEY;
    if (!raw) throw new Error("MFA_ENCRYPTION_KEY is required for MFA");
    const key = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
    if (key.length !== 32) throw new Error("MFA_ENCRYPTION_KEY must decode to 32 bytes");
    return key;
  }

  encrypt(plain: string): EncryptedSecret {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv("aes-256-gcm", this.key(), iv);
    const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
    return { cipher: enc.toString("base64"), iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), keyVersion: CURRENT_KEY_VERSION };
  }

  decrypt(e: EncryptedSecret): string {
    if ((e.keyVersion ?? 1) !== CURRENT_KEY_VERSION) throw new Error("Unsupported MFA key version");
    const d = crypto.createDecipheriv("aes-256-gcm", this.key(), Buffer.from(e.iv, "base64"));
    d.setAuthTag(Buffer.from(e.tag, "base64"));
    return Buffer.concat([d.update(Buffer.from(e.cipher, "base64")), d.final()]).toString("utf8");
  }
}
