import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";
import { CreateHolidayDto, CreateSlaPolicyDto, UpdateHolidayDto, UpdateSlaPolicyDto } from "../common/dtos";
import { SlaService } from "./sla.service";

/** HTTP routing only — SLA rules live in SlaService. */
@ApiTags("sla") @Controller("sla") export class SlaController {
  constructor(private sla: SlaService) {}
  @Get("policies") @Permissions("sla:read", "incidents:read")
  policies(@Query() q: any) { return this.sla.policies(q); }
  @Post("policies") @Permissions("sla:manage")
  createPolicy(@Body() dto: CreateSlaPolicyDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.sla.createPolicy(dto, u, req); }
  @Patch("policies/:id") @Permissions("sla:manage")
  updatePolicy(@Param("id") id: string, @Body() dto: UpdateSlaPolicyDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.sla.updatePolicy(id, dto, u, req); }
  @Delete("policies/:id") @Permissions("sla:manage")
  deletePolicy(@Param("id") id: string, @CurrentUser() u: JwtUser, @Req() req: any) { return this.sla.deletePolicy(id, u, req); }
  @Get("breaches") @Permissions("sla:read", "analytics:read")
  breaches(@Query() q: any) { return this.sla.breaches(q); }
  @Get("compliance") @Permissions("sla:read", "analytics:read")
  compliance() { return this.sla.compliance(); }
  @Get("holidays") @Permissions("sla:read", "incidents:read")
  holidays(@Query() q: any) { return this.sla.holidays(q); }
  @Post("holidays") @Permissions("sla:manage")
  createHoliday(@Body() dto: CreateHolidayDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.sla.createHoliday(dto, u, req); }
  @Patch("holidays/:id") @Permissions("sla:manage")
  updateHoliday(@Param("id") id: string, @Body() dto: UpdateHolidayDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.sla.updateHoliday(id, dto, u, req); }
  @Delete("holidays/:id") @Permissions("sla:manage")
  deleteHoliday(@Param("id") id: string, @CurrentUser() u: JwtUser, @Req() req: any) { return this.sla.deleteHoliday(id, u, req); }
  @Post("recalculate/:incidentId") @Permissions("sla:manage", "incidents:update")
  recalc(@Param("incidentId") id: string, @CurrentUser() u: JwtUser, @Req() req: any) { return this.sla.recalc(id, u, req); }
}
