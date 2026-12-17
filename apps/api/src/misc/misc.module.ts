import { Module, Controller, Get, Post, Patch, Delete, Body, Param, Query, Req, NotFoundException, ForbiddenException, BadRequestException } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma.service";
import { Permissions, CurrentUser, JwtUser, isManager, isAdmin } from "../common/auth";
import { pagination, paged, AuditService } from "../common/helpers";
import { ApproveDto, CreateChangeDto, CreateProblemDto, UpdateChangeDto, UpdateNotificationPrefsDto, UpdateProblemDto } from "../common/dtos";

@ApiTags("problems") @Controller("problems") class ProblemsController {
  constructor(private db:PrismaService){}
  @Get() @Permissions("problems:read") async list(@Query() q:any){ const p=pagination(q); const where:any={}; if(q.status) where.status=q.status; const [data,total]=await Promise.all([this.db.problem.findMany({where,skip:p.skip,take:p.take,orderBy:{createdAt:"desc"},include:{owner:true,_count:{select:{incidents:true}}}}),this.db.problem.count({where})]); return paged(data,total,p.page,p.limit); }
  private pick(dto:any){ const d:any={}; for(const k of ["title","description","rootCause","workaround","permanentSolution","status","isKnownError","ownerId"]) if(dto[k]!==undefined) d[k]=dto[k]; return d; }
  @Post() @Permissions("problems:manage") async create(@Body() dto:CreateProblemDto,@CurrentUser() u:JwtUser){ if(!dto.title?.trim()) throw new BadRequestException("title required"); const d=this.pick(dto); const p=await this.db.problem.create({data:{...d,ownerId:d.ownerId||u.sub,...(dto.incidentIds?.length?{incidents:{connect:dto.incidentIds.map((id:string)=>({id}))}}:{})}}); return p; }
  @Get(":id") @Permissions("problems:read") async get(@Param("id") id:string){ const p=await this.db.problem.findUnique({where:{id},include:{incidents:true,owner:true}}); if(!p) throw new NotFoundException(); return p; }
  @Patch(":id") @Permissions("problems:manage") async update(@Param("id") id:string,@Body() dto:UpdateProblemDto){ const d=this.pick(dto); if(dto.incidentIds) return this.db.problem.update({where:{id},data:{...d,incidents:{set:dto.incidentIds.map((x:string)=>({id:x}))}}}); return this.db.problem.update({where:{id},data:d}); }
  @Delete(":id") @Permissions("problems:manage") async remove(@Param("id") id:string){ await this.db.problem.delete({where:{id}}); return {success:true}; }
}

@ApiTags("changes") @Controller("changes") class ChangesController {
  constructor(private db:PrismaService, private audit:AuditService){}
  private inc={requester:{select:{id:true,firstName:true,lastName:true}},approvals:{include:{approver:true}}};
  @Get() @Permissions("changes:read") async list(@Query() q:any){ const p=pagination(q); const where:any={}; if(q.status) where.status=q.status; const [data,total]=await Promise.all([this.db.changeRequest.findMany({where,skip:p.skip,take:p.take,orderBy:{createdAt:"desc"},include:this.inc}),this.db.changeRequest.count({where})]); return paged(data,total,p.page,p.limit); }
  @Post() @Permissions("changes:manage") async create(@Body() dto:CreateChangeDto,@CurrentUser() u:JwtUser,@Req() req:any){
    const c=await this.db.changeRequest.create({data:{title:dto.title,description:dto.description,category:dto.category||"STANDARD",risk:(dto.risk||"LOW") as any,justification:dto.justification,implementationPlan:dto.implementationPlan,rollbackPlan:dto.rollbackPlan,plannedStart:dto.plannedStart?new Date(dto.plannedStart):null,plannedEnd:dto.plannedEnd?new Date(dto.plannedEnd):null,requesterId:u.sub,status:dto.approverIds?.length?"PENDING_APPROVAL":"DRAFT"},include:this.inc});
    if(dto.approverIds?.length) await this.db.changeApproval.createMany({data:dto.approverIds.map((a:string)=>({changeId:c.id,approverId:a}))});
    await this.audit.log(u.sub,"CHANGE_CREATED","ChangeRequest",c.id,{title:c.title},req); return c;
  }
  @Get(":id") @Permissions("changes:read") async get(@Param("id") id:string){ const c=await this.db.changeRequest.findUnique({where:{id},include:this.inc}); if(!c) throw new NotFoundException(); return c; }
  @Patch(":id") @Permissions("changes:manage") async update(@Param("id") id:string,@Body() dto:UpdateChangeDto){ const d:any={}; for(const k of ["title","description","category","risk","justification","implementationPlan","rollbackPlan","status"]) if((dto as any)[k]!==undefined) d[k]=(dto as any)[k]; if(dto.plannedStart) d.plannedStart=new Date(dto.plannedStart); if(dto.plannedEnd) d.plannedEnd=new Date(dto.plannedEnd); return this.db.changeRequest.update({where:{id},data:d,include:this.inc}); }
  @Post(":id/approve") @Permissions("changes:approve","changes:manage")
  async approve(@Param("id") id:string,@Body() dto:ApproveDto,@CurrentUser() u:JwtUser){
    const c=await this.db.changeRequest.findUnique({where:{id}}); if(!c) throw new NotFoundException();
    const mine=await this.db.changeApproval.findFirst({where:{changeId:id,approverId:u.sub,status:"PENDING"}});
    if(!mine&&!isAdmin(u)) throw new ForbiddenException("Only a designated pending approver can decide this change");
    const status=dto.action==="reject"?"REJECTED":"APPROVED";
    if(mine) await this.db.changeApproval.update({where:{id:mine.id},data:{status,comment:dto.comment,decidedAt:new Date()}});
    // Change becomes REJECTED on any rejection, APPROVED only when every designated approver has approved.
    const approvals=await this.db.changeApproval.findMany({where:{changeId:id}});
    const next=approvals.some(a=>a.status==="REJECTED")?"REJECTED":approvals.length&&approvals.every(a=>a.status==="APPROVED")?"APPROVED":(isAdmin(u)&&!mine?status as any:"PENDING_APPROVAL");
    const upd=await this.db.changeRequest.update({where:{id},data:{status:next as any},include:this.inc});
    return upd;
  }
  @Delete(":id") @Permissions("changes:manage") async remove(@Param("id") id:string){ await this.db.changeRequest.delete({where:{id}}); return {success:true}; }
}

@ApiTags("notifications") @Controller("notifications") class NotificationsController {
  constructor(private db:PrismaService){}
  @Get() @Permissions("notifications:read") async list(@Query() q:any,@CurrentUser() u:JwtUser){ const p=pagination(q); const where:any={userId:u.sub}; if(q.unread==="true") where.isRead=false; const [data,total]=await Promise.all([this.db.notification.findMany({where,skip:p.skip,take:p.take,orderBy:{createdAt:"desc"}}),this.db.notification.count({where})]); return {...paged(data,total,p.page,p.limit),unread:await this.db.notification.count({where:{userId:u.sub,isRead:false}})}; }
  @Get("unread-count") @Permissions("notifications:read") async count(@CurrentUser() u:JwtUser){ return {unread:await this.db.notification.count({where:{userId:u.sub,isRead:false}})}; }
  @Patch(":id/read") @Permissions("notifications:read") async read(@Param("id") id:string,@CurrentUser() u:JwtUser){ return this.db.notification.updateMany({where:{id,userId:u.sub},data:{isRead:true,readAt:new Date()}}); }
  @Patch("read-all") @Permissions("notifications:read") async readAll(@CurrentUser() u:JwtUser){ await this.db.notification.updateMany({where:{userId:u.sub,isRead:false},data:{isRead:true,readAt:new Date()}}); return {success:true}; }
  @Get("preferences") @Permissions("notifications:read") async prefs(@CurrentUser() u:JwtUser){ return this.db.notificationPreference.findUnique({where:{userId:u.sub}}) || {userId:u.sub,inApp:true,email:false}; }
  @Patch("preferences") @Permissions("notifications:read")
  async updatePrefs(@Body() dto:UpdateNotificationPrefsDto,@CurrentUser() u:JwtUser){ return this.db.notificationPreference.upsert({where:{userId:u.sub},update:{inApp:dto.inApp,email:dto.email,preferences:dto.preferences},create:{userId:u.sub,inApp:dto.inApp!==false,email:!!dto.email,preferences:dto.preferences}}); }
  @Delete(":id") @Permissions("notifications:read") async remove(@Param("id") id:string,@CurrentUser() u:JwtUser){ await this.db.notification.deleteMany({where:{id,userId:u.sub}}); return {success:true}; }
}
@ApiTags("audit") @Controller("audit-logs") class AuditController {
  constructor(private db:PrismaService){}
  @Get() @Permissions("audit:read") async list(@Query() q:any){ const p=pagination(q); const where:any={}; if(q.action) where.action={contains:q.action,mode:"insensitive"}; if(q.actorId) where.actorId=q.actorId; const [data,total]=await Promise.all([this.db.auditLog.findMany({where,skip:p.skip,take:p.take,orderBy:{createdAt:"desc"},include:{actor:{select:{id:true,firstName:true,lastName:true,email:true}}}}),this.db.auditLog.count({where})]); return paged(data,total,p.page,p.limit); }
}

@Module({controllers:[ProblemsController,ChangesController,NotificationsController,AuditController]}) export class MiscModule {}
