import { Module, Controller, Get, Post, Body, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma.service";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";
import { SnapshotDto } from "../common/dtos";

function range(q:any){ const days=parseInt(q.days||"30"); const from=q.from?new Date(q.from):new Date(Date.now()-days*864e5); const to=q.to?new Date(q.to):new Date(); return {from,to}; }
const avg=(xs:number[])=>xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null;

@ApiTags("analytics") @Controller() class AnalyticsController {
  constructor(private db:PrismaService){}
  @Get("analytics/overview") @Permissions("analytics:read","incidents:read","incidents:create")
  async overview(@Query() q:any,@CurrentUser() u:JwtUser){
    const {from,to}=range(q); const base:any={deletedAt:null,createdAt:{gte:from,lte:to},...(q.teamId?{teamId:q.teamId}:{}),...(q.priority?{priority:q.priority}:{}),...(q.status?{status:q.status}:{})};
    // Employees see only their own reported incidents on dashboard metrics
    if(u?.roles?.includes("EMPLOYEE") && !u.roles.includes("AGENT") && !u.roles.includes("MANAGER") && !u.roles.includes("SUPER_ADMIN")) base.reporterId=u.sub;
    const [total,open,critical,resolved,closed,all]=await Promise.all([
      this.db.incident.count({where:base}),
      this.db.incident.count({where:{...base,status:{in:["OPEN","ASSIGNED","IN_PROGRESS","PENDING","REOPENED"]}}}),
      this.db.incident.count({where:{...base,priority:"CRITICAL",status:{notIn:["RESOLVED","CLOSED"]}}}),
      this.db.incident.count({where:{...base,status:"RESOLVED"}}),
      this.db.incident.count({where:{...base,status:"CLOSED"}}),
      this.db.incident.findMany({where:base,select:{createdAt:true,resolvedAt:true,respondedAt:true,resolutionDueAt:true,status:true,priority:true,categoryId:true,assigneeId:true}}),
    ]);
    const done=all.filter(i=>i.resolvedAt);
    const respMins=done.filter(i=>i.respondedAt).map(i=>(i.respondedAt!.getTime()-i.createdAt.getTime())/60000);
    const resMins=done.map(i=>(i.resolvedAt!.getTime()-i.createdAt.getTime())/60000);
    const withDue=all.filter(i=>i.resolvedAt&&i.resolutionDueAt);
    const within=withDue.filter(i=>i.resolvedAt!<=i.resolutionDueAt!).length;
    const overdue=all.filter(i=>!i.resolvedAt&&i.resolutionDueAt&&i.resolutionDueAt<new Date()).length;
    const byPriority=await this.db.incident.groupBy({by:["priority"],where:base,_count:true});
    const byStatus=await this.db.incident.groupBy({by:["status"],where:base,_count:true});
    const byCategoryRaw=await this.db.incident.groupBy({by:["categoryId"],where:base,_count:true});
    const cats=await this.db.incidentCategory.findMany();
    const byCategory=byCategoryRaw.map(r=>({category:cats.find(c=>c.id===r.categoryId)?.name||"Uncategorized",count:r._count}));
    // daily trend
    const trend:Record<string,number>={}; all.forEach(i=>{ const d=i.createdAt.toISOString().slice(0,10); trend[d]=(trend[d]||0)+1; });
    const trendArr=Object.entries(trend).sort().map(([date,count])=>({date,count}));
    const agentWork=await this.db.user.findMany({where:{userRoles:{some:{role:{name:"AGENT"}}}},select:{id:true,firstName:true,lastName:true}});
    // Aggregated workload (2 groupBy queries instead of 2N counts)
    const [openByAgent,resByAgent]=await Promise.all([
      this.db.incident.groupBy({by:["assigneeId"],where:{deletedAt:null,status:{notIn:["RESOLVED","CLOSED"]},assigneeId:{not:null}},_count:true}),
      this.db.incident.groupBy({by:["assigneeId"],where:{status:{in:["RESOLVED","CLOSED"]},createdAt:{gte:from,lte:to},assigneeId:{not:null}},_count:true}),
    ]);
    const openMap=new Map(openByAgent.map(r=>[r.assigneeId,r._count])); const resMap=new Map(resByAgent.map(r=>[r.assigneeId,r._count]));
    const workload=agentWork.map(a=>({agent:`${a.firstName} ${a.lastName}`,agentId:a.id,assigned:openMap.get(a.id)||0,resolved:resMap.get(a.id)||0}));
    const teamWork=await this.db.team.findMany({select:{id:true,name:true,_count:{select:{incidents:true}}}});
    const recent=await this.db.incidentHistory.findMany({orderBy:{createdAt:"desc"},take:10,include:{actor:{select:{firstName:true,lastName:true}},incident:{select:{id:true,title:true}}}});
    return {
      total,open,critical,resolved,resolvedPlusClosed:resolved+closed,overdue,
      slaCompliance:withDue.length?+(within/withDue.length*100).toFixed(2):100,
      avgResponseMinutes:avg(respMins)?+avg(respMins)!.toFixed(1):null,
      avgResolutionMinutes:avg(resMins)?+avg(resMins)!.toFixed(1):null,
      byPriority,byStatus,byCategory,trend:trendArr,agentWorkload:workload,teamWorkload:teamWork,recentActivity:recent,
      definitions:{slaCompliance:"resolved incidents with resolvedAt <= resolutionDueAt ÷ resolved with deadline ×100",avgResponse:"respondedAt-createdAt for resolved incidents (minutes)",avgResolution:"resolvedAt-createdAt (minutes)"},
    };
  }
  @Get("analytics/performance") @Permissions("analytics:read") async perf(@Query() q:any){ return this.overview(q,{} as any); }
  @Get("service-scorecards") @Permissions("scorecards:read")
  async scorecards(@Query() q:any){
    const {from,to}=range(q);
    const agents=await this.db.user.findMany({where:{userRoles:{some:{role:{name:{in:["AGENT","MANAGER"]}}}}},select:{id:true,firstName:true,lastName:true,email:true}});
    const cards=await Promise.all(agents.map(async a=>{
      const inc=await this.db.incident.findMany({where:{assigneeId:a.id,createdAt:{gte:from,lte:to},deletedAt:null},select:{status:true,createdAt:true,resolvedAt:true,respondedAt:true,resolutionDueAt:true,reopenedCount:true}});
      const resolved=inc.filter(i=>i.resolvedAt);
      const withDue=resolved.filter(i=>i.resolutionDueAt);
      return {
        userId:a.id,name:`${a.firstName} ${a.lastName}`,email:a.email,
        ticketsResolved:resolved.length,total:inc.length,
        avgResponseMinutes:avg(resolved.filter(i=>i.respondedAt).map(i=>(i.respondedAt!.getTime()-i.createdAt.getTime())/60000)),
        avgResolutionMinutes:avg(resolved.map(i=>(i.resolvedAt!.getTime()-i.createdAt.getTime())/60000)),
        slaCompliance:withDue.length?withDue.filter(i=>i.resolvedAt!<=i.resolutionDueAt!).length/withDue.length*100:100,
        reopenedRate:inc.length?inc.reduce((s,i)=>s+i.reopenedCount,0)/inc.length:0,
        workload:inc.filter(i=>!["RESOLVED","CLOSED"].includes(i.status)).length,
        note:"Raw metrics shown; complexity/workload differences not normalized — use workload alongside averages.",
      };
    }));
    const saved=await this.db.serviceScorecard.findMany({orderBy:{createdAt:"desc"},take:20,include:{user:true,team:true}});
    return {cards,saved,period:{from,to}};
  }
  @Post("service-scorecards/snapshot") @Permissions("scorecards:read")
  async snapshot(@Body() dto:SnapshotDto,@CurrentUser() u:JwtUser){
    const s=await this.scorecards({days:dto.days||30});
    const created:any[]=[];
    for(const c of (s as any).cards) created.push(await this.db.serviceScorecard.create({data:{userId:c.userId,periodStart:new Date(Date.now()-30*864e5),periodEnd:new Date(),ticketsResolved:c.ticketsResolved,avgResponseMinutes:c.avgResponseMinutes,avgResolutionMinutes:c.avgResolutionMinutes,slaCompliance:c.slaCompliance,reopenedRate:c.reopenedRate,workload:c.workload,snapshot:c}}));
    return created;
  }
  @Get("dashboard") @Permissions("analytics:read","incidents:read","incidents:create") async dashboard(@Query() q:any,@CurrentUser() u:JwtUser){ return this.overview(q,u); }
}
@Module({controllers:[AnalyticsController]}) export class AnalyticsModule {}
