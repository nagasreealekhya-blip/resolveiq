import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req, BadRequestException, NotFoundException } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import * as bcrypt from "bcryptjs";
import { PrismaService } from "../prisma.service";
import { Permissions, CurrentUser, JwtUser, invalidateClaimsCache } from "../common/auth";
import { pagination, paged, AuditService } from "../common/helpers";
import { CreateUserDto, UpdateUserDto } from "../common/dtos";
import { RequireStepUp } from "../common/step-up";

const safeUser={id:true,email:true,firstName:true,lastName:true,phone:true,isActive:true,lastLoginAt:true,createdAt:true,updatedAt:true,userRoles:{include:{role:true}},teamMembers:{include:{team:true}}};

@ApiTags("users") @Controller("users") export class UsersController {
  constructor(private db:PrismaService, private audit:AuditService){}
  @Get() @Permissions("users:read")
  async list(@Query() q:any){
    const {skip,take,page,limit}=pagination(q);
    const where:any={deletedAt:null};
    if(q.search) where.OR=[{email:{contains:q.search,mode:"insensitive"}},{firstName:{contains:q.search,mode:"insensitive"}},{lastName:{contains:q.search,mode:"insensitive"}}];
    if(q.role) where.userRoles={some:{role:{name:q.role}}};
    if(q.isActive!==undefined) where.isActive=q.isActive==="true";
    const [data,total]=await Promise.all([this.db.user.findMany({where,skip,take,orderBy:{createdAt:"desc"},select:safeUser}),this.db.user.count({where})]);
    return paged(data,total,page,limit);
  }
  @Get(":id") @Permissions("users:read")
  async get(@Param("id") id:string){
    const u=await this.db.user.findFirst({where:{id,deletedAt:null},select:safeUser}); if(!u) throw new NotFoundException("User not found"); return u;
  }
  @Post() @Permissions("users:manage")
  async create(@Body() dto:CreateUserDto,@CurrentUser() actor:JwtUser,@Req() req:any){
    if(!dto.email||!dto.firstName||!dto.lastName) throw new BadRequestException("email, firstName, lastName required");
    // No default passwords: admin must set an initial password (min 8) — previously a well-known fallback was silently used.
    if(!dto.password||String(dto.password).length<8) throw new BadRequestException("password (min 8 chars) required — no default password is issued");
    if(await this.db.user.findUnique({where:{email:dto.email}})) throw new BadRequestException("Email exists");
    const roles:string[]=dto.roles?.length?dto.roles:["EMPLOYEE"];
    const roleRows=await this.db.role.findMany({where:{name:{in:roles}}});
    if(roleRows.length!==roles.length) throw new BadRequestException("Unknown role(s): "+roles.filter((r:string)=>!roleRows.some(x=>x.name===r)).join(", "));
    const u=await this.db.user.create({data:{email:dto.email,firstName:dto.firstName,lastName:dto.lastName,phone:dto.phone,passwordHash:await bcrypt.hash(dto.password,10),userRoles:{create:roleRows.map(r=>({roleId:r.id}))}},select:safeUser});
    await this.audit.log(actor.sub,"USER_CREATED","User",u.id,{email:dto.email,roles},req); return u;
  }
  @Patch(":id") @Permissions("users:manage")
  async update(@Param("id") id:string,@Body() dto:UpdateUserDto,@CurrentUser() actor:JwtUser,@Req() req:any){
    const {roles,password}=dto;
    if(password&&String(password).length<8) throw new BadRequestException("password must be min 8 chars");
    // Allowlist: prevents mass-assignment of deletedAt/id/etc. via dto spread.
    const data:any={}; for(const k of ["firstName","lastName","email","phone","isActive"]) if((dto as any)[k]!==undefined) data[k]=(dto as any)[k];
    if(data.email){ const clash=await this.db.user.findUnique({where:{email:data.email}}); if(clash&&clash.id!==id) throw new BadRequestException("Email exists"); }
    const u=await this.db.$transaction(async(tx)=>{
      const upd=await tx.user.update({where:{id},data:{...data,...(password?{passwordHash:await bcrypt.hash(password,10)}:{})},select:safeUser});
      if(roles){ const rs=await tx.role.findMany({where:{name:{in:roles}}}); await tx.userRole.deleteMany({where:{userId:id}}); await tx.userRole.createMany({data:rs.map(r=>({userId:id,roleId:r.id}))}); }
      return upd;
    });
    if(roles) invalidateClaimsCache(id); // role change: drop cached claims for this user
    await this.audit.log(actor.sub,"USER_UPDATED","User",id,{roles},req); return this.get(id);
  }
  @Delete(":id") @Permissions("users:manage")
  async remove(@Param("id") id:string,@CurrentUser() actor:JwtUser,@Req() req:any){
    if(id===actor.sub) throw new BadRequestException("Cannot deactivate yourself");
    await this.db.user.update({where:{id},data:{isActive:false,deletedAt:new Date()}});
    await this.db.refreshToken.updateMany({where:{userId:id,revokedAt:null},data:{revokedAt:new Date()}});
    await this.audit.log(actor.sub,"USER_DEACTIVATED","User",id,null,req); return {success:true};
  }
  @Post(":id/mfa/reset") @Permissions("users:manage") @RequireStepUp()
  async resetMfa(@Param("id") id:string,@CurrentUser() actor:JwtUser,@Req() req:any){
    const target=await this.db.user.findFirst({where:{id,deletedAt:null}}); if(!target) throw new NotFoundException("User not found");
    await this.db.userMfa.deleteMany({where:{userId:id}});
    await this.db.refreshToken.updateMany({where:{userId:id,revokedAt:null},data:{revokedAt:new Date()}});
    invalidateClaimsCache(id);
    await this.audit.log(actor.sub,"MFA_RESET_BY_ADMIN","User",id,{email:target.email},req);
    return {success:true};
  }
}
