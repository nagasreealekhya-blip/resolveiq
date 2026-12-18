import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";
import { CreateAssetDto, UpdateAssetDto } from "../common/dtos";
import { AssetsService } from "./assets.service";

/** HTTP routing only — asset business rules live in AssetsService. */
@ApiTags("assets") @Controller("assets") export class AssetsController {
  constructor(private assets: AssetsService) {}
  @Get() @Permissions("assets:read")
  list(@Query() q: any) { return this.assets.list(q); }
  @Post() @Permissions("assets:manage")
  create(@Body() dto: CreateAssetDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.assets.create(dto, u, req); }
  @Get(":id") @Permissions("assets:read")
  get(@Param("id") id: string) { return this.assets.get(id); }
  @Patch(":id") @Permissions("assets:manage")
  update(@Param("id") id: string, @Body() dto: UpdateAssetDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.assets.update(id, dto, u, req); }
  @Delete(":id") @Permissions("assets:manage")
  remove(@Param("id") id: string, @CurrentUser() u: JwtUser, @Req() req: any) { return this.assets.remove(id, u, req); }
}
