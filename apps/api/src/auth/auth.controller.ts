import { Controller, Post, Get, Patch, Body, Res, Req, BadRequestException, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { ApiTags, ApiOperation } from "@nestjs/swagger";
import * as bcrypt from "bcryptjs";
import * as crypto from "crypto";
import { PrismaService } from "../prisma.service";
import { Public, CurrentUser, JwtUser } from "../common/auth";
import { AuditService } from "../common/helpers";
import { EmailService, Templates, smtpConfigured } from "../common/email.service";
import { AuthService, hashToken } from "./auth.service";
import { ChangePwDto, ForgotDto, LoginDto, ProfileDto, RegisterDto, ResetDto } from "./dto";
import { MfaService } from "../mfa/mfa.service";
import { signMfaChallenge, verifyMfaChallenge } from "../mfa/mfa-challenge";
import { VerifyMfaDto } from "../mfa/dto";

@ApiTags("auth") @Controller("auth") export class AuthController {
  constructor(private db:PrismaService, private audit:AuditService, private email:EmailService, private auth:AuthService, private mfa:MfaService){}
  @Public() @Post("register") @ApiOperation({summary:"Register employee account"})
  async register(@Body() dto:RegisterDto,@Res({passthrough:true}) res:any,@Req() req:any){
    if(await this.db.user.findUnique({where:{email:dto.email}})) throw new BadRequestException("Email already registered");
    const role=await this.db.role.findUniqueOrThrow({where:{name:"EMPLOYEE"}});
    const user=await this.db.user.create({data:{email:dto.email,firstName:dto.firstName,lastName:dto.lastName,phone:dto.phone,passwordHash:await bcrypt.hash(dto.password,10),userRoles:{create:{roleId:role.id}}}});
    await this.audit.log(user.id,"USER_REGISTERED","User",user.id,null,req);
    const full=await this.auth.loadUser(user.id); await this.auth.issue(full,res);
    return {user:full};
  }
  @Public() @Post("login")
  async login(@Body() dto:LoginDto,@Res({passthrough:true}) res:any,@Req() req:any){
    const user=await this.db.user.findUnique({where:{email:dto.email}});
    const ok=user && user.deletedAt===null && user.isActive && await bcrypt.compare(dto.password,user.passwordHash);
    await this.db.loginHistory.create({data:{userId:user?.id,email:dto.email,success:!!ok,ipAddress:req.ip,userAgent:req.headers["user-agent"]}}).catch(()=>{});
    if(!ok){ await this.audit.log(user?.id||null,"LOGIN_FAILED","User",user?.id,{email:dto.email},req); throw new UnauthorizedException("Invalid credentials"); }
    // Password accepted but a second factor is required: no session cookies are issued yet.
    const mfa=await this.mfa.status(user!.id);
    if(mfa.enabled){ await this.audit.log(user!.id,"MFA_CHALLENGE_ISSUED","User",user!.id,null,req); return {mfaRequired:true,challengeToken:signMfaChallenge(user!.id)}; }
    await this.db.user.update({where:{id:user!.id},data:{lastLoginAt:new Date()}});
    await this.audit.log(user!.id,"LOGIN","User",user!.id,null,req);
    const full=await this.auth.loadUser(user!.id); await this.auth.issue(full,res);
    return {user:full};
  }
  @Public() @Post("refresh")
  async refresh(@Req() req:any,@Res({passthrough:true}) res:any){
    const full=await this.auth.rotate(req.cookies?.refresh_token,res,req);
    return {user:full};
  }
  @Public() @Post("mfa/verify")
  async verifyMfa(@Body() dto:VerifyMfaDto,@Res({passthrough:true}) res:any,@Req() req:any){
    // The challenge token only proves the password step; it is not an access token (JwtAuthGuard rejects it).
    const {sub}=verifyMfaChallenge(dto.challengeToken);
    if(dto.recoveryCode) await this.mfa.consumeRecoveryCode(sub,dto.recoveryCode);
    else if(dto.code) await this.mfa.verify(sub,dto.code);
    else throw new BadRequestException("code or recoveryCode required");
    const full=await this.auth.loadUser(sub); if(!full) throw new UnauthorizedException("Account not found");
    // A recovery-code login invalidates every other session before issuing this one.
    if(dto.recoveryCode) await this.db.refreshToken.updateMany({where:{userId:sub,revokedAt:null},data:{revokedAt:new Date()}});
    await this.db.user.update({where:{id:sub},data:{lastLoginAt:new Date()}});
    await this.auth.issue(full,res);
    await this.audit.log(sub,dto.recoveryCode?"MFA_RECOVERY_LOGIN":"MFA_LOGIN","User",sub,null,req);
    return {user:full};
  }
  @Post("logout")
  async logout(@Req() req:any,@Res({passthrough:true}) res:any,@CurrentUser() u:JwtUser){
    const raw=req.cookies?.refresh_token;
    if(raw) await this.db.refreshToken.updateMany({where:{tokenHash:hashToken(raw)},data:{revokedAt:new Date()}});
    res.clearCookie("access_token"); res.clearCookie("refresh_token");
    await this.audit.log(u.sub,"LOGOUT","User",u.sub,null,req);
    return {success:true};
  }
  @Public() @Post("forgot-password")
  async forgot(@Body() dto:ForgotDto){
    const user=await this.db.user.findUnique({where:{email:dto.email}});
    if(!user) return {success:true,message:"If the account exists, a reset link has been generated (dev mode returns token)."};
    const raw=crypto.randomBytes(32).toString("hex");
    await this.db.passwordResetToken.create({data:{userId:user.id,tokenHash:hashToken(raw),expiresAt:new Date(Date.now()+3600e3)}});
    const origin=process.env.WEB_ORIGIN||"http://localhost:3000";
    const link=`${origin}/reset-password?token=${raw}`;
    if(smtpConfigured()) await this.email.sendTemplate(user.email, Templates.passwordReset(user.firstName,link)).catch(()=>{});
    // Production: email above is the delivery path. Dev (no SMTP) returns token so local demo is usable.
    return process.env.NODE_ENV==="production" ? {success:true} : {success:true,resetToken:raw,resetLink:`/reset-password?token=${raw}`};
  }
  @Public() @Post("reset-password")
  async reset(@Body() dto:ResetDto){
    if(!dto.token||!dto.password||dto.password.length<8) throw new BadRequestException("token and password (min 8) required");
    const rec=await this.db.passwordResetToken.findUnique({where:{tokenHash:hashToken(dto.token)}});
    if(!rec||rec.usedAt||rec.expiresAt<new Date()) throw new BadRequestException("Token invalid or expired");
    await this.db.user.update({where:{id:rec.userId},data:{passwordHash:await bcrypt.hash(dto.password,10)}});
    await this.db.passwordResetToken.update({where:{id:rec.id},data:{usedAt:new Date()}});
    await this.db.refreshToken.updateMany({where:{userId:rec.userId,revokedAt:null},data:{revokedAt:new Date()}});
    return {success:true};
  }
  @Get("me") async me(@CurrentUser() u:JwtUser){ const f=await this.auth.loadUser(u.sub); if(!f) throw new NotFoundException(); return f; }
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
