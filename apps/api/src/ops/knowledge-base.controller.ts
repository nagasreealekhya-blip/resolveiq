import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";
import { CreateArticleDto, CreateKbCategoryDto, KbFeedbackDto, UpdateArticleDto } from "../common/dtos";
import { KbService } from "./knowledge-base.service";

/** HTTP routing only — knowledge-base rules live in KbService. */
@ApiTags("knowledge-base") @Controller("knowledge-base") export class KbController {
  constructor(private kb: KbService) {}
  @Get() @Permissions("kb:read")
  list(@Query() q: any, @CurrentUser() u: JwtUser) { return this.kb.list(q, u); }
  @Get("search/fulltext") @Permissions("kb:read")
  fulltext(@Query() q: any) { return this.kb.fulltext(q); }
  @Get("categories") @Permissions("kb:read")
  cats(@Query() q: any) { return this.kb.cats(q); }
  @Post("categories") @Permissions("kb:create")
  createCat(@Body() dto: CreateKbCategoryDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.kb.createCat(dto, u, req); }
  @Get(":id") @Permissions("kb:read")
  get(@Param("id") id: string, @CurrentUser() u: JwtUser) { return this.kb.get(id, u); }
  @Post() @Permissions("kb:create")
  create(@Body() dto: CreateArticleDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.kb.create(dto, u, req); }
  @Patch(":id") @Permissions("kb:edit", "kb:create")
  update(@Param("id") id: string, @Body() dto: UpdateArticleDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.kb.update(id, dto, u, req); }
  @Post(":id/feedback") @Permissions("kb:read")
  feedback(@Param("id") id: string, @Body() dto: KbFeedbackDto, @CurrentUser() u: JwtUser) { return this.kb.feedback(id, dto, u); }
  @Delete(":id") @Permissions("kb:create")
  remove(@Param("id") id: string, @CurrentUser() u: JwtUser, @Req() req: any) { return this.kb.remove(id, u, req); }
}
