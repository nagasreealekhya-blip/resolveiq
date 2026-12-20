import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { CurrentUser, JwtUser, Permissions } from "../common/auth";
import { CreateWorkflowDto, UpdateWorkflowDto } from "../common/dtos";
import { WorkflowsService } from "./workflows.service";

/** HTTP routing only - rule validation and execution live in WorkflowsService. */
@ApiTags("workflows") @Controller("workflows") export class WorkflowsController {
  constructor(private workflows: WorkflowsService) {}
  @Get() @Permissions("workflows:read")
  list(@Query() q: any) { return this.workflows.listRules(q); }
  // Declared before ":id" so "runs" is never treated as an id.
  @Get("runs") @Permissions("workflows:read")
  runs(@Query() q: any) { return this.workflows.listRuns(q); }
  @Get(":id") @Permissions("workflows:read")
  get(@Param("id") id: string) { return this.workflows.getRule(id); }
  @Post() @Permissions("workflows:manage")
  create(@Body() dto: CreateWorkflowDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.workflows.createRule(dto, u, req); }
  @Patch(":id") @Permissions("workflows:manage")
  update(@Param("id") id: string, @Body() dto: UpdateWorkflowDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.workflows.updateRule(id, dto, u, req); }
  @Delete(":id") @Permissions("workflows:manage")
  remove(@Param("id") id: string, @CurrentUser() u: JwtUser, @Req() req: any) { return this.workflows.removeRule(id, u, req); }
}
