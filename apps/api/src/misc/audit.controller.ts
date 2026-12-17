import { Controller, Get, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma.service";
import { Permissions } from "../common/auth";
import { pagination, paged } from "../common/helpers";

@ApiTags("audit") @Controller("audit-logs") export class AuditController {
  constructor(private db:PrismaService){}
  @Get() @Permissions("audit:read") async list(@Query() q:any){ const p=pagination(q); const where:any={}; if(q.action) where.action={contains:q.action,mode:"insensitive"}; if(q.actorId) where.actorId=q.actorId; const [data,total]=await Promise.all([this.db.auditLog.findMany({where,skip:p.skip,take:p.take,orderBy:{createdAt:"desc"},include:{actor:{select:{id:true,firstName:true,lastName:true,email:true}}}}),this.db.auditLog.count({where})]); return paged(data,total,p.page,p.limit); }
}
