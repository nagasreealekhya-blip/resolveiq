import { Module, Controller, Post, Get, Patch, Body, Res, Req, UnauthorizedException, BadRequestException, NotFoundException } from "@nestjs/common";
import { IsEmail, IsOptional, IsString, MinLength } from "class-validator";
import { ApiTags, ApiOperation } from "@nestjs/swagger";
import * as bcrypt from "bcryptjs";
import * as crypto from "crypto";
import { PrismaService } from "../prisma.service";
import { Public, CurrentUser, JwtUser, signAccess } from "../common/auth";
import { AuditService } from "../common/helpers";
import { EmailService, Templates, smtpConfigured } from "../common/email.service";

class RegisterDto{ @IsString() firstName!:string; @IsString() lastName!:string; @IsEmail() email!:string; @IsString() @MinLength(8) password!:string; @IsOptional() phone?:string; }
class LoginDto{ @IsEmail() email!:string; @IsString() password!:string; }
class ChangePwDto{ @IsString() currentPassword!:string; @IsString() @MinLength(8) newPassword!:string; }
class ForgotDto{ @IsEmail() email!:string; }
class ResetDto{ @IsString() token!:string; @IsString() @MinLength(8) password!:string; }
class ProfileDto{ @IsOptional() @IsString() firstName?:string; @IsOptional() @IsString() lastName?:string; @IsOptional() @IsString() phone?:string; @IsOptional() @IsString() avatarUrl?:string; }
const hash=(s:string)=>crypto.createHash("sha256").update(s).digest("hex");

async function loadUser(db:PrismaService,id:string){
  const u=await db.user.findUnique({where:{id},include:{userRoles:{include:{role:{include:{permissions:{include:{permission:true}}}}}}}});
  if(!u) return null;
  const roles=u.userRoles.map(r=>r.role.name);
  const permissions=[...new Set(u.userRoles.flatMap(r=>r.role.permissions.map(p=>p.permission.code)))];
  const {passwordHash,...safe}=u as any; return {...safe,roles,permissions,userRoles:undefined};
}
function cookies(res:any,access:string,refresh:string){
  const prod=process.env.NODE_ENV==="production";
  res.cookie("access_token",access,{httpOnly:true,sameSite:"lax",secure:prod,path:"/",maxAge:15*60*1000});
  res.cookie("refresh_token",refresh,{httpOnly:true,sameSite:"lax",secure:prod,path:"/api/v1/auth",maxAge:7*86400*1000});
}
async function issue(db:PrismaService,user:any,res:any){
  const payload={sub:user.id,email:user.email,roles:user.roles,permissions:user.roles.includes("SUPER_ADMIN")?["*"]:user.permissions};
  const access=signAccess(payload);
  const raw=crypto.randomBytes(48).toString("hex");
  const rec=await db.refreshToken.create({data:{userId:user.id,tokenHash:hash(raw),expiresAt:new Date(Date.now()+7*86400*1000)}});
  cookies(res,access,raw);
  return rec;
}

@ApiTags("auth") @Controller("auth") class AuthController {
  constructor(private db:PrismaService, private audit:AuditService, private email:EmailService){}
  @Public() @Post("register") @ApiOperation({summary:"Register employee account"})
  async register(@Body() dto:RegisterDto,@Res({passthrough:true}) res:any,@Req() req:any){
    if(await this.db.user.findUnique({where:{email:dto.email}})) throw new BadRequestException("Email already registered");
    const role=await this.db.role.findUniqueOrThrow({where:{name:"EMPLOYEE"}});
    const user=await this.db.user.create({data:{email:dto.email,firstName:dto.firstName,lastName:dto.lastName,phone:dto.phone,passwordHash:await bcrypt.hash(dto.password,10),userRoles:{create:{roleId:role.id}}}});
    await this.audit.log(user.id,"USER_REGISTERED","User",user.id,null,req);
    const full=await loadUser(this.db,user.id); await issue(this.db,full,res);
    return {user:full};
  }
  @Public() @Post("login")
  async login(@Body() dto:LoginDto,@Res({passthrough:true}) res:any,@Req() req:any){
    const user=await this.db.user.findUnique({where:{email:dto.email}});
    const ok=user && user.deletedAt===null && user.isActive && await bcrypt.compare(dto.password,user.passwordHash);
    await this.db.loginHistory.create({data:{userId:user?.id,email:dto.email,success:!!ok,ipAddress:req.ip,userAgent:req.headers["user-agent"]}}).catch(()=>{});
    if(!ok){ await this.audit.log(user?.id||null,"LOGIN_FAILED","User",user?.id,{email:dto.email},req); throw new UnauthorizedException("Invalid credentials"); }
    await this.db.user.update({where:{id:user!.id},data:{lastLoginAt:new Date()}});
    await this.audit.log(user!.id,"LOGIN","User",user!.id,null,req);
    const full=await loadUser(this.db,user!.id); await issue(this.db,full,res);
    return {user:full};
  }
  @Public() @Post("refresh")
  async refresh(@Req() req:any,@Res({passthrough:true}) res:any){
    const raw=req.cookies?.refresh_token; if(!raw) throw new UnauthorizedException("No refresh token");
    const stored=await this.db.refreshToken.findUnique({where:{tokenHash:hash(raw)},include:{user:true}});
    if(!stored) throw new UnauthorizedException("Refresh token invalid/expired");
    if(stored.revokedAt){
      // Reuse of an already-rotated token = possible theft: revoke the user's whole token family.
      await this.db.refreshToken.updateMany({where:{userId:stored.userId,revokedAt:null},data:{revokedAt:new Date()}});
      await this.audit.log(stored.userId,"REFRESH_TOKEN_REUSE_DETECTED","User",stored.userId,null,req);
      throw new UnauthorizedException("Refresh token reuse detected; all sessions revoked");
    }
    if(stored.expiresAt<new Date()||!stored.user.isActive||stored.user.deletedAt) throw new UnauthorizedException("Refresh token invalid/expired");
    const full=await loadUser(this.db,stored.userId); const rec=await issue(this.db,full,res);
    await this.db.refreshToken.update({where:{id:stored.id},data:{revokedAt:new Date(),replacedById:rec.id}});
    return {user:full};
  }
  @Post("logout")
  async logout(@Req() req:any,@Res({passthrough:true}) res:any,@CurrentUser() u:JwtUser){
    const raw=req.cookies?.refresh_token;
    if(raw) await this.db.refreshToken.updateMany({where:{tokenHash:hash(raw)},data:{revokedAt:new Date()}});
    res.clearCookie("access_token"); res.clearCookie("refresh_token");
    await this.audit.log(u.sub,"LOGOUT","User",u.sub,null,req);
    return {success:true};
  }
  @Public() @Post("forgot-password")
  async forgot(@Body() dto:ForgotDto){
    const user=await this.db.user.findUnique({where:{email:dto.email}});
    if(!user) return {success:true,message:"If the account exists, a reset link has been generated (dev mode returns token)."};
    const raw=crypto.randomBytes(32).toString("hex");
    await this.db.passwordResetToken.create({data:{userId:user.id,tokenHash:hash(raw),expiresAt:new Date(Date.now()+3600e3)}});
    const origin=process.env.WEB_ORIGIN||"http://localhost:3000";
    const link=`${origin}/reset-password?token=${raw}`;
    if(smtpConfigured()) await this.email.sendTemplate(user.email, Templates.passwordReset(user.firstName,link)).catch(()=>{});
    // Production: email above is the delivery path. Dev (no SMTP) returns token so local demo is usable.
    return process.env.NODE_ENV==="production" ? {success:true} : {success:true,resetToken:raw,resetLink:`/reset-password?token=${raw}`};
  }
  @Public() @Post("reset-password")
  async reset(@Body() dto:ResetDto){
    if(!dto.token||!dto.password||dto.password.length<8) throw new BadRequestException("token and password (min 8) required");
    const rec=await this.db.passwordResetToken.findUnique({where:{tokenHash:hash(dto.token)}});
    if(!rec||rec.usedAt||rec.expiresAt<new Date()) throw new BadRequestException("Token invalid or expired");
    await this.db.user.update({where:{id:rec.userId},data:{passwordHash:await bcrypt.hash(dto.password,10)}});
    await this.db.passwordResetToken.update({where:{id:rec.id},data:{usedAt:new Date()}});
    await this.db.refreshToken.updateMany({where:{userId:rec.userId,revokedAt:null},data:{revokedAt:new Date()}});
    return {success:true};
  }
  @Get("me") async me(@CurrentUser() u:JwtUser){ const f=await loadUser(this.db,u.sub); if(!f) throw new NotFoundException(); return f; }
  @Patch("me/profile") async profile(@CurrentUser() u:JwtUser,@Body() dto:ProfileDto){
    const {passwordHash,...safe}=await this.db.user.update({where:{id:u.sub},data:dto}) as any;
    return {...safe,roles:u.roles};
  }
  @Post("change-password") async changePw(@CurrentUser() u:JwtUser,@Body() dto:ChangePwDto,@Req() req:any){
    const user=await this.db.user.findUniqueOrThrow({where:{id:u.sub}});
    if(!await bcrypt.compare(dto.currentPassword,user.passwordHash)) throw new BadRequestException("Current password incorrect");
    await this.db.user.update({where:{id:u.sub},data:{passwordHash:await bcrypt.hash(dto.newPassword,10)}});
    await this.audit.log(u.sub,"PASSWORD_CHANGED","User",u.sub,null,req); return {success:true};
  }
  @Get("sessions") async sessions(@CurrentUser() u:JwtUser){
    return this.db.refreshToken.findMany({where:{userId:u.sub,revokedAt:null,expiresAt:{gt:new Date()}},select:{id:true,createdAt:true,expiresAt:true,device:true}});
  }
  @Post("sessions/revoke-all") async revokeAll(@CurrentUser() u:JwtUser,@Req() req:any){
    await this.db.refreshToken.updateMany({where:{userId:u.sub,revokedAt:null},data:{revokedAt:new Date()}});
    await this.audit.log(u.sub,"SESSIONS_REVOKED","User",u.sub,null,req); return {success:true};
  }
}
@Module({controllers:[AuthController]}) export class AuthModule {}
