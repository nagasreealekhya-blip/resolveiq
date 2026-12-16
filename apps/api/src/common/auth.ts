import { CanActivate, ExecutionContext, Injectable, SetMetadata, UnauthorizedException, ForbiddenException, createParamDecorator } from "@nestjs/common";
import * as jwt from "jsonwebtoken";
export const Permissions = (...p:string[])=>SetMetadata("permissions",p);
export const Public = ()=>SetMetadata("isPublic",true);
export const CurrentUser = createParamDecorator((_d,ctx:ExecutionContext)=>ctx.switchToHttp().getRequest().user);
export interface JwtUser { sub:string; email:string; roles:string[]; permissions:string[]; }
function secret(){ const s=process.env.JWT_SECRET; if(!s) throw new Error("JWT_SECRET not configured"); return s; }
export function signAccess(u:Omit<JwtUser,"sub"> & {sub:string}){ return jwt.sign(u, secret(), {expiresIn:(process.env.JWT_EXPIRES_IN||"15m") as any}); }
@Injectable() export class JwtAuthGuard implements CanActivate {
  canActivate(ctx:ExecutionContext){
    if(Reflect.getMetadata("isPublic",ctx.getHandler())) return true;
    if(Reflect.getMetadata("isPublic",ctx.getClass())) return true;
    const req=ctx.switchToHttp().getRequest();
    const token = req.cookies?.access_token || (req.headers.authorization||"").replace("Bearer ","");
    if(!token) throw new UnauthorizedException("Authentication required");
    try{ req.user = jwt.verify(token, secret()); }catch{ throw new UnauthorizedException("Invalid or expired token"); }
    return true;
  }
}
@Injectable() export class PermissionsGuard implements CanActivate {
  canActivate(ctx:ExecutionContext){
    const required: string[] = Reflect.getMetadata("permissions", ctx.getHandler())||[];
    if(!required.length) return true;
    const user: JwtUser = ctx.switchToHttp().getRequest().user;
    if(!user) throw new UnauthorizedException();
    if(user.roles?.includes("SUPER_ADMIN")) return true;
    const ok = required.every(p=>user.permissions?.includes(p)||user.permissions?.includes("*"));
    if(!ok) throw new ForbiddenException("Insufficient permissions: "+required.join(","));
    return true;
  }
}
export const isAdmin=(u:JwtUser)=>u.roles?.includes("SUPER_ADMIN");
export const isManager=(u:JwtUser)=>u.roles?.includes("MANAGER")||isAdmin(u);
export const isAgent=(u:JwtUser)=>u.roles?.includes("AGENT")||isManager(u);
