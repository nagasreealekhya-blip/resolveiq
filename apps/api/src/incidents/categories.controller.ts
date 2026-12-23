import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";
import { CreateCategoryDto, UpdateCategoryDto } from "../common/dtos";
import { CategoriesService } from "./categories.service";

@ApiTags("categories") @Controller("categories") export class CategoriesController {
  constructor(private categories: CategoriesService) {}
  @Get() @Permissions("incidents:read", "categories:manage") list(@Query() q: any) { return this.categories.list(q); }
  @Post() @Permissions("categories:manage") create(@Body() dto: CreateCategoryDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.categories.create(dto, u, req); }
  @Patch(":id") @Permissions("categories:manage") update(@Param("id") id: string, @Body() dto: UpdateCategoryDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.categories.update(id, dto, u, req); }
  @Delete(":id") @Permissions("categories:manage") remove(@Param("id") id: string, @CurrentUser() u: JwtUser, @Req() req: any) { return this.categories.remove(id, u, req); }
}
