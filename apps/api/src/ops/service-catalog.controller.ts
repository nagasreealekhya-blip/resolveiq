import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";
import { CreateCatalogItemDto, UpdateCatalogItemDto } from "../common/dtos";
import { ServiceCatalogService } from "./service-catalog.service";

/** Service catalog HTTP surface; the rules live in ServiceCatalogService. */
@ApiTags("service-catalog") @Controller("service-catalog") export class ServiceCatalogController {
  constructor(private catalog: ServiceCatalogService) {}

  @Get() @Permissions("catalog:read", "catalog:manage")
  list(@Query() q: any, @CurrentUser() u: JwtUser) { return this.catalog.list(q, u); }

  @Get(":id") @Permissions("catalog:read", "catalog:manage")
  get(@Param("id") id: string) { return this.catalog.get(id); }

  @Post() @Permissions("catalog:manage")
  create(@Body() dto: CreateCatalogItemDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.catalog.create(dto, u, req); }

  @Patch(":id") @Permissions("catalog:manage")
  update(@Param("id") id: string, @Body() dto: UpdateCatalogItemDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.catalog.update(id, dto, u, req); }

  @Delete(":id") @Permissions("catalog:manage")
  remove(@Param("id") id: string, @CurrentUser() u: JwtUser, @Req() req: any) { return this.catalog.remove(id, u, req); }
}
