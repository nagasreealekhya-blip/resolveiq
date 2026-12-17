import { Controller, Get, Post, Patch, Delete, Body, Param, BadRequestException } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma.service";
import { Permissions } from "../common/auth";
import { CreatePriorityDto, UpdatePriorityDto } from "../common/dtos";

@ApiTags("priorities") @Controller("priorities") export class PrioritiesController {
  constructor(private db:PrismaService){}
  @Get() @Permissions("incidents:read","categories:manage") async list(){ return this.db.incidentPriority.findMany({orderBy:{level:"asc"}}); }
  @Post() @Permissions("categories:manage") async create(@Body() dto:CreatePriorityDto){ if(!dto.name?.trim()||dto.level===undefined) throw new BadRequestException("name and level required"); return this.db.incidentPriority.create({data:{name:dto.name,level:+dto.level,responseMinutes:dto.responseMinutes!=null?+dto.responseMinutes:null,resolutionMinutes:dto.resolutionMinutes!=null?+dto.resolutionMinutes:null}}); }
  @Patch(":id") @Permissions("categories:manage") async update(@Param("id") id:string,@Body() dto:UpdatePriorityDto){ const d:any={}; for(const k of ["name","level","responseMinutes","resolutionMinutes"]) if((dto as any)[k]!==undefined) d[k]=typeof (dto as any)[k]==="string"&&k!=="name"?+(dto as any)[k]:(dto as any)[k]; return this.db.incidentPriority.update({where:{id},data:d}); }
  @Delete(":id") @Permissions("categories:manage") async remove(@Param("id") id:string){ await this.db.incidentPriority.delete({where:{id}}); return {success:true}; }
}
