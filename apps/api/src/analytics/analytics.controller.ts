import { Controller, Get, Post, Body, Query, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";
import { SnapshotDto } from "../common/dtos";
import { AnalyticsService } from "./analytics.service";

@ApiTags("analytics") @Controller() export class AnalyticsController {
  constructor(private analytics: AnalyticsService) {}
  @Get("analytics/overview") @Permissions("analytics:read", "incidents:read", "incidents:create")
  overview(@Query() q: any, @CurrentUser() u: JwtUser) { return this.analytics.overview(q, u); }
  @Get("analytics/performance") @Permissions("analytics:read") perf(@Query() q: any, @CurrentUser() u: JwtUser) { return this.analytics.performance(q, u); }
  @Get("service-scorecards") @Permissions("scorecards:read")
  scorecards(@Query() q: any, @CurrentUser() u: JwtUser) { return this.analytics.scorecards(q, u); }
  @Post("service-scorecards/snapshot") @Permissions("scorecards:read")
  snapshot(@Body() dto: SnapshotDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.analytics.snapshot(dto, u, req); }
  @Get("dashboard") @Permissions("analytics:read", "incidents:read", "incidents:create") dashboard(@Query() q: any, @CurrentUser() u: JwtUser) { return this.analytics.overview(q, u); }
}
