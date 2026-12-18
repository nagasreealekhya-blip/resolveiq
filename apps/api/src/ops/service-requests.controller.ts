import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req, BadRequestException, NotFoundException, ForbiddenException, UseInterceptors } from "@nestjs/common";
import { Idempotent, IdempotencyInterceptor } from "../common/idempotency.interceptor";
import { ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma.service";
import { Permissions, CurrentUser, JwtUser, isManager, isAdmin } from "../common/auth";
import { pagination, paged, AuditService, NotificationService, versionWhere, conflictOrThrow } from "../common/helpers";
import { ApproveDto, CreateServiceRequestDto, UpdateServiceRequestDto } from "../common/dtos";
import { srInclude } from "./sr-include";
import { ServiceRequestsService } from "./service-requests.service";

@ApiTags("service-requests") @Controller("service-requests") export class SrController {
  constructor(private db:PrismaService, private audit:AuditService, private notify:NotificationService, private svc:ServiceRequestsService){}
  @Get() @Permissions("requests:read","requests:create")
  async list(@Query() q:any,@CurrentUser() u:JwtUser){
    const {skip,take,page,limit}=pagination(q); const where:any={};
    if(!isManager(u)&&!u.roles.includes("AGENT")) where.requesterId=u.sub;
    if(q.status) where.status=q.status; if(q.category) where.category=q.category;
    if(q.search) where.OR=[{title:{contains:q.search,mode:"insensitive"}},{description:{contains:q.search,mode:"insensitive"}}];
    const [data,total]=await Promise.all([this.db.serviceRequest.findMany({where,skip,take,orderBy:{createdAt:"desc"},include:srInclude}),this.db.serviceRequest.count({where})]);
    return paged(data,total,page,limit);
  }
  @Post() @Permissions("requests:create") @Idempotent() @UseInterceptors(IdempotencyInterceptor)
  async create(@Body() dto:CreateServiceRequestDto,@CurrentUser() u:JwtUser,@Req() req:any){
    // A catalog item prefills category/priority/team and can require an approval route.
    const catalog=dto.catalogItemId?await this.db.serviceCatalogItem.findFirst({where:{id:dto.catalogItemId,isActive:true}}):null;
    if(dto.catalogItemId&&!catalog) throw new BadRequestException("catalogItemId does not exist or is inactive");
    const teamId=dto.teamId||catalog?.fulfillmentTeamId||null;
    let approverId=dto.approverId||null;
    if(catalog?.requiresApproval&&!approverId){
      // Auto-route to the fulfillment team manager, else the requester's own team manager.
      const team=teamId?await this.db.team.findUnique({where:{id:teamId}}):(await this.db.teamMember.findFirst({where:{userId:u.sub},include:{team:true}}))?.team;
      approverId=team?.managerId||null;
      if(!approverId) throw new BadRequestException("This catalog service requires an approver, but no team manager is configured");
    }
    if(approverId) await this.svc.assertValidApprover(approverId,u.sub);
    const sr=await this.db.serviceRequest.create({data:{title:dto.title,description:dto.description,category:dto.category||catalog?.category||"General",priority:(dto.priority||catalog?.defaultPriority||"MEDIUM") as any,requesterId:u.sub,approverId,assigneeId:dto.assigneeId,teamId,catalogItemId:catalog?.id,dueAt:dto.dueAt?new Date(dto.dueAt):null,status:approverId?"PENDING_APPROVAL":"OPEN"},include:srInclude});
    if(approverId){ await this.db.serviceRequestApproval.create({data:{serviceRequestId:sr.id,approverId}}); await this.notify.create(approverId,"SR_APPROVAL",`Approval needed: ${sr.title}`,"Service request awaiting approval","/service-requests"); }
    await this.audit.log(u.sub,"SERVICE_REQUEST_CREATED","ServiceRequest",sr.id,{title:sr.title,catalogItemId:catalog?.id},req); return sr;
  }
  @Get(":id") @Permissions("requests:read","requests:create")
  async get(@Param("id") id:string,@CurrentUser() u:JwtUser){
    const sr=await this.db.serviceRequest.findUnique({where:{id},include:srInclude}); if(!sr) throw new NotFoundException();
    // No blanket AGENT access: staff reach a request as assignee/approver (or manager/admin).
    if(!isManager(u)&&sr.requesterId!==u.sub&&sr.assigneeId!==u.sub&&sr.approverId!==u.sub) throw new ForbiddenException();
    return sr;
  }
  @Patch(":id") @Permissions("requests:create","requests:read")
  async update(@Param("id") id:string,@Body() dto:UpdateServiceRequestDto,@CurrentUser() u:JwtUser){
    const sr=await this.get(id,u);
    const isStaff=isManager(u)||sr.assigneeId===u.sub||sr.approverId===u.sub;
    // Requesters may only edit descriptive fields on still-open requests — never status/assignment/approver (self-approval escalation).
    const fields=isStaff?["title","description","category","priority","status","assigneeId","teamId","fulfillmentNotes","approverId"]:["title","description","category","priority"];
    if(!isStaff&&!["OPEN","PENDING_APPROVAL"].includes(sr.status)) throw new ForbiddenException("Requester can only edit while OPEN/PENDING_APPROVAL");
    const data:any={}; for(const k of fields) if((dto as any)[k]!==undefined) data[k]=(dto as any)[k];
    // Approval-decision statuses may only be set by the approve workflow — never by generic PATCH.
    if(["APPROVED","REJECTED","PENDING_APPROVAL"].includes(data.status)) throw new ForbiddenException("Approval status can only change via POST /service-requests/:id/approve");
    if(data.approverId&&data.approverId!==sr.approverId) await this.svc.assertValidApprover(data.approverId,sr.requesterId);
    if(data.status==="FULFILLED") data.fulfilledAt=new Date();
    try { return await this.db.serviceRequest.update({where:{id,...versionWhere(sr)},data:{...data,version:{increment:1}},include:srInclude}); }
    catch(e){ conflictOrThrow(e); }
  }
  @Post(":id/approve") @Permissions("requests:approve") @Idempotent() @UseInterceptors(IdempotencyInterceptor)
  async approve(@Param("id") id:string,@Body() dto:ApproveDto,@CurrentUser() u:JwtUser,@Req() req:any){
    const sr=await this.db.serviceRequest.findUnique({where:{id}}); if(!sr) throw new NotFoundException();
    // Designated-approver rule: a manager who is not the designated approver cannot approve on their behalf (SUPER_ADMIN excepted).
    if(sr.approverId&&sr.approverId!==u.sub&&!isAdmin(u)) throw new ForbiddenException("Only the designated approver can decide this request");
    if(!sr.approverId&&!isManager(u)) throw new ForbiddenException("Only approver/manager");
    const status=dto.action==="reject"?"REJECTED":"APPROVED";
    // Approval record + status flip atomically (ServiceRequestsService).
    const upd=await this.svc.recordDecision(id,status,dto.comment,u.sub,isAdmin(u));
    await this.notify.create(sr.requesterId,"SR_APPROVAL_DECISION",`Request ${status.toLowerCase()}: ${sr.title}`,dto.comment,"/service-requests");
    await this.audit.log(u.sub,"SERVICE_REQUEST_"+status,"ServiceRequest",id,{comment:dto.comment},req); return upd;
  }
  @Delete(":id") @Permissions("requests:approve") async remove(@Param("id") id:string){ await this.db.serviceRequest.delete({where:{id}}); return {success:true}; }
}
