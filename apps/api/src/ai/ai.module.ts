import { Module, Controller, Get, Post, Patch, Body, Param, Query, NotFoundException } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma.service";
import { AiService } from "../common/ai.service";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";

@ApiTags("ai") @Controller("ai") class AiController {
  constructor(private db:PrismaService, private ai:AiService){}
  @Post("classify") @Permissions("ai:use")
  async classify(@Body() dto:any,@CurrentUser() u:JwtUser){ return this.ai.classify(dto.text||dto.description||"",u.sub,dto.incidentId); }
  @Post("recommendations") @Permissions("ai:use")
  async recs(@Body() dto:any,@CurrentUser() u:JwtUser){ return this.ai.recommendations(dto.text||dto.description||"",u.sub,dto.incidentId); }
  @Post("summarize") @Permissions("ai:use")
  async summarize(@Body() dto:any,@CurrentUser() u:JwtUser){
    let text=dto.text||"";
    if(dto.incidentId && !text){ const inc=await this.db.incident.findUnique({where:{id:dto.incidentId},include:{comments:true}}); text=inc?inc.title+". "+inc.description+" "+inc.comments.map(c=>c.body).join(" "):""; }
    const s=this.ai.summarize(text);
    if(dto.incidentId) await this.db.aIPrediction.create({data:{incidentId:dto.incidentId,userId:u.sub,type:"SUMMARY",inputText:text,output:s,provider:"heuristic-fallback"}});
    return s;
  }
  @Post("chat") @Permissions("ai:use") async chat(@Body() dto:any,@CurrentUser() u:JwtUser){ return this.ai.chat(u.sub,dto.message,dto.incidentId); }
  @Get("similar") @Permissions("ai:use") async similar(@Query() q:any){ return this.ai.similar(q.text||"",q.incidentId); }
  @Post("route") @Permissions("ai:use") async route(@Body() dto:any){ return this.ai.route(dto.text||dto.description||""); }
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
    return this.db.aIPrediction.findMany({where:{...(q.incidentId?{incidentId:q.incidentId}:{})},orderBy:{createdAt:"desc"},take:50,include:{incident:true}});
  }
  @Patch("predictions/:id/feedback") @Permissions("ai:use")
  async feedback(@Param("id") id:string,@Body() dto:any){
    const p=await this.db.aIPrediction.findUnique({where:{id}}); if(!p) throw new NotFoundException();
    return this.db.aIPrediction.update({where:{id},data:{status:dto.accept?"ACCEPTED":"REJECTED"}});
  }
  @Get("health") @Permissions("ai:use")
  async health(){
    try{ const r=await fetch((process.env.OLLAMA_URL||"http://localhost:11434")+"/api/tags"); return {ollama:r.ok,model:process.env.OLLAMA_MODEL||"qwen3.5:9b"}; }
    catch{ return {ollama:false,model:process.env.OLLAMA_MODEL||"qwen3.5:9b",fallback:"heuristic classifier active"}; }
  }
}
@Module({controllers:[AiController]}) export class AiModule {}
