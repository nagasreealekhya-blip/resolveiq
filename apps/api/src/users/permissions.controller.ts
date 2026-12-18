import { Controller, Get, Post, Body, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma.service";
import { Permissions } from "../common/auth";
import { pagination, paged } from "../common/helpers";
import { CreatePermissionDto } from "../common/dtos";

@ApiTags("permissions") @Controller("permissions") export class PermsController {
  constructor(private db:PrismaService){}
  @Get() @Permissions("roles:read","users:read","roles:manage") async list(@Query() q:any){ const p=pagination(q); const [data,total]=await Promise.all([this.db.permission.findMany({skip:p.skip,take:p.take,orderBy:{code:"asc"}}),this.db.permission.count()]); return paged(data,total,p.page,p.limit); }
  @Post() @Permissions("roles:manage") async create(@Body() dto:CreatePermissionDto){ return this.db.permission.create({data:{code:dto.code,description:dto.description,resource:dto.resource}}); }
}
