import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";
import { AddTeamMemberDto, CreateTeamDto, UpdateTeamDto } from "../common/dtos";
import { TeamsService } from "./teams.service";

@ApiTags("teams") @Controller("teams") export class TeamsController {
  constructor(private teams: TeamsService) {}
  @Get() @Permissions("teams:read","users:read") list(@Query() q:any){ return this.teams.list(q); }
  @Get(":id/workload") @Permissions("teams:read","analytics:read") workload(@Param("id") id:string){ return this.teams.workload(id); }
  @Post() @Permissions("teams:manage") create(@Body() dto:CreateTeamDto,@CurrentUser() a:JwtUser,@Req() req:any){ return this.teams.create(dto,a,req); }
  @Patch(":id") @Permissions("teams:manage") update(@Param("id") id:string,@Body() dto:UpdateTeamDto,@CurrentUser() a:JwtUser,@Req() req:any){ return this.teams.update(id,dto,a,req); }
  @Delete(":id") @Permissions("teams:manage") remove(@Param("id") id:string,@CurrentUser() a:JwtUser,@Req() req:any){ return this.teams.remove(id,a,req); }
  @Post(":id/members") @Permissions("teams:manage") addMember(@Param("id") id:string,@Body() dto:AddTeamMemberDto,@CurrentUser() a:JwtUser,@Req() req:any){ return this.teams.addMember(id,dto,a,req); }
  @Delete(":id/members/:userId") @Permissions("teams:manage") removeMember(@Param("id") id:string,@Param("userId") userId:string,@CurrentUser() a:JwtUser,@Req() req:any){ return this.teams.removeMember(id,userId,a,req); }
}
