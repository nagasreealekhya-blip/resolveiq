import { Controller, Get, Post, Patch, Delete, Body, Param, Query, BadRequestException, NotFoundException } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma.service";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";
import { pagination, paged } from "../common/helpers";
import { CreateProblemDto, UpdateProblemDto } from "../common/dtos";

@ApiTags("problems") @Controller("problems") export class ProblemsController {
  constructor(private db:PrismaService){}
  @Get() @Permissions("problems:read") async list(@Query() q:any){ const p=pagination(q); const where:any={}; if(q.status) where.status=q.status; const [data,total]=await Promise.all([this.db.problem.findMany({where,skip:p.skip,take:p.take,orderBy:{createdAt:"desc"},include:{owner:true,_count:{select:{incidents:true}}}}),this.db.problem.count({where})]); return paged(data,total,p.page,p.limit); }
  private pick(dto:any){ const d:any={}; for(const k of ["title","description","rootCause","workaround","permanentSolution","status","isKnownError","ownerId"]) if(dto[k]!==undefined) d[k]=dto[k]; return d; }
  @Post() @Permissions("problems:manage") async create(@Body() dto:CreateProblemDto,@CurrentUser() u:JwtUser){ if(!dto.title?.trim()) throw new BadRequestException("title required"); const d=this.pick(dto); const p=await this.db.problem.create({data:{...d,ownerId:d.ownerId||u.sub,...(dto.incidentIds?.length?{incidents:{connect:dto.incidentIds.map((id:string)=>({id}))}}:{})}}); return p; }
  @Get(":id") @Permissions("problems:read") async get(@Param("id") id:string){ const p=await this.db.problem.findUnique({where:{id},include:{incidents:true,owner:true}}); if(!p) throw new NotFoundException(); return p; }
  @Patch(":id") @Permissions("problems:manage") async update(@Param("id") id:string,@Body() dto:UpdateProblemDto){ const d=this.pick(dto); if(dto.incidentIds) return this.db.problem.update({where:{id},data:{...d,incidents:{set:dto.incidentIds.map((x:string)=>({id:x}))}}}); return this.db.problem.update({where:{id},data:d}); }
  @Delete(":id") @Permissions("problems:manage") async remove(@Param("id") id:string){ await this.db.problem.delete({where:{id}}); return {success:true}; }
}
