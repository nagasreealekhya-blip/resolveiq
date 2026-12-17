import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req, BadRequestException, NotFoundException } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma.service";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";
import { pagination, paged, AuditService } from "../common/helpers";
import { CreateRiskDto, UpdateRiskDto } from "../common/dtos";
import { riskData } from "./risk-scoring";

const riskInclude = { owner: { select: { id: true, firstName: true, lastName: true, email: true } } };

@ApiTags("risks") @Controller("risks") export class RisksController {
  constructor(private db: PrismaService, private audit: AuditService) {}
  @Get() @Permissions("risks:read")
  async list(@Query() q: any) {
    const p = pagination(q); const where: any = {};
    if (q.status) where.status = q.status;
    if (q.riskLevel) where.riskLevel = q.riskLevel;
    if (q.ownerId) where.ownerId = q.ownerId;
    if (q.search) where.OR = [{ title: { contains: q.search, mode: "insensitive" } }, { description: { contains: q.search, mode: "insensitive" } }];
    const [data, total] = await Promise.all([
      this.db.risk.findMany({ where, skip: p.skip, take: p.take, orderBy: [{ inherentScore: "desc" }, { createdAt: "desc" }], include: riskInclude }),
      this.db.risk.count({ where }),
    ]);
    return paged(data, total, p.page, p.limit);
  }
  @Post() @Permissions("risks:manage")
  async create(@Body() dto: CreateRiskDto, @CurrentUser() u: JwtUser, @Req() req: any) {
    if (!dto.title?.trim()) throw new BadRequestException("title required");
    const data = riskData({ ...dto, ownerId: dto.ownerId || u.sub });
    const r = await this.db.risk.create({ data: { ...data, inherentScore: data.inherentScore ?? 9, riskLevel: data.riskLevel ?? "MEDIUM" } as any, include: riskInclude });
    await this.audit.log(u.sub, "RISK_CREATED", "Risk", r.id, { title: r.title, riskLevel: r.riskLevel }, req);
    return r;
  }
  @Get(":id") @Permissions("risks:read")
  async get(@Param("id") id: string) {
    const r = await this.db.risk.findUnique({ where: { id }, include: riskInclude });
    if (!r) throw new NotFoundException("Risk not found");
    return r;
  }
  @Patch(":id") @Permissions("risks:manage")
  async update(@Param("id") id: string, @Body() dto: UpdateRiskDto, @CurrentUser() u: JwtUser, @Req() req: any) {
    const cur = await this.db.risk.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException("Risk not found");
    const r = await this.db.risk.update({ where: { id }, data: riskData(dto, cur) as any, include: riskInclude });
    await this.audit.log(u.sub, "RISK_UPDATED", "Risk", id, { riskLevel: r.riskLevel, status: r.status }, req);
    return r;
  }
  @Delete(":id") @Permissions("risks:manage")
  async remove(@Param("id") id: string, @CurrentUser() u: JwtUser, @Req() req: any) {
    await this.db.risk.delete({ where: { id } });
    await this.audit.log(u.sub, "RISK_DELETED", "Risk", id, null, req);
    return { success: true };
  }
}
