import { Controller, Get, Post, Patch, Delete, Body, Param, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Permissions } from "../common/auth";
import { CreatePriorityDto, UpdatePriorityDto } from "../common/dtos";
import { PrioritiesService } from "./priorities.service";

@ApiTags("priorities") @Controller("priorities") export class PrioritiesController {
  constructor(private priorities: PrioritiesService) {}
  @Get() @Permissions("incidents:read", "categories:manage") list(@Query() q: any) { return this.priorities.list(q); }
  @Post() @Permissions("categories:manage") create(@Body() dto: CreatePriorityDto) { return this.priorities.create(dto); }
  @Patch(":id") @Permissions("categories:manage") update(@Param("id") id: string, @Body() dto: UpdatePriorityDto) { return this.priorities.update(id, dto); }
  @Delete(":id") @Permissions("categories:manage") remove(@Param("id") id: string) { return this.priorities.remove(id); }
}
