import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req, BadRequestException, NotFoundException, ConflictException } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma.service";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";
import { AuditService, pagination, paged } from "../common/helpers";
import { CreateRoleDto, SetRolePermsDto } from "../common/dtos";
import { RolePermissionsService } from "./role-permissions.service";

@ApiTags("roles") @Controller("roles") export class RolesController {
  constructor(private db:PrismaService, private audit:AuditService, private rolePerms:RolePermissionsService){}
  @Get() @Permissions("roles:read","users:read")
  async list(@Query() q:any){ const p=pagination(q); const [data,total]=await Promise.all([this.db.role.findMany({skip:p.skip,take:p.take,include:{permissions:{include:{permission:true}},_count:{select:{userRoles:true}}},orderBy:{name:"asc"}}),this.db.role.count()]); return paged(data,total,p.page,p.limit); }
  @Post() @Permissions("roles:manage")
  async create(@Body() dto:CreateRoleDto,@CurrentUser() a:JwtUser,@Req() req:any){
    if(!dto.name?.trim()) throw new BadRequestException("name required");
    const r=await this.db.role.create({data:{name:dto.name,description:dto.description}});
    if(dto.permissionCodes) await this.rolePerms.apply(r.id,dto.permissionCodes,a,req);
    await this.audit.log(a.sub,"ROLE_CREATED","Role",r.id,{name:dto.name},req); return r;
  }
  @Patch(":id/permissions") @Permissions("roles:manage")
  async setPerms(@Param("id") id:string,@Body() dto:SetRolePermsDto,@CurrentUser() a:JwtUser,@Req() req:any){
    const role=await this.db.role.findUnique({where:{id}}); if(!role) throw new NotFoundException("Role not found");
    const codes=dto.codes??dto.permissionCodes??[];
    const count=await this.rolePerms.apply(id,codes,a,req);
    return {success:true,count};
  }
  @Delete(":id") @Permissions("roles:manage")
  async remove(@Param("id") id:string,@CurrentUser() a:JwtUser,@Req() req:any){
    const role=await this.db.role.findUnique({where:{id}}); if(!role) throw new NotFoundException("Role not found");
    const assigned=await this.db.userRole.count({where:{roleId:id}});
    if(assigned) throw new ConflictException(`Role is assigned to ${assigned} user(s); reassign them first`);
    try{ await this.db.role.delete({where:{id}}); }
    catch(e:any){ if(e?.code==="P2003") throw new ConflictException("Role was assigned concurrently; reassign those users first"); throw e; } // count-then-delete race
    await this.audit.log(a.sub,"ROLE_DELETED","Role",id,{name:role.name},req);
    return {success:true};
  }
}
