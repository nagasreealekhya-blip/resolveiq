import { ForbiddenException } from "@nestjs/common";
import * as jwt from "jsonwebtoken";
import { StepUpGuard, RequireStepUp, signStepUp, verifyStepUp } from "./step-up";
import { signAccess } from "./auth";
import { signMfaChallenge } from "../mfa/mfa-challenge";

process.env.JWT_SECRET = "test-secret-for-unit-tests";

function ctx(req: any, withMeta = false): any {
  const handler = function () {};
  if (withMeta) Reflect.defineMetadata("stepUp", true, handler);
  return { getHandler: () => handler, getClass: () => class {}, switchToHttp: () => ({ getRequest: () => req }) };
}

describe("step-up tokens", () => {
  it("round-trips a grant and records whether MFA was checked", () => {
    expect(verifyStepUp(signStepUp("u1", true))).toEqual({ sub: "u1", mfa: true });
    expect(verifyStepUp(signStepUp("u1", false))).toEqual({ sub: "u1", mfa: false });
  });
  it("rejects access and MFA-challenge tokens (purpose confusion)", () => {
    const access = signAccess({ sub: "u1", email: "e", roles: [], permissions: [] });
    expect(() => verifyStepUp(access)).toThrow(ForbiddenException);
    expect(() => verifyStepUp(signMfaChallenge("u1"))).toThrow(ForbiddenException);
  });
  it("rejects expired grants", () => {
    const expired = jwt.sign({ sub: "u1", purpose: "step-up" }, process.env.JWT_SECRET!, { expiresIn: -1 });
    expect(() => verifyStepUp(expired)).toThrow("Invalid or expired step-up token");
  });
});

describe("StepUpGuard", () => {
  const guard = new StepUpGuard();
  it("is a no-op on handlers that do not require step-up", () => {
    expect(guard.canActivate(ctx({}))).toBe(true);
  });
  it("rejects a protected handler without a grant", () => {
    expect(() => guard.canActivate(ctx({ user: { sub: "u1" } }, true))).toThrow("Step-up authentication required");
  });
  it("rejects a grant issued for a different session", () => {
    const req = { user: { sub: "u1" }, headers: { "x-step-up-token": signStepUp("u2", true) } };
    expect(() => guard.canActivate(ctx(req, true))).toThrow("does not match the session");
  });
  it("accepts a matching grant and exposes it on the request", () => {
    const req: any = { user: { sub: "u1" }, headers: { "x-step-up-token": signStepUp("u1", true) } };
    expect(guard.canActivate(ctx(req, true))).toBe(true);
    expect(req.stepUp).toEqual({ sub: "u1", mfa: true });
  });
  it("declares the decorator metadata consumed by the guard", () => {
    const handler = function () {};
    const decorate: any = RequireStepUp();
    decorate(handler);
    expect(Reflect.getMetadata("stepUp", handler)).toBe(true);
  });
});
