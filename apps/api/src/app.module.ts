import { Module, Controller, Get, Req, Res, NotFoundException } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { CommonModule } from "./common/common.module";
import { JwtAuthGuard, PermissionsGuard, Public } from "./common/auth";
import { StepUpGuard } from "./common/step-up";
import { AuthModule } from "./auth/auth.module";
import { UsersModule } from "./users/users.module";
import { IncidentsModule } from "./incidents/incidents.module";
import { OpsModule } from "./ops/ops.module";
import { AiModule } from "./ai/ai.module";
import { MiscModule } from "./misc/misc.module";
import { AnalyticsModule } from "./analytics/analytics.module";
import { DomainModule } from "./domain/domain.module";
import { WorkflowsModule } from "./workflows/workflows.module";
import { PrismaService } from "./prisma.service";
import { metrics, metricsAuthorized } from "./common/metrics";

@Controller() class HealthController {
  constructor(private db:PrismaService){}
  private async dbUp(){ try{ await this.db.$queryRaw`SELECT 1`; return true; }catch{ return false; } }

  /** Backwards-compatible aggregate health (always 200, database reported as up/down). */
  @Public() @Get("health") async health(){
    const dbOk=await this.dbUp();
    return {status:"ok",database:dbOk?"up":"down",timestamp:new Date().toISOString(),uptime:process.uptime()};
  }
  /** Liveness: the process is running and can serve HTTP (no dependency checks). */
  @Public() @Get("health/live") live(){ return {status:"ok",uptime:process.uptime()}; }
  /** Readiness: dependencies (database) are usable; 503 when not, so a load balancer stops routing here. */
  @Public() @Get("health/ready") async ready(@Res({passthrough:true}) res:any){
    const dbOk=await this.dbUp();
    metrics.gauge("resolveiq_database_up","1 when the database answered the readiness probe",dbOk?1:0);
    if(!dbOk) res.status(503);
    return {status:dbOk?"ready":"not-ready",database:dbOk?"up":"down",timestamp:new Date().toISOString()};
  }
  /** Prometheus scrape endpoint (text exposition 0.0.4). Access rule in metricsAuthorized(). */
  @Public() @Get("metrics") async scrape(@Req() req:any,@Res() res:any){
    if(!metricsAuthorized({authorization:req.headers.authorization,token:req.query?.token},{metricsToken:process.env.METRICS_TOKEN,production:process.env.NODE_ENV==="production"})) throw new NotFoundException();
    const dbOk=await this.dbUp();
    metrics.gauge("resolveiq_database_up","1 when the database answered the readiness probe",dbOk?1:0);
    metrics.gauge("process_uptime_seconds","Process uptime in seconds",process.uptime());
    metrics.gauge("process_resident_memory_bytes","Resident memory size in bytes",process.memoryUsage().rss);
    metrics.gauge("nodejs_heap_used_bytes","V8 heap used in bytes",process.memoryUsage().heapUsed);
    res.type("text/plain; version=0.0.4").send(metrics.render());
  }
}
@Module({
  imports:[CommonModule,AuthModule,UsersModule,IncidentsModule,OpsModule,AiModule,MiscModule,AnalyticsModule,DomainModule,WorkflowsModule],
  controllers:[HealthController],
  providers:[{provide:APP_GUARD,useClass:JwtAuthGuard},{provide:APP_GUARD,useClass:PermissionsGuard},{provide:APP_GUARD,useClass:StepUpGuard}],
})
export class AppModule {}
