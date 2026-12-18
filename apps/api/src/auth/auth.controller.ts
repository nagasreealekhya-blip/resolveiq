import { Controller, Post, Get, Patch, Body, Query, Res, Req, BadRequestException, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { ApiTags, ApiOperation } from "@nestjs/swagger";
import * as bcrypt from "bcryptjs";
import { PrismaService } from "../prisma.service";
import { Public, CurrentUser, JwtUser } from "../common/auth";
import { AuditService, pagination, paged } from "../common/helpers";
import { AuthService, hashToken } from "./auth.service";
import { ChangePwDto, ForgotDto, LoginDto, ProfileDto, RegisterDto, ResetDto } from "./dto";
import { MfaService } from "../mfa/mfa.service";
import { signMfaChallenge, verifyMfaChallenge } from "../mfa/mfa-challenge";
import { VerifyMfaDto } from "../mfa/dto";

@ApiTags("auth") @Controller("auth") export class AuthController {
  constructor(private db:PrismaService, private audit:AuditService, private auth:AuthService, private mfa:MfaService){}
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
    await this.auth.assertLoginAllowed(dto.email);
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
  forgot(@Body() dto:ForgotDto){ return this.auth.requestPasswordReset(dto.email); }
  @Public() @Post("reset-password")
  reset(@Body() dto:ResetDto){ return this.auth.resetPassword(dto.token,dto.password); }
  @Get("me") async me(@CurrentUser() u:JwtUser){ const f=await this.auth.loadUser(u.sub); if(!f) throw new NotFoundException(); return f; }
  @Patch("me/profile") async profile(@CurrentUser() u:JwtUser,@Body() dto:ProfileDto){
    const {passwordHash,...safe}=await this.db.user.update({where:{id:u.sub},data:dto}) as any;
    return {...safe,roles:u.roles};
  }
  @Post("change-password") changePw(@CurrentUser() u:JwtUser,@Body() dto:ChangePwDto,@Req() req:any){
    return this.auth.changePassword(u.sub,dto.currentPassword,dto.newPassword,req);
  }
  @Get("sessions") async sessions(@CurrentUser() u:JwtUser,@Query() q:any){
    const p=pagination(q); const where={userId:u.sub,revokedAt:null,expiresAt:{gt:new Date()}};
    const [data,total]=await Promise.all([this.db.refreshToken.findMany({where,skip:p.skip,take:p.take,orderBy:{createdAt:"desc"},select:{id:true,createdAt:true,expiresAt:true,device:true}}),this.db.refreshToken.count({where})]);
    return paged(data,total,p.page,p.limit);
  }
  @Post("sessions/revoke-all") async revokeAll(@CurrentUser() u:JwtUser,@Req() req:any){
    await this.db.refreshToken.updateMany({where:{userId:u.sub,revokedAt:null},data:{revokedAt:new Date()}});
    await this.audit.log(u.sub,"SESSIONS_REVOKED","User",u.sub,null,req); return {success:true};
  }
}
