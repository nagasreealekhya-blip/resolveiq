import { Controller, Get, Post, Patch, Delete, Body, Param, BadRequestException } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma.service";
import { Permissions } from "../common/auth";
import { CreateCategoryDto, UpdateCategoryDto } from "../common/dtos";

@ApiTags("categories") @Controller("categories") export class CategoriesController {
  constructor(private db:PrismaService){}
  @Get() @Permissions("incidents:read","categories:manage") async list(){ return this.db.incidentCategory.findMany({orderBy:{name:"asc"},include:{_count:{select:{incidents:true}}}}); }
  @Post() @Permissions("categories:manage") async create(@Body() dto:CreateCategoryDto){ if(!dto.name?.trim()) throw new BadRequestException("name required"); return this.db.incidentCategory.create({data:{name:dto.name,description:dto.description,color:dto.color}}); }
  @Patch(":id") @Permissions("categories:manage") async update(@Param("id") id:string,@Body() dto:UpdateCategoryDto){ const d:any={}; for(const k of ["name","description","color"]) if((dto as any)[k]!==undefined) d[k]=(dto as any)[k]; return this.db.incidentCategory.update({where:{id},data:d}); }
  @Delete(":id") @Permissions("categories:manage") async remove(@Param("id") id:string){ await this.db.incidentCategory.delete({where:{id}}); return {success:true}; }
}
