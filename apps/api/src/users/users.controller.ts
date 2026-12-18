import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";
import { CreateUserDto, UpdateUserDto } from "../common/dtos";
import { RequireStepUp } from "../common/step-up";
import { UsersService } from "./users.service";

/** HTTP routing only — user-administration rules live in UsersService. */
@ApiTags("users") @Controller("users") export class UsersController {
  constructor(private users: UsersService) {}
  @Get() @Permissions("users:read")
  list(@Query() q: any) { return this.users.list(q); }
  @Get(":id") @Permissions("users:read")
  get(@Param("id") id: string) { return this.users.get(id); }
  @Post() @Permissions("users:manage")
  create(@Body() dto: CreateUserDto, @CurrentUser() actor: JwtUser, @Req() req: any) { return this.users.create(dto, actor, req); }
  @Patch(":id") @Permissions("users:manage")
  update(@Param("id") id: string, @Body() dto: UpdateUserDto, @CurrentUser() actor: JwtUser, @Req() req: any) { return this.users.update(id, dto, actor, req); }
  @Delete(":id") @Permissions("users:manage")
  remove(@Param("id") id: string, @CurrentUser() actor: JwtUser, @Req() req: any) { return this.users.remove(id, actor, req); }
  @Post(":id/mfa/reset") @Permissions("users:manage") @RequireStepUp()
  resetMfa(@Param("id") id: string, @CurrentUser() actor: JwtUser, @Req() req: any) { return this.users.resetMfa(id, actor, req); }
}
