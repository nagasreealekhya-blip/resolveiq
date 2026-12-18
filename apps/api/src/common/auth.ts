import { CanActivate, ExecutionContext, Injectable, SetMetadata, UnauthorizedException, ForbiddenException, createParamDecorator } from "@nestjs/common";
import * as jwt from "jsonwebtoken";
import { PrismaService } from "../prisma.service";
import { getSharedState } from "./shared-state";
/**
 * Declares the permissions that may access a handler.
 *
 * ⚠️ Semantics are **OR (any-of)**, not AND: `@Permissions("a","b")` is satisfied by a
 * user holding either `a` or `b` (or the `*` wildcard / SUPER_ADMIN). Pass a single code
 * unless alternatives are genuinely intended; there is no AND combinator.
 */
export const Permissions = (...p:string[])=>SetMetadata("permissions",p);
export const Public = ()=>SetMetadata("isPublic",true);
export const CurrentUser = createParamDecorator((_d,ctx:ExecutionContext)=>ctx.switchToHttp().getRequest().user);
export interface JwtUser { sub:string; email:string; roles:string[]; permissions:string[]; }
function secret(){ const s=process.env.JWT_SECRET; if(!s) throw new Error("JWT_SECRET not configured"); return s; }
/**
 * Access-token lifetime. Only a well-formed duration is accepted: a stray value such as the
 * literal string "undefined" (e.g. an env var restored from an unset variable) must never reach
 * jsonwebtoken, which would throw "invalid expiresIn option" on every login.
 */
export function accessTtl(){ const v=(process.env.JWT_EXPIRES_IN||"").trim(); return /^\d+(ms|s|m|h|d)?$/.test(v) ? v : "15m"; }
export function signAccess(u:Omit<JwtUser,"sub"> & {sub:string}){ return jwt.sign(u, secret(), {expiresIn:accessTtl() as any}); }

/**
 * Permission-snapshot invalidation (2026-12-17 hardening):
 * the JWT only proves identity; roles/permissions are reloaded from the DB
 * (15s cache per user) and deactivated/deleted users are rejected.
 * A demotion/deactivation therefore takes effect within ~15s instead of at
 * token expiry (previously up to 15 minutes of stale authorization).
 * The cache lives in SharedState (Redis when configured), so demotions also
 * propagate across API instances. A global epoch key allows invalidating all
 * cached claims (role-permission changes) without scanning keys.
 */
const CLAIMS_TTL_MS = 15000;
const CLAIMS_EPOCH = "claims:epoch";
async function claimsKey(userId:string){ const epoch=(await getSharedState().get(CLAIMS_EPOCH))||"0"; return `claims:${epoch}:${userId}`; }
export function invalidateClaimsCache(userId?:string): Promise<void>{
  const state=getSharedState();
  const p = userId ? claimsKey(userId).then(k=>state.del(k)) : state.incr(CLAIMS_EPOCH, 7*86400000).then(()=>undefined); // bump epoch: every cached claim becomes unreachable
  return p.catch(()=>{}); // callers fire-and-forget; invalidation must never throw
}

@Injectable() export class JwtAuthGuard implements CanActivate {
  constructor(private db: PrismaService){}
  async canActivate(ctx:ExecutionContext){
    if(Reflect.getMetadata("isPublic",ctx.getHandler())) return true;
    if(Reflect.getMetadata("isPublic",ctx.getClass())) return true;
    const req=ctx.switchToHttp().getRequest();
    const token = req.cookies?.access_token || (req.headers.authorization||"").replace("Bearer ","");
    if(!token) throw new UnauthorizedException("Authentication required");
    let payload: any;
    try{ payload = jwt.verify(token, secret()); }catch{ throw new UnauthorizedException("Invalid or expired token"); }
    // Purpose-scoped tokens (e.g. the short-lived MFA challenge) are never accepted as access tokens.
    if(payload.purpose && payload.purpose!=="access") throw new UnauthorizedException("Invalid token type");
    const sub = String(payload.sub);
    const state = getSharedState();
    const cacheKey = await claimsKey(sub);
    const cached = await state.get(cacheKey);
    if(cached){ try{ req.user = JSON.parse(cached); return true; }catch{ await state.del(cacheKey); } }
    const u = await this.db.user.findUnique({ where:{id:sub}, select:{ id:true, email:true, isActive:true, deletedAt:true,
      userRoles:{ include:{ role:{ include:{ permissions:{ include:{ permission:true } } } } } } } });
    if(!u || !u.isActive || u.deletedAt){ await state.del(cacheKey); throw new UnauthorizedException("Account is inactive"); }
    const roles = u.userRoles.map(r=>r.role.name);
    const permissions = roles.includes("SUPER_ADMIN") ? ["*"] : [...new Set(u.userRoles.flatMap(r=>r.role.permissions.map(p=>p.permission.code)))];
    const fresh: JwtUser = { sub:u.id, email:u.email, roles, permissions };
    await state.set(cacheKey, JSON.stringify(fresh), CLAIMS_TTL_MS);
    req.user = fresh;
    return true;
  }
}
@Injectable() export class PermissionsGuard implements CanActivate {
  canActivate(ctx:ExecutionContext){
    // any-of: the handler declares alternatives, not a conjunction (see the Permissions JSDoc).
    const requiredAnyOf: string[] = Reflect.getMetadata("permissions", ctx.getHandler())||[];
    if(!requiredAnyOf.length) return true;
    const user: JwtUser = ctx.switchToHttp().getRequest().user;
    if(!user) throw new UnauthorizedException();
    if(user.roles?.includes("SUPER_ADMIN")) return true;
    const ok = requiredAnyOf.some(p=>user.permissions?.includes(p)||user.permissions?.includes("*"));
    if(!ok) throw new ForbiddenException("Insufficient permissions (any of): "+requiredAnyOf.join(","));
    return true;
  }
}
export const isAdmin=(u:JwtUser)=>u.roles?.includes("SUPER_ADMIN");
export const isManager=(u:JwtUser)=>u.roles?.includes("MANAGER")||isAdmin(u);
export const isAgent=(u:JwtUser)=>u.roles?.includes("AGENT")||isManager(u);
