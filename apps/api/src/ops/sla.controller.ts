import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req, BadRequestException, NotFoundException } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma.service";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";
import { pagination, paged, AuditService, slaDeadlines, upcomingHolidayKeys } from "../common/helpers";
import { CreateHolidayDto, CreateSlaPolicyDto, UpdateHolidayDto, UpdateSlaPolicyDto } from "../common/dtos";

@ApiTags("sla") @Controller("sla") export class SlaController {
  constructor(private db:PrismaService, private audit:AuditService){}
  @Get("policies") @Permissions("sla:read","incidents:read")
  async policies(){ return this.db.sLAPolicy.findMany({include:{category:true},orderBy:{createdAt:"asc"}}); }
  @Post("policies") @Permissions("sla:manage")
  async createPolicy(@Body() dto:CreateSlaPolicyDto,@CurrentUser() u:JwtUser,@Req() req:any){
    const p=await this.db.sLAPolicy.create({data:{name:dto.name,description:dto.description,priority:(dto.priority||null) as any,categoryId:dto.categoryId||null,responseMinutes:+dto.responseMinutes,resolutionMinutes:+dto.resolutionMinutes,businessHoursOnly:!!dto.businessHoursOnly,timezone:dto.timezone||"Asia/Kolkata",isActive:dto.isActive!==false}});
    await this.audit.log(u.sub,"SLA_POLICY_CREATED","SLAPolicy",p.id,{name:p.name},req); return p;
  }
  @Patch("policies/:id") @Permissions("sla:manage")
  async updatePolicy(@Param("id") id:string,@Body() dto:UpdateSlaPolicyDto){ const d:any={}; for(const k of ["name","description","priority","categoryId","timezone","isActive"]) if((dto as any)[k]!==undefined) d[k]=(dto as any)[k]; if(dto.responseMinutes!==undefined) d.responseMinutes=+dto.responseMinutes; if(dto.resolutionMinutes!==undefined) d.resolutionMinutes=+dto.resolutionMinutes; if(dto.businessHoursOnly!==undefined) d.businessHoursOnly=!!dto.businessHoursOnly; return this.db.sLAPolicy.update({where:{id},data:d}); }
  @Delete("policies/:id") @Permissions("sla:manage")
  async deletePolicy(@Param("id") id:string){ await this.db.sLAPolicy.delete({where:{id}}); return {success:true}; }
  @Get("breaches") @Permissions("sla:read","analytics:read")
  async breaches(@Query() q:any){
    const {skip,take,page,limit}=pagination(q); const where:any={type:{in:["RESPONSE_BREACH","RESOLUTION_BREACH"]}};
    const [data,total]=await Promise.all([this.db.sLAEvent.findMany({where,skip,take,orderBy:{createdAt:"desc"},include:{incident:true,policy:true}}),this.db.sLAEvent.count({where})]);
    return paged(data,total,page,limit);
  }
  @Get("compliance") @Permissions("sla:read","analytics:read")
  async compliance(){
    const due=await this.db.incident.count({where:{resolutionDueAt:{not:null},deletedAt:null,resolvedAt:{not:null}}});
    const all=await this.db.incident.findMany({where:{resolutionDueAt:{not:null},resolvedAt:{not:null},deletedAt:null},select:{resolvedAt:true,resolutionDueAt:true}});
    const ok=all.filter(i=>i.resolvedAt&&i.resolutionDueAt&&i.resolvedAt<=i.resolutionDueAt).length;
    return {resolvedWithDeadline:due,withinDeadline:ok,compliance:due?+(ok/due*100).toFixed(2):100};
  }
  @Get("holidays") @Permissions("sla:read","incidents:read")
  async holidays(){ return this.db.holiday.findMany({orderBy:{date:"asc"}}); }
  @Post("holidays") @Permissions("sla:manage")
  async createHoliday(@Body() dto:CreateHolidayDto,@CurrentUser() u:JwtUser,@Req() req:any){
    const h=await this.db.holiday.create({data:{date:new Date(dto.date),name:dto.name,region:dto.region||process.env.SLA_REGION||"IN"}});
    await this.audit.log(u.sub,"HOLIDAY_CREATED","Holiday",h.id,{date:dto.date,name:dto.name},req); return h;
  }
  @Patch("holidays/:id") @Permissions("sla:manage")
  async updateHoliday(@Param("id") id:string,@Body() dto:UpdateHolidayDto){ return this.db.holiday.update({where:{id},data:{...(dto.date?{date:new Date(dto.date)}:{}),name:dto.name,region:dto.region}}); }
  @Delete("holidays/:id") @Permissions("sla:manage")
  async deleteHoliday(@Param("id") id:string){ await this.db.holiday.delete({where:{id}}); return {success:true}; }
  @Post("recalculate/:incidentId") @Permissions("sla:manage","incidents:update")
  async recalc(@Param("incidentId") id:string){
    const inc=await this.db.incident.findUnique({where:{id}}); if(!inc) throw new NotFoundException();
    const policy=inc.slaPolicyId?await this.db.sLAPolicy.findUnique({where:{id:inc.slaPolicyId}}):null;
    if(!policy) throw new BadRequestException("No SLA policy on incident");
    return this.db.incident.update({where:{id},data:slaDeadlines(policy,inc.createdAt,await upcomingHolidayKeys(this.db,inc.createdAt))});
  }
}
