import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";
import { ApproveDto, CreateChangeDto, UpdateChangeDto } from "../common/dtos";
import { ChangesService } from "./changes.service";

@ApiTags("changes") @Controller("changes") export class ChangesController {
  constructor(private changes: ChangesService) {}
  @Get() @Permissions("changes:read") list(@Query() q: any) { return this.changes.list(q); }
  @Post() @Permissions("changes:manage") create(@Body() dto: CreateChangeDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.changes.create(dto, u, req); }
  @Get(":id") @Permissions("changes:read") get(@Param("id") id: string) { return this.changes.get(id); }
  @Patch(":id") @Permissions("changes:manage") update(@Param("id") id: string, @Body() dto: UpdateChangeDto) { return this.changes.update(id, dto); }
  @Post(":id/approve") @Permissions("changes:approve", "changes:manage") approve(@Param("id") id: string, @Body() dto: ApproveDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.changes.approve(id, dto, u, req); }
  @Delete(":id") @Permissions("changes:manage") remove(@Param("id") id: string) { return this.changes.remove(id); }
}
