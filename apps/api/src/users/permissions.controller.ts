import { Controller, Get, Post, Body, Query, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";
import { CreatePermissionDto } from "../common/dtos";
import { PermissionsService } from "./permissions.service";

@ApiTags("permissions") @Controller("permissions") export class PermsController {
  constructor(private permissions: PermissionsService) {}
  @Get() @Permissions("roles:read", "users:read", "roles:manage") list(@Query() q: any) { return this.permissions.list(q); }
  @Post() @Permissions("roles:manage") create(@Body() dto: CreatePermissionDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.permissions.create(dto, u, req); }
}
