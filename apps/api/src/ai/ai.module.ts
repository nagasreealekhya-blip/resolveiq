import { Module, Controller, Get, Post, Patch, Body, Param, Query, NotFoundException, ForbiddenException } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma.service";
import { AiService } from "../common/ai.service";
import { Permissions, CurrentUser, JwtUser, isAdmin, isManager, isAgent } from "../common/auth";
import { AiFeedbackDto, AiTextDto } from "../common/dtos";

/** AI endpoints that reference an incident must enforce the same access as the incident itself (no summarising strangers' tickets). */
async function assertIncidentAccess(db: PrismaService, u: JwtUser, incidentId?: string) {
  if (!incidentId) return;
  const inc = await db.incident.findFirst({ where: { id: incidentId, deletedAt: null } });
  if (!inc) throw new NotFoundException("Incident not found");
  if (isAdmin(u) || isManager(u) || isAgent(u) || inc.reporterId === u.sub || inc.assigneeId === u.sub) return;
  throw new ForbiddenException("No access to this incident");
}

@ApiTags("ai") @Controller("ai") class AiController {
  constructor(private db:PrismaService, private ai:AiService){}
  @Post("classify") @Permissions("ai:use")
  async classify(@Body() dto:AiTextDto,@CurrentUser() u:JwtUser){ await assertIncidentAccess(this.db,u,dto.incidentId); return this.ai.classify(dto.text||dto.description||"",u.sub,dto.incidentId); }
  @Post("recommendations") @Permissions("ai:use")
  async recs(@Body() dto:AiTextDto,@CurrentUser() u:JwtUser){ await assertIncidentAccess(this.db,u,dto.incidentId); return this.ai.recommendations(dto.text||dto.description||"",u.sub,dto.incidentId); }
  @Post("summarize") @Permissions("ai:use")
  async summarize(@Body() dto:AiTextDto,@CurrentUser() u:JwtUser){
    await assertIncidentAccess(this.db,u,dto.incidentId);
    let text=dto.text||"";
    if(dto.incidentId && !text){ const inc=await this.db.incident.findUnique({where:{id:dto.incidentId},include:{comments:true}}); text=inc?inc.title+". "+inc.description+" "+inc.comments.map(c=>c.body).join(" "):""; }
    const s=this.ai.summarize(text);
    if(dto.incidentId) await this.db.aIPrediction.create({data:{incidentId:dto.incidentId,userId:u.sub,type:"SUMMARY",inputText:text,output:s,provider:"heuristic-fallback"}});
    return s;
  }
  @Post("chat") @Permissions("ai:use") async chat(@Body() dto:AiTextDto,@CurrentUser() u:JwtUser){ await assertIncidentAccess(this.db,u,dto.incidentId); return this.ai.chat(u.sub,dto.message||"",dto.incidentId); }
  @Get("similar") @Permissions("ai:use") async similar(@Query() q:any,@CurrentUser() u:JwtUser){ await assertIncidentAccess(this.db,u,q.incidentId); return this.ai.similar(q.text||"",q.incidentId); }
  @Post("route") @Permissions("ai:use") async route(@Body() dto:AiTextDto){ return this.ai.route(dto.text||dto.description||""); }
  @Get("trends") @Permissions("ai:use","analytics:read")
  async trends(){
    const since=new Date(Date.now()-30*864e5);
    const recent=await this.db.incident.count({where:{createdAt:{gte:since},deletedAt:null}});
    const prev=await this.db.incident.count({where:{createdAt:{gte:new Date(since.getTime()-30*864e5),lt:since},deletedAt:null}});
    const byCat=await this.db.incident.groupBy({by:["categoryId"],where:{createdAt:{gte:since}},_count:true});
    return {last30Days:recent,previous30Days:prev,change:prev?+(((recent-prev)/prev)*100).toFixed(1):null,byCategory:byCat,
      summary:`Incidents ${recent} in last 30d vs ${prev} prior (${prev?(((recent-prev)/prev)*100).toFixed(1)+"%": "n/a"}). Review top categories in dashboard.`,aiGenerated:true};
  }
  @Get("predictions") @Permissions("ai:use")
  async preds(@Query() q:any,@CurrentUser() u:JwtUser){
    await assertIncidentAccess(this.db,u,q.incidentId);
    const staff=isAdmin(u)||isManager(u)||isAgent(u);
    const where:any={...(q.incidentId?{incidentId:q.incidentId}:{})};
    if(!staff&&!q.incidentId) where.userId=u.sub; // non-staff only see their own prediction history
    return this.db.aIPrediction.findMany({where,orderBy:{createdAt:"desc"},take:50,include:{incident:true}});
  }
  @Patch("predictions/:id/feedback") @Permissions("ai:use")
  async feedback(@Param("id") id:string,@Body() dto:AiFeedbackDto,@CurrentUser() u:JwtUser){
    const p=await this.db.aIPrediction.findUnique({where:{id}}); if(!p) throw new NotFoundException();
    if(p.userId&&p.userId!==u.sub&&!isAdmin(u)&&!isManager(u)) throw new ForbiddenException("Only the prediction owner can set feedback");
    return this.db.aIPrediction.update({where:{id},data:{status:dto.accept?"ACCEPTED":"REJECTED"}});
  }
  /**
   * Predictive incident risk (deterministic, explainable scoring over real SLA/priority/history signals —
   * labeled as such, not an ML claim). Ranks open incidents most likely to breach or bounce.
   */
  @Get("risk") @Permissions("ai:use","analytics:read")
  async risk(@CurrentUser() u:JwtUser){
    const staff=!u.roles?.includes("EMPLOYEE")||isAgent(u)||isManager(u)||isAdmin(u);
    const where:any={deletedAt:null,status:{notIn:["RESOLVED","CLOSED"]},...(staff?{}:{reporterId:u.sub})};
    const rows=await this.db.incident.findMany({where,select:{id:true,title:true,priority:true,status:true,createdAt:true,resolutionDueAt:true,reopenedCount:true,assigneeId:true},take:500});
    const now=Date.now();
    const scored=rows.map(i=>{
      let s=0; const reasons:string[]=[];
      const pw={CRITICAL:40,HIGH:25,MEDIUM:12,LOW:5} as any; s+=pw[i.priority]||5; reasons.push(`${i.priority} priority`);
      if(i.resolutionDueAt&&i.resolutionDueAt.getTime()<now){ s+=30; reasons.push("SLA resolution overdue"); }
      else if(i.resolutionDueAt&&i.resolutionDueAt.getTime()-now<864e5){ s+=10; reasons.push("SLA due within 24h"); }
      if(i.reopenedCount>0){ const b=Math.min(24,i.reopenedCount*8); s+=b; reasons.push(`reopened ${i.reopenedCount}x`); }
      if(!i.assigneeId){ s+=10; reasons.push("unassigned"); }
      const ageDays=(now-i.createdAt.getTime())/864e5; if(ageDays>7){ s+=5; reasons.push(`open ${Math.floor(ageDays)}d`); }
      return {...i,score:s,reasons,level:s>=60?"CRITICAL":s>=40?"HIGH":s>=20?"MEDIUM":"LOW"};
    }).sort((a,b)=>b.score-a.score).slice(0,20);
    return {method:"deterministic-signal-scoring",disclaimer:"Explainable heuristic risk ranking over SLA/priority/history signals — not a trained ML model. Review reasons before acting.",incidents:scored};
  }
  @Get("health") @Permissions("ai:use")
  async health(){
    try{ const r=await fetch((process.env.OLLAMA_URL||"http://localhost:11434")+"/api/tags"); return {ollama:r.ok,model:process.env.OLLAMA_MODEL||"qwen3.5:9b"}; }
    catch{ return {ollama:false,model:process.env.OLLAMA_MODEL||"qwen3.5:9b",fallback:"heuristic classifier active"}; }
  }
}
@Module({controllers:[AiController]}) export class AiModule {}
