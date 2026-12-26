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
import { ReleasesModule } from "./releases/releases.module";

@Module({
  imports: [
    CommonModule,
    AuthModule,
    UsersModule,
    IncidentsModule,
    OpsModule,
    AiModule,
    MiscModule,
    AnalyticsModule,
    DomainModule,
    WorkflowsModule,
    ReleasesModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_GUARD, useClass: StepUpGuard },
    PrismaService,
  ],
})
export class AppModule {}