import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req, BadRequestException } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma.service";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";
import { AuditService, pagination, paged } from "../common/helpers";
import { AddTeamMemberDto, CreateTeamDto, UpdateTeamDto } from "../common/dtos";

@ApiTags("teams") @Controller("teams") export class TeamsController {
  constructor(private db:PrismaService, private audit:AuditService){}
  @Get() @Permissions("teams:read","users:read")
  async list(@Query() q:any){
    const p=pagination(q);
    const [data,total]=await Promise.all([this.db.team.findMany({skip:p.skip,take:p.take,orderBy:{name:"asc"},include:{manager:{select:{id:true,firstName:true,lastName:true,email:true}},members:{include:{user:{select:{id:true,firstName:true,lastName:true,email:true}}}},_count:{select:{incidents:true}}}}),this.db.team.count()]);
    return paged(data,total,p.page,p.limit);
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
