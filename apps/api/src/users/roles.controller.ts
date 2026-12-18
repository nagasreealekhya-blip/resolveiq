import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";
import { CreateRoleDto, SetRolePermsDto } from "../common/dtos";
import { RolesService } from "./roles.service";

@ApiTags("roles") @Controller("roles") export class RolesController {
  constructor(private roles: RolesService) {}
  @Get() @Permissions("roles:read","users:read") list(@Query() q:any){ return this.roles.list(q); }
  @Post() @Permissions("roles:manage") create(@Body() dto:CreateRoleDto,@CurrentUser() a:JwtUser,@Req() req:any){ return this.roles.create(dto,a,req); }
  @Patch(":id/permissions") @Permissions("roles:manage") setPerms(@Param("id") id:string,@Body() dto:SetRolePermsDto,@CurrentUser() a:JwtUser,@Req() req:any){ return this.roles.setPerms(id,dto,a,req); }
  @Delete(":id") @Permissions("roles:manage") remove(@Param("id") id:string,@CurrentUser() a:JwtUser,@Req() req:any){ return this.roles.remove(id,a,req); }
}
