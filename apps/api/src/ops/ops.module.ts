import { Module, Controller, Get, Post, Patch, Delete, Body, Param, Query, Req, BadRequestException, NotFoundException, ForbiddenException } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma.service";
import { Permissions, CurrentUser, JwtUser, isManager, isAdmin } from "../common/auth";
import { pagination, paged, AuditService, NotificationService, slaDeadlines, upcomingHolidayKeys } from "../common/helpers";
import { ApproveDto, CreateArticleDto, CreateHolidayDto, CreateKbCategoryDto, CreateServiceRequestDto, CreateSlaPolicyDto, KbFeedbackDto, UpdateArticleDto, UpdateHolidayDto, UpdateServiceRequestDto, UpdateSlaPolicyDto } from "../common/dtos";

const srInclude={requester:{select:{id:true,firstName:true,lastName:true,email:true}},approver:{select:{id:true,firstName:true,lastName:true}},assignee:{select:{id:true,firstName:true,lastName:true}},team:true,approvals:{include:{approver:true}}};
@ApiTags("service-requests") @Controller("service-requests") class SrController {
  constructor(private db:PrismaService, private audit:AuditService, private notify:NotificationService){}
  @Get() @Permissions("requests:read","requests:create")
  async list(@Query() q:any,@CurrentUser() u:JwtUser){
    const {skip,take,page,limit}=pagination(q); const where:any={};
    if(!isManager(u)&&!u.roles.includes("AGENT")) where.requesterId=u.sub;
    if(q.status) where.status=q.status; if(q.category) where.category=q.category;
    if(q.search) where.OR=[{title:{contains:q.search,mode:"insensitive"}},{description:{contains:q.search,mode:"insensitive"}}];
    const [data,total]=await Promise.all([this.db.serviceRequest.findMany({where,skip,take,orderBy:{createdAt:"desc"},include:srInclude}),this.db.serviceRequest.count({where})]);
    return paged(data,total,page,limit);
  }
  @Post() @Permissions("requests:create")
  async create(@Body() dto:CreateServiceRequestDto,@CurrentUser() u:JwtUser,@Req() req:any){
    const sr=await this.db.serviceRequest.create({data:{title:dto.title,description:dto.description,category:dto.category||"General",priority:(dto.priority||"MEDIUM") as any,requesterId:u.sub,approverId:dto.approverId,assigneeId:dto.assigneeId,teamId:dto.teamId,dueAt:dto.dueAt?new Date(dto.dueAt):null,status:dto.approverId?"PENDING_APPROVAL":"OPEN"},include:srInclude});
    if(dto.approverId){ await this.db.serviceRequestApproval.create({data:{serviceRequestId:sr.id,approverId:dto.approverId}}); await this.notify.create(dto.approverId,"SR_APPROVAL",`Approval needed: ${sr.title}`,"Service request awaiting approval","/service-requests"); }
    await this.audit.log(u.sub,"SERVICE_REQUEST_CREATED","ServiceRequest",sr.id,{title:sr.title},req); return sr;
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
    if(data.status==="FULFILLED") data.fulfilledAt=new Date();
    return this.db.serviceRequest.update({where:{id},data,include:srInclude});
  }
  @Post(":id/approve") @Permissions("requests:approve","requests:read")
  async approve(@Param("id") id:string,@Body() dto:ApproveDto,@CurrentUser() u:JwtUser,@Req() req:any){
    const sr=await this.db.serviceRequest.findUnique({where:{id}}); if(!sr) throw new NotFoundException();
    // Designated-approver rule: a manager who is not the designated approver cannot approve on their behalf (SUPER_ADMIN excepted).
    if(sr.approverId&&sr.approverId!==u.sub&&!isAdmin(u)) throw new ForbiddenException("Only the designated approver can decide this request");
    if(!sr.approverId&&!isManager(u)) throw new ForbiddenException("Only approver/manager");
    const status=dto.action==="reject"?"REJECTED":"APPROVED";
    const decided=await this.db.serviceRequestApproval.updateMany({where:{serviceRequestId:id,approverId:u.sub,status:"PENDING"},data:{status,comment:dto.comment,decidedAt:new Date()}});
    if(decided.count===0&&!isAdmin(u)) throw new ForbiddenException("No pending approval assigned to you for this request");
    const upd=await this.thispe(sr.id,status==="APPROVED"?"APPROVED":"REJECTED",dto);
    await this.notify.create(sr.requesterId,"SR_APPROVAL_DECISION",`Request ${status.toLowerCase()}: ${sr.title}`,dto.comment,"/service-requests");
    await this.audit.log(u.sub,"SERVICE_REQUEST_"+status,"ServiceRequest",id,{comment:dto.comment},req); return upd;
  }
  private async thispe(id:string,status:string,dto:any){ return this.db.serviceRequest.update({where:{id},data:{status:status as any},include:srInclude}); }
  @Delete(":id") @Permissions("requests:approve") async remove(@Param("id") id:string){ await this.db.serviceRequest.delete({where:{id}}); return {success:true}; }
}

@ApiTags("sla") @Controller("sla") class SlaController {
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
    const met=await this.db.incident.count({where:{resolutionDueAt:{not:null},resolvedAt:{lte:new Date()},deletedAt:null}});
    // met computed properly below via raw-friendly filter: resolved within due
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

@ApiTags("knowledge-base") @Controller("knowledge-base") class KbController {
  constructor(private db:PrismaService, private audit:AuditService){}
  @Get() @Permissions("kb:read")
  async list(@Query() q:any,@CurrentUser() u:JwtUser){
    const {skip,take,page,limit}=pagination(q); const where:any={};
    // Drafts are staff-only: includeDrafts from a plain employee must NOT leak drafts.
    const canSeeDrafts=isManager(u)||isAdmin(u)||u.permissions?.includes("kb:create")||u.permissions?.includes("kb:edit");
    where.status=(canSeeDrafts&&q.includeDrafts==="true")?{in:["PUBLISHED","DRAFT"]}:"PUBLISHED";
    if(q.categoryId) where.categoryId=q.categoryId;
    if(q.search) where.OR=[{title:{contains:q.search,mode:"insensitive"}},{body:{contains:q.search,mode:"insensitive"}},{summary:{contains:q.search,mode:"insensitive"}}];
    const [data,total]=await Promise.all([this.db.knowledgeArticle.findMany({where,skip,take,orderBy:{views:"desc"},include:{category:true,author:{select:{id:true,firstName:true,lastName:true}}}}),this.db.knowledgeArticle.count({where})]);
    return paged(data,total,page,limit);
  }
  @Get("search/fulltext") @Permissions("kb:read")
  async fulltext(@Query() q:any){
    if(!q.q) return [];
    try{
      return await this.db.$queryRaw`SELECT id,title,summary,views,"helpfulCount" FROM "KnowledgeArticle" WHERE status='PUBLISHED' AND to_tsvector('english', title||' '||body) @@ plainto_tsquery('english', ${q.q}) ORDER BY views DESC LIMIT 20`;
    }catch{ return this.list({search:q.q,limit:20},{} as any); }
  }
  @Get("categories") @Permissions("kb:read") async cats(){ return this.db.knowledgeCategory.findMany({include:{_count:{select:{articles:true}}}}); }
  @Post("categories") @Permissions("kb:create") async createCat(@Body() dto:CreateKbCategoryDto){ if(!dto.name?.trim()) throw new BadRequestException("name required"); return this.db.knowledgeCategory.create({data:{name:dto.name,description:dto.description}}); }
  @Get(":id") @Permissions("kb:read")
  async get(@Param("id") id:string,@CurrentUser() u:JwtUser){
    const a=await this.db.knowledgeArticle.findUnique({where:{id},include:{category:true,author:{select:{id:true,firstName:true,lastName:true}}}});
    if(!a) throw new NotFoundException();
    // Non-published articles: author, managers/admins, or kb:edit staff only (drafts must not leak to readers).
    if(a.status!=="PUBLISHED"&&a.authorId!==u.sub&&!isManager(u)&&!isAdmin(u)&&!u.permissions?.includes("kb:edit")) throw new ForbiddenException("Article not published");
    if(a.status==="PUBLISHED") await this.db.knowledgeArticle.update({where:{id},data:{views:{increment:1}}});
    const related=await this.db.knowledgeArticle.findMany({where:{status:"PUBLISHED",categoryId:a.categoryId,id:{not:id}},take:3});
    return {...a,related};
  }
  @Post() @Permissions("kb:create")
  async create(@Body() dto:CreateArticleDto,@CurrentUser() u:JwtUser,@Req() req:any){
    const a=await this.db.knowledgeArticle.create({data:{title:dto.title,body:dto.body,summary:dto.summary,categoryId:dto.categoryId||null,authorId:u.sub,status:(dto.status||"DRAFT") as any,tags:dto.tags||[],publishedAt:dto.status==="PUBLISHED"?new Date():null}});
    await this.audit.log(u.sub,"KB_CREATED","KnowledgeArticle",a.id,{title:a.title},req); return a;
  }
  @Patch(":id") @Permissions("kb:edit","kb:create")
  async update(@Param("id") id:string,@Body() dto:UpdateArticleDto,@CurrentUser() u:JwtUser){
    const data:any={}; for(const k of ["title","body","summary","categoryId","status","tags"]) if((dto as any)[k]!==undefined) data[k]=(dto as any)[k];
    if(dto.status==="PUBLISHED") data.publishedAt=new Date();
    return this.db.knowledgeArticle.update({where:{id},data});
  }
  @Post(":id/feedback") @Permissions("kb:read")
  async feedback(@Param("id") id:string,@Body() dto:KbFeedbackDto,@CurrentUser() u:JwtUser){
    const art=await this.db.knowledgeArticle.findUnique({where:{id}}); if(!art) throw new NotFoundException();
    if(art.status!=="PUBLISHED") throw new BadRequestException("Feedback only on published articles");
    const helpful=!!dto.helpful;
    const existing=await this.db.knowledgeFeedback.findUnique({where:{articleId_userId:{articleId:id,userId:u.sub}}});
    if(existing && existing.helpful===helpful) return {success:true,duplicate:true};
    if(existing){ await this.db.knowledgeFeedback.update({where:{id:existing.id},data:{helpful}});
      await this.db.knowledgeArticle.update({where:{id},data:helpful?{helpfulCount:{increment:1},unhelpfulCount:{decrement:1}}:{unhelpfulCount:{increment:1},helpfulCount:{decrement:1}}});
    } else { await this.db.knowledgeFeedback.create({data:{articleId:id,userId:u.sub,helpful}});
      await this.db.knowledgeArticle.update({where:{id},data:helpful?{helpfulCount:{increment:1}}:{unhelpfulCount:{increment:1}}}); }
    return {success:true};
  }
  @Delete(":id") @Permissions("kb:create") async remove(@Param("id") id:string){ await this.db.knowledgeArticle.update({where:{id},data:{status:"ARCHIVED"}}); return {success:true}; }
}

@Module({controllers:[SrController,SlaController,KbController]}) export class OpsModule {}
