import { Controller, Get, Post, Body } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma.service";
import { Permissions } from "../common/auth";
import { CreatePermissionDto } from "../common/dtos";

@ApiTags("permissions") @Controller("permissions") export class PermsController {
  constructor(private db:PrismaService){}
  @Get() @Permissions("roles:read","users:read","roles:manage") async list(){ return this.db.permission.findMany({orderBy:{code:"asc"}}); }
  @Post() @Permissions("roles:manage") async create(@Body() dto:CreatePermissionDto){ return this.db.permission.create({data:{code:dto.code,description:dto.description,resource:dto.resource}}); }
}
