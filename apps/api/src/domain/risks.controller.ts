import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";
import { CreateRiskDto, UpdateRiskDto } from "../common/dtos";
import { RisksService } from "./risks.service";

/** HTTP routing only — risk business rules live in RisksService. */
@ApiTags("risks") @Controller("risks") export class RisksController {
  constructor(private risks: RisksService) {}
  @Get() @Permissions("risks:read")
  list(@Query() q: any) { return this.risks.list(q); }
  @Post() @Permissions("risks:manage")
  create(@Body() dto: CreateRiskDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.risks.create(dto, u, req); }
  @Get(":id") @Permissions("risks:read")
  get(@Param("id") id: string) { return this.risks.get(id); }
  @Patch(":id") @Permissions("risks:manage")
  update(@Param("id") id: string, @Body() dto: UpdateRiskDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.risks.update(id, dto, u, req); }
  @Delete(":id") @Permissions("risks:manage")
  remove(@Param("id") id: string, @CurrentUser() u: JwtUser, @Req() req: any) { return this.risks.remove(id, u, req); }
}
