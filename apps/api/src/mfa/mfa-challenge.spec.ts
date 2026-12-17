import { UnauthorizedException } from "@nestjs/common";
import * as jwt from "jsonwebtoken";
import { JwtAuthGuard, signAccess } from "../common/auth";
import { signMfaChallenge, verifyMfaChallenge } from "./mfa-challenge";

process.env.JWT_SECRET = "test-secret-for-unit-tests";

function ctx(req: any): any {
  const handler = function () {};
  return { getHandler: () => handler, getClass: () => class {}, switchToHttp: () => ({ getRequest: () => req }) };
}

describe("MFA challenge token", () => {
  it("round-trips a purpose-scoped challenge", () => {
    const c = verifyMfaChallenge(signMfaChallenge("u1"));
    expect(c).toEqual({ sub: "u1", purpose: "mfa" });
  });

  it("is not a general-purpose token: a token without purpose is rejected by the challenge verifier", () => {
    const accessLike = jwt.sign({ sub: "u1" }, process.env.JWT_SECRET!, { expiresIn: "5m" });
    expect(() => verifyMfaChallenge(accessLike)).toThrow(UnauthorizedException);
  });

  it("rejects expired and tampered challenges", () => {
    const expired = jwt.sign({ sub: "u1", purpose: "mfa" }, process.env.JWT_SECRET!, { expiresIn: -1 });
    expect(() => verifyMfaChallenge(expired)).toThrow(UnauthorizedException);
    expect(() => verifyMfaChallenge(signMfaChallenge("u1") + "x")).toThrow(UnauthorizedException);
  });

  it("JwtAuthGuard rejects an MFA challenge as an access token (no MFA bypass)", async () => {
    const guard = new JwtAuthGuard({ user: { findUnique: jest.fn() } } as any);
    await expect(guard.canActivate(ctx({ cookies: { access_token: signMfaChallenge("u1") }, headers: {} }))).rejects.toThrow("Invalid token type");
  });

  it("JwtAuthGuard still accepts a normal access token", async () => {
    const findUnique = jest.fn(async () => ({ id: "u1", email: "u1@example.com", isActive: true, deletedAt: null, userRoles: [{ role: { name: "AGENT", permissions: [] } }] }));
    const guard = new JwtAuthGuard({ user: { findUnique } } as any);
    const req: any = { cookies: { access_token: signAccess({ sub: "u1", email: "u1@example.com", roles: ["AGENT"], permissions: [] }) }, headers: {} };
    await expect(guard.canActivate(ctx(req))).resolves.toBe(true);
    expect(req.user.sub).toBe("u1");
  });
});
