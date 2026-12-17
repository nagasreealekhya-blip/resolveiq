import { Module, Controller, Get, Post, Patch, Put, Delete, Body, Param, Query, Req, Res, UploadedFile, UseInterceptors, BadRequestException, NotFoundException, ForbiddenException } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiTags } from "@nestjs/swagger";
import * as fs from "fs"; import * as path from "path"; import * as crypto from "crypto";
import { PrismaService } from "../prisma.service";
import { Permissions, CurrentUser, JwtUser, isAdmin, isManager, isAgent } from "../common/auth";
import { pagination, paged, TRANSITIONS, slaDeadlines, AuditService, NotificationService, upcomingHolidayKeys } from "../common/helpers";
import { AssignIncidentDto, CommentDto, CreateCategoryDto, CreateIncidentDto, CreatePriorityDto, StatusIncidentDto, UpdateCategoryDto, UpdateIncidentDto, UpdatePriorityDto } from "../common/dtos";

const incInclude={category:true,reporter:{select:{id:true,firstName:true,lastName:true,email:true}},assignee:{select:{id:true,firstName:true,lastName:true,email:true}},team:true,problem:true,slaPolicy:true,comments:{include:{author:{select:{id:true,firstName:true,lastName:true}}}} ,attachments:true,_count:{select:{comments:true,attachments:true}}};
// Slimmer include for list endpoints (detail uses incInclude): avoids loading every comment/attachment per row.
const incListInclude={category:true,reporter:{select:{id:true,firstName:true,lastName:true,email:true}},assignee:{select:{id:true,firstName:true,lastName:true,email:true}},team:true,problem:true,slaPolicy:true,_count:{select:{comments:true,attachments:true}}};
async function assertAccess(db:PrismaService,u:JwtUser,id:string){
  const inc=await db.incident.findFirst({where:{id,deletedAt:null}}); if(!inc) throw new NotFoundException("Incident not found");
  if(isAdmin(u)||isManager(u)) return inc;
  if(inc.reporterId===u.sub) return inc;
  if(u.roles.includes("AGENT") && (inc.assigneeId===u.sub || !inc.assigneeId || inc.teamId)) return inc;
  if(u.roles.includes("AGENT") && inc.assigneeId===u.sub) return inc;
  if(u.permissions.includes("incidents:read") && u.roles.includes("AGENT")) return inc;
  throw new ForbiddenException("No access to this incident");
}
async function history(db:PrismaService,incidentId:string,actorId:string,action:string,field?:string,oldV?:string,newV?:string){
  return db.incidentHistory.create({data:{incidentId,actorId,action,field,oldValue:oldV,newValue:newV}});
}
const PRIORITIES=["CRITICAL","HIGH","MEDIUM","LOW"]; const STATUSES=["OPEN","ASSIGNED","IN_PROGRESS","PENDING","RESOLVED","CLOSED","REOPENED"];
const SORT_FIELDS=["createdAt","updatedAt","title","priority","status","resolutionDueAt","responseDueAt"];
/** Internal notes are staff-only: reporters/employees never receive them in API payloads (frontend also filters). */
function scrubInternalComments<T extends {comments?:any[]}>(inc:T,u:JwtUser):T{
  if(inc?.comments&&!isAgent(u)) inc.comments=inc.comments.filter((c:any)=>!c.isInternal);
  return inc;
}
function enumOr400(field:string,value:any,allowed:string[]){ if(value!==undefined&&value!==null&&value!==""&&!allowed.includes(value)) throw new BadRequestException(`Invalid ${field}: ${value}. Allowed: ${allowed.join(", ")}`); }
async function findPolicy(db:PrismaService,priority:string,categoryId?:string){
  return db.sLAPolicy.findFirst({where:{isActive:true,priority:priority as any,categoryId:categoryId||undefined}})
    || db.sLAPolicy.findFirst({where:{isActive:true,priority:priority as any}})
    || db.sLAPolicy.findFirst({where:{isActive:true,priority:null}});
}

@ApiTags("incidents") @Controller("incidents") class IncidentsController {
  constructor(private db:PrismaService, private audit:AuditService, private notify:NotificationService){}
  @Get() @Permissions("incidents:read")
  async list(@Query() q:any,@CurrentUser() u:JwtUser){
    const {skip,take,page,limit}=pagination(q); const where:any={deletedAt:null};
    if(!isManager(u) && !u.roles.includes("AGENT")) where.reporterId=u.sub;
    else if(u.roles.includes("AGENT") && !isManager(u) && q.mine==="true") where.assigneeId=u.sub;
    enumOr400("status",q.status,STATUSES); enumOr400("priority",q.priority,PRIORITIES);
    if(q.status) where.status=q.status; if(q.priority) where.priority=q.priority;
    if(q.categoryId) where.categoryId=q.categoryId; if(q.assigneeId) where.assigneeId=q.assigneeId; if(q.teamId) where.teamId=q.teamId;
    if(q.search) where.OR=[{title:{contains:q.search,mode:"insensitive"}},{description:{contains:q.search,mode:"insensitive"}}];
    if(q.overdue==="true") where.resolutionDueAt={lt:new Date()};
    if(q.dateFrom||q.dateTo) where.createdAt={...(q.dateFrom?{gte:new Date(q.dateFrom)}:{}),...(q.dateTo?{lte:new Date(q.dateTo)}:{})};
    const order:any={}; const rawSort=(q.sort||"-createdAt").replace("-",""); const s=SORT_FIELDS.includes(rawSort)?rawSort:"createdAt"; order[s]=q.sort?.startsWith("-")||!q.sort?"desc":"asc";
    const [data,total]=await Promise.all([this.db.incident.findMany({where,skip,take,orderBy:order,include:incListInclude}),this.db.incident.count({where})]);
    return paged(data,total,page,limit);
  }
  @Post() @Permissions("incidents:create")
  async create(@Body() dto:CreateIncidentDto,@CurrentUser() u:JwtUser,@Req() req:any){
    if(!dto.title?.trim()) throw new BadRequestException("title required");
    if(!dto.description?.trim()) throw new BadRequestException("description required");
    enumOr400("priority",dto.priority,PRIORITIES); enumOr400("urgency",dto.urgency,PRIORITIES); enumOr400("impact",dto.impact,PRIORITIES);
    if(dto.categoryId&&!(await this.db.incidentCategory.findUnique({where:{id:dto.categoryId}}))) throw new BadRequestException("categoryId does not exist");
    if(dto.teamId&&!(await this.db.team.findUnique({where:{id:dto.teamId}}))) throw new BadRequestException("teamId does not exist");
    if(dto.assigneeId&&!(await this.db.user.findFirst({where:{id:dto.assigneeId,deletedAt:null}}))) throw new BadRequestException("assigneeId does not exist");
    const policy=await findPolicy(this.db,dto.priority||"MEDIUM",dto.categoryId);
    const now=new Date(); const due=slaDeadlines(policy,now,await upcomingHolidayKeys(this.db,now));
    const inc=await this.db.incident.create({data:{title:dto.title,description:dto.description,categoryId:dto.categoryId,priority:(dto.priority||"MEDIUM") as any,urgency:(dto.urgency||dto.priority||"MEDIUM") as any,impact:(dto.impact||dto.priority||"MEDIUM") as any,reporterId:u.sub,assigneeId:dto.assigneeId,teamId:dto.teamId,slaPolicyId:policy?.id,...due},include:incInclude});
    await history(this.db,inc.id,u.sub,"CREATED");
    if(dto.assigneeId){ await history(this.db,inc.id,u.sub,"ASSIGNED","assigneeId","",dto.assigneeId); await this.notify.create(dto.assigneeId,"INCIDENT_ASSIGNED",`Assigned: ${inc.title}`,"You were assigned an incident","/incidents/"+inc.id); }
    await this.audit.log(u.sub,"INCIDENT_CREATED","Incident",inc.id,{title:dto.title},req);
    return inc;
  }
  @Get("related/:id") @Permissions("incidents:read")
  async related(@Param("id") id:string,@CurrentUser() u:JwtUser){
    const inc=await assertAccess(this.db,u,id);
    const rows=await this.db.incident.findMany({where:{deletedAt:null,id:{not:id},OR:[{categoryId:inc.categoryId},{title:{contains:inc.title.split(" ")[0],mode:"insensitive"}}]},take:5,include:incInclude});
    return rows.map(r=>scrubInternalComments(r,u));
  }
  @Get(":id") @Permissions("incidents:read")
  async get(@Param("id") id:string,@CurrentUser() u:JwtUser){
    if(id==="related") throw new NotFoundException();
    await assertAccess(this.db,u,id); // single access rule shared by detail/update/assign/comments/downloads
    const inc=await this.db.incident.findFirst({where:{id,deletedAt:null},include:{...incInclude,history:{include:{actor:{select:{id:true,firstName:true,lastName:true}}},orderBy:{createdAt:"desc"}},aiPredictions:{orderBy:{createdAt:"desc"},take:5}}});
    if(!inc) throw new NotFoundException("Incident not found");
    return scrubInternalComments(inc,u);
  }
  @Patch(":id") @Permissions("incidents:update")
  async update(@Param("id") id:string,@Body() dto:UpdateIncidentDto,@CurrentUser() u:JwtUser,@Req() req:any){
    const inc=await assertAccess(this.db,u,id);
    if(!isManager(u)&&inc.assigneeId!==u.sub&&inc.reporterId!==u.sub) throw new ForbiddenException();
    const allowed=["title","description","categoryId","priority","urgency","impact","teamId","problemId"];
    enumOr400("priority",dto.priority,PRIORITIES); enumOr400("urgency",dto.urgency,PRIORITIES); enumOr400("impact",dto.impact,PRIORITIES);
    const data:any={}; for(const k of allowed) if((dto as any)[k]!==undefined) data[k]=(dto as any)[k];
    const upd=await this.db.incident.update({where:{id},data,include:incInclude});
    for(const k of Object.keys(data)) if(String((inc as any)[k])!==String(data[k])) await history(this.db,id,u.sub,"UPDATED",k,String((inc as any)[k]??""),String(data[k]));
    await this.audit.log(u.sub,"INCIDENT_UPDATED","Incident",id,data,req); return scrubInternalComments(upd,u);
  }
  @Patch(":id/assign") @Permissions("incidents:assign","incidents:update")
  async assign(@Param("id") id:string,@Body() dto:AssignIncidentDto,@CurrentUser() u:JwtUser,@Req() req:any){
    const inc=await assertAccess(this.db,u,id);
    const upd=await this.db.incident.update({where:{id},data:{assigneeId:dto.assigneeId,teamId:dto.teamId||inc.teamId,status:inc.status==="OPEN"?"ASSIGNED":inc.status},include:incInclude});
    await history(this.db,id,u.sub,"ASSIGNED","assigneeId",inc.assigneeId||"",dto.assigneeId||"");
    if(dto.assigneeId) await this.notify.create(dto.assigneeId,"INCIDENT_ASSIGNED",`Assigned: ${inc.title}`,"You were assigned an incident","/incidents/"+id);
    await this.audit.log(u.sub,"INCIDENT_ASSIGNED","Incident",id,{assigneeId:dto.assigneeId},req); return scrubInternalComments(upd,u);
  }
  @Patch(":id/status") @Permissions("incidents:update")
  async setStatus(@Param("id") id:string,@Body() dto:StatusIncidentDto,@CurrentUser() u:JwtUser,@Req() req:any){
    const inc=await assertAccess(this.db,u,id);
    const allowed=TRANSITIONS[inc.status]||[];
    if(!allowed.includes(dto.status)) throw new BadRequestException(`Transition ${inc.status} -> ${dto.status} not allowed. Allowed: ${allowed.join(", ")}`);
    const data:any={status:dto.status};
    if(dto.status==="RESOLVED"||dto.status==="CLOSED"){ data.resolvedAt=inc.resolvedAt||new Date(); if(dto.status==="CLOSED") data.closedAt=new Date(); }
    if(dto.status==="REOPENED"){ data.reopenedCount={increment:1}; data.resolvedAt=null; data.closedAt=null; }
    if(dto.status==="IN_PROGRESS"&&!inc.respondedAt) data.respondedAt=new Date();
    const upd=await this.db.incident.update({where:{id},data,include:incInclude});
    await history(this.db,id,u.sub,"STATUS_CHANGED","status",inc.status,dto.status);
    const targets=[inc.reporterId,inc.assigneeId].filter(x=>x&&x!==u.sub);
    for(const t of [...new Set(targets)]) await this.notify.create(t!,"INCIDENT_STATUS",`${inc.title} → ${dto.status}`,"Status changed","/incidents/"+id);
    await this.audit.log(u.sub,"INCIDENT_STATUS_CHANGED","Incident",id,{from:inc.status,to:dto.status},req); return scrubInternalComments(upd,u);
  }
  @Post(":id/escalate") @Permissions("incidents:update","incidents:assign")
  async escalate(@Param("id") id:string,@CurrentUser() u:JwtUser){
    const inc=await assertAccess(this.db,u,id);
    const order=["LOW","MEDIUM","HIGH","CRITICAL"]; const idx=order.indexOf(inc.priority);
    const next=order[Math.min(3,idx+1)];
    const upd=await this.db.incident.update({where:{id},data:{priority:next as any},include:incInclude});
    await history(this.db,id,u.sub,"ESCALATED","priority",inc.priority,next); return scrubInternalComments(upd,u);
  }
  @Post(":id/comments") @Permissions("incidents:comment","incidents:update")
  async comment(@Param("id") id:string,@Body() dto:CommentDto,@CurrentUser() u:JwtUser){
    const inc=await assertAccess(this.db,u,id);
    if(!dto.body?.trim()) throw new BadRequestException("body required");
    if(dto.isInternal && !isAgent(u)) throw new ForbiddenException("Internal notes require agent role");
    const c=await this.db.incidentComment.create({data:{incidentId:id,authorId:u.sub,body:dto.body,isInternal:!!dto.isInternal},include:{author:{select:{id:true,firstName:true,lastName:true}}}});
    await history(this.db,id,u.sub,dto.isInternal?"INTERNAL_NOTE":"COMMENT");
    const other=inc.assigneeId===u.sub?inc.reporterId:inc.assigneeId;
    if(other) await this.notify.create(other,"INCIDENT_COMMENT",`Comment on ${inc.title}`,dto.body?.slice(0,120),"/incidents/"+id);
    return c;
  }
  @Get(":id/history") @Permissions("incidents:read")
  async getHistory(@Param("id") id:string,@CurrentUser() u:JwtUser){ await assertAccess(this.db,u,id); return this.db.incidentHistory.findMany({where:{incidentId:id},include:{actor:{select:{id:true,firstName:true,lastName:true}}},orderBy:{createdAt:"desc"}}); }
  @Post(":id/attachments") @Permissions("incidents:update","incidents:create")
  @UseInterceptors(FileInterceptor("file",{limits:{fileSize:10*1024*1024}}))
  async upload(@Param("id") id:string,@UploadedFile() file:any,@CurrentUser() u:JwtUser){
    await assertAccess(this.db,u,id);
    if(!file) throw new BadRequestException("file required");
    const allowed=["image/png","image/jpeg","image/gif","application/pdf","text/plain","application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document","text/csv","application/x-zip-compressed"];
    if(!allowed.includes(file.mimetype)) throw new BadRequestException("File type not allowed");
    const ext=path.extname(file.originalname).toLowerCase();
    const extOk:Record<string,string[]>={ "image/png":[".png"],"image/jpeg":[".jpg",".jpeg"],"image/gif":[".gif"],"application/pdf":[".pdf"],"text/plain":[".txt"],"text/csv":[".csv"],"application/msword":[".doc"],"application/vnd.openxmlformats-officedocument.wordprocessingml.document":[".docx"],"application/x-zip-compressed":[".zip"] };
    if(extOk[file.mimetype] && !extOk[file.mimetype].includes(ext)) throw new BadRequestException("File extension does not match content type");
    const dir=path.resolve(process.env.UPLOAD_DIR||"storage/uploads", process.cwd().includes("apps")?"":"apps/api"); 
    const uploadRoot=path.resolve(__dirname,"../../../storage/uploads"); fs.mkdirSync(uploadRoot,{recursive:true});
    const stored=crypto.randomBytes(16).toString("hex")+"-"+file.originalname.replace(/[^\w.\-]/g,"_");
    fs.writeFileSync(path.join(uploadRoot,stored),file.buffer);
    return this.db.incidentAttachment.create({data:{incidentId:id,uploadedById:u.sub,fileName:file.originalname,storedName:stored,mimeType:file.mimetype,sizeBytes:file.size}});
  }
  @Get(":id/attachments/:attId/download") @Permissions("incidents:read","incidents:update")
  async download(@Param("id") id:string,@Param("attId") attId:string,@CurrentUser() u:JwtUser,@Res() res:any){
    await assertAccess(this.db,u,id);
    const att=await this.db.incidentAttachment.findFirst({where:{id:attId,incidentId:id}}); if(!att) throw new NotFoundException();
    const p=path.resolve(__dirname,"../../../storage/uploads",att.storedName);
    if(!fs.existsSync(p)) throw new NotFoundException("File missing on disk");
    res.download(p,att.fileName);
  }
  @Delete(":id") @Permissions("incidents:delete")
  async remove(@Param("id") id:string,@CurrentUser() u:JwtUser,@Req() req:any){
    await assertAccess(this.db,u,id);
    await this.db.incident.update({where:{id},data:{deletedAt:new Date()}});
    await this.audit.log(u.sub,"INCIDENT_DELETED","Incident",id,null,req); return {success:true};
  }
}

@ApiTags("categories") @Controller("categories") class CategoriesController {
  constructor(private db:PrismaService){}
  @Get() @Permissions("incidents:read","categories:manage") async list(){ return this.db.incidentCategory.findMany({orderBy:{name:"asc"},include:{_count:{select:{incidents:true}}}}); }
  @Post() @Permissions("categories:manage") async create(@Body() dto:CreateCategoryDto){ if(!dto.name?.trim()) throw new BadRequestException("name required"); return this.db.incidentCategory.create({data:{name:dto.name,description:dto.description,color:dto.color}}); }
  @Patch(":id") @Permissions("categories:manage") async update(@Param("id") id:string,@Body() dto:UpdateCategoryDto){ const d:any={}; for(const k of ["name","description","color"]) if((dto as any)[k]!==undefined) d[k]=(dto as any)[k]; return this.db.incidentCategory.update({where:{id},data:d}); }
  @Delete(":id") @Permissions("categories:manage") async remove(@Param("id") id:string){ await this.db.incidentCategory.delete({where:{id}}); return {success:true}; }
}
@ApiTags("priorities") @Controller("priorities") class PrioritiesController {
  constructor(private db:PrismaService){}
  @Get() @Permissions("incidents:read","categories:manage") async list(){ return this.db.incidentPriority.findMany({orderBy:{level:"asc"}}); }
  @Post() @Permissions("categories:manage") async create(@Body() dto:CreatePriorityDto){ if(!dto.name?.trim()||dto.level===undefined) throw new BadRequestException("name and level required"); return this.db.incidentPriority.create({data:{name:dto.name,level:+dto.level,responseMinutes:dto.responseMinutes!=null?+dto.responseMinutes:null,resolutionMinutes:dto.resolutionMinutes!=null?+dto.resolutionMinutes:null}}); }
  @Patch(":id") @Permissions("categories:manage") async update(@Param("id") id:string,@Body() dto:UpdatePriorityDto){ const d:any={}; for(const k of ["name","level","responseMinutes","resolutionMinutes"]) if((dto as any)[k]!==undefined) d[k]=typeof (dto as any)[k]==="string"&&k!=="name"?+(dto as any)[k]:(dto as any)[k]; return this.db.incidentPriority.update({where:{id},data:d}); }
  @Delete(":id") @Permissions("categories:manage") async remove(@Param("id") id:string){ await this.db.incidentPriority.delete({where:{id}}); return {success:true}; }
}
@Module({controllers:[IncidentsController,CategoriesController,PrioritiesController]}) export class IncidentsModule {}
