import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";
import { CreateProblemDto, UpdateProblemDto } from "../common/dtos";
import { ProblemsService } from "./problems.service";

@ApiTags("problems") @Controller("problems") export class ProblemsController {
  constructor(private problems: ProblemsService) {}
  @Get() @Permissions("problems:read") list(@Query() q: any) { return this.problems.list(q); }
  @Post() @Permissions("problems:manage") create(@Body() dto: CreateProblemDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.problems.create(dto, u, req); }
  @Get(":id") @Permissions("problems:read") get(@Param("id") id: string) { return this.problems.get(id); }
  @Patch(":id") @Permissions("problems:manage") update(@Param("id") id: string, @Body() dto: UpdateProblemDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.problems.update(id, dto, u, req); }
  @Delete(":id") @Permissions("problems:manage") remove(@Param("id") id: string, @CurrentUser() u: JwtUser, @Req() req: any) { return this.problems.remove(id, u, req); }
}
