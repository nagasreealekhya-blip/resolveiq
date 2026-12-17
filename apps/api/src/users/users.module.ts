import { Module, Controller, Get, Post, Patch, Delete, Body, Param, Query, BadRequestException, NotFoundException, Req } from "@nestjs/common";
import { IsArray, IsBoolean, IsEmail, IsOptional, IsString, MinLength } from "class-validator";
import { ApiTags } from "@nestjs/swagger";
import * as bcrypt from "bcryptjs";
import { PrismaService } from "../prisma.service";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";
import { pagination, paged, AuditService } from "../common/helpers";
import { AddTeamMemberDto, CreatePermissionDto, CreateRoleDto, CreateTeamDto, CreateUserDto, SetRolePermsDto, UpdateTeamDto, UpdateUserDto } from "../common/dtos";

const safeUser={id:true,email:true,firstName:true,lastName:true,phone:true,isActive:true,lastLoginAt:true,createdAt:true,updatedAt:true,userRoles:{include:{role:true}},teamMembers:{include:{team:true}}};

@ApiTags("users") @Controller("users") class UsersController {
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
    await this.audit.log(actor.sub,"USER_UPDATED","User",id,{roles},req); return this.get(id);
  }
  @Delete(":id") @Permissions("users:manage")
  async remove(@Param("id") id:string,@CurrentUser() actor:JwtUser,@Req() req:any){
    if(id===actor.sub) throw new BadRequestException("Cannot deactivate yourself");
    await this.db.user.update({where:{id},data:{isActive:false,deletedAt:new Date()}});
    await this.db.refreshToken.updateMany({where:{userId:id,revokedAt:null},data:{revokedAt:new Date()}});
    await this.audit.log(actor.sub,"USER_DEACTIVATED","User",id,null,req); return {success:true};
  }
}

@ApiTags("roles") @Controller("roles") class RolesController {
  constructor(private db:PrismaService, private audit:AuditService){}
  @Get() @Permissions("roles:read","users:read")
  async list(){ return this.db.role.findMany({include:{permissions:{include:{permission:true}},_count:{select:{userRoles:true}}},orderBy:{name:"asc"}}); }
  @Post() @Permissions("roles:manage")
  async create(@Body() dto:CreateRoleDto,@CurrentUser() a:JwtUser,@Req() req:any){
    if(!dto.name?.trim()) throw new BadRequestException("name required");
    if(dto.permissionCodes?.length){ const known=await this.db.permission.findMany({where:{code:{in:dto.permissionCodes}}}); if(known.length!==[...new Set(dto.permissionCodes)].length) throw new BadRequestException("Unknown permission code(s) — create them first"); }
    const r=await this.db.role.create({data:{name:dto.name,description:dto.description}});
    if(dto.permissionCodes?.length) await this.setPerms(r.id,{permissionCodes:dto.permissionCodes});
    await this.audit.log(a.sub,"ROLE_CREATED","Role",r.id,{name:dto.name},req); return r;
  }
  @Patch(":id/permissions") @Permissions("roles:manage")
  async setPerms(@Param("id") id:string,@Body() dto:SetRolePermsDto,actor?:any){
    const codes:string[]=dto.codes||dto.permissionCodes||[];
    const perms=await this.db.permission.findMany({where:{code:{in:codes}}});
    await this.db.rolePermission.deleteMany({where:{roleId:id}});
    await this.db.rolePermission.createMany({data:perms.map(p=>({roleId:id,permissionId:p.id}))});
    return {success:true,count:perms.length};
  }
  @Delete(":id") @Permissions("roles:manage")
  async remove(@Param("id") id:string){ await this.db.role.delete({where:{id}}); return {success:true}; }
}
@ApiTags("permissions") @Controller("permissions") class PermsController {
  constructor(private db:PrismaService){}
  @Get() @Permissions("roles:read","users:read","roles:manage") async list(){ return this.db.permission.findMany({orderBy:{code:"asc"}}); }
  @Post() @Permissions("roles:manage") async create(@Body() dto:CreatePermissionDto){ return this.db.permission.create({data:{code:dto.code,description:dto.description,resource:dto.resource}}); }
}

@ApiTags("teams") @Controller("teams") class TeamsController {
  constructor(private db:PrismaService, private audit:AuditService){}
  @Get() @Permissions("teams:read","users:read")
  async list(){
    const teams=await this.db.team.findMany({include:{manager:{select:{id:true,firstName:true,lastName:true,email:true}},members:{include:{user:{select:{id:true,firstName:true,lastName:true,email:true}}}},_count:{select:{incidents:true}}}});
    return teams;
  }
  @Get(":id/workload") @Permissions("teams:read","analytics:read")
  async workload(@Param("id") id:string){
    const inc=await this.db.incident.groupBy({by:["status"],where:{teamId:id,deletedAt:null},_count:true});
    const agents=await this.db.teamMember.findMany({where:{teamId:id},include:{user:true}});
    const wl=await Promise.all(agents.map(async m=>({userId:m.userId,name:`${m.user.firstName} ${m.user.lastName}`,assigned:await this.db.incident.count({where:{assigneeId:m.userId,deletedAt:null,status:{notIn:["RESOLVED","CLOSED"]}}}),resolved:await this.db.incident.count({where:{assigneeId:m.userId,status:"RESOLVED"}})})));
    return {byStatus:inc,agents:wl};
  }
  @Post() @Permissions("teams:manage")
  async create(@Body() dto:CreateTeamDto,@CurrentUser() a:JwtUser,@Req() req:any){
    const t=await this.db.team.create({data:{name:dto.name,description:dto.description,managerId:dto.managerId}});
    await this.audit.log(a.sub,"TEAM_CREATED","Team",t.id,{name:dto.name},req); return t;
  }
  @Patch(":id") @Permissions("teams:manage")
  async update(@Param("id") id:string,@Body() dto:UpdateTeamDto){ return this.db.team.update({where:{id},data:{name:dto.name,description:dto.description,managerId:dto.managerId}}); }
  @Delete(":id") @Permissions("teams:manage")
  async remove(@Param("id") id:string){
    const c=await this.db.incident.count({where:{teamId:id,deletedAt:null,status:{notIn:["RESOLVED","CLOSED"]}}});
    if(c) throw new BadRequestException("Team has open incidents"); await this.db.team.delete({where:{id}}); return {success:true};
  }
  @Post(":id/members") @Permissions("teams:manage")
  async addMember(@Param("id") id:string,@Body() dto:AddTeamMemberDto,@CurrentUser() a:JwtUser,@Req() req:any){
    const m=await this.db.teamMember.upsert({where:{teamId_userId:{teamId:id,userId:dto.userId}},update:{roleInTeam:dto.roleInTeam||"AGENT"},create:{teamId:id,userId:dto.userId,roleInTeam:dto.roleInTeam||"AGENT"}});
    await this.audit.log(a.sub,"TEAM_MEMBER_ADDED","Team",id,{userId:dto.userId},req); return m;
  }
  @Delete(":id/members/:userId") @Permissions("teams:manage")
  async removeMember(@Param("id") id:string,@Param("userId") userId:string){
    await this.db.teamMember.deleteMany({where:{teamId:id,userId}}); return {success:true};
  }
}
@Module({controllers:[UsersController,RolesController,PermsController,TeamsController]}) export class UsersModule {}
