import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata } from "@nestjs/common";
import * as jwt from "jsonwebtoken";

/** Marks a handler that requires a recent step-up authentication (see StepUpGuard). */
export const RequireStepUp = () => SetMetadata("stepUp", true);

export interface StepUpGrant { sub: string; mfa: boolean }

function secret() { const s = process.env.JWT_SECRET; if (!s) throw new Error("JWT_SECRET not configured"); return s; }

/** Short-lived proof of re-authentication; `mfa` records whether a second factor was actually checked. */
export function signStepUp(userId: string, mfa: boolean): string {
  return jwt.sign({ sub: userId, purpose: "step-up", mfa }, secret(), { expiresIn: (process.env.STEP_UP_TTL || "5m") as any });
}

export function verifyStepUp(token: string): StepUpGrant {
  let p: any;
  try { p = jwt.verify(token, secret()); } catch { throw new ForbiddenException("Invalid or expired step-up token"); }
  if (p?.purpose !== "step-up" || !p?.sub) throw new ForbiddenException("Invalid step-up token");
  return { sub: String(p.sub), mfa: !!p.mfa };
}

@Injectable() export class StepUpGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    if (!Reflect.getMetadata("stepUp", ctx.getHandler())) return true;
    const req = ctx.switchToHttp().getRequest();
    const raw = req.headers?.["x-step-up-token"];
    if (!raw) throw new ForbiddenException("Step-up authentication required");
    const grant = verifyStepUp(String(raw));
    if (!req.user || grant.sub !== req.user.sub) throw new ForbiddenException("Step-up token does not match the session");
    req.stepUp = grant;
    return true;
  }
}
