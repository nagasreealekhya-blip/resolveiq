import { Module, Controller, Get } from "@nestjs/common";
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
import { PrismaService } from "./prisma.service";

@Controller() class HealthController {
  constructor(private db:PrismaService){}
  @Public() @Get("health") async health(){
    let dbOk=false; try{ await this.db.$queryRaw`SELECT 1`; dbOk=true; }catch{}
    return {status:"ok",database:dbOk?"up":"down",timestamp:new Date().toISOString(),uptime:process.uptime()};
  }
}
@Module({
  imports:[CommonModule,AuthModule,UsersModule,IncidentsModule,OpsModule,AiModule,MiscModule,AnalyticsModule,DomainModule],
  controllers:[HealthController],
  providers:[{provide:APP_GUARD,useClass:JwtAuthGuard},{provide:APP_GUARD,useClass:PermissionsGuard},{provide:APP_GUARD,useClass:StepUpGuard}],
})
export class AppModule {}
