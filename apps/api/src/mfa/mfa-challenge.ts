import { UnauthorizedException } from "@nestjs/common";
import * as jwt from "jsonwebtoken";

/**
 * Short-lived, single-purpose token issued after a correct password when MFA is enabled.
 * It is deliberately NOT an access token: JwtAuthGuard rejects any token whose
 * `purpose` is not "access", so a challenge cannot be used to call the API.
 */
function secret() { const s = process.env.JWT_SECRET; if (!s) throw new Error("JWT_SECRET not configured"); return s; }

export interface MfaChallenge { sub: string; purpose: "mfa" }

export function signMfaChallenge(userId: string): string {
  return jwt.sign({ sub: userId, purpose: "mfa" }, secret(), { expiresIn: (process.env.MFA_CHALLENGE_TTL || "5m") as any });
}

export function verifyMfaChallenge(token: string): MfaChallenge {
  let payload: any;
  try { payload = jwt.verify(token, secret()); } catch { throw new UnauthorizedException("Invalid or expired MFA challenge"); }
  if (payload?.purpose !== "mfa" || !payload?.sub) throw new UnauthorizedException("Invalid MFA challenge");
  return { sub: String(payload.sub), purpose: "mfa" };
}
