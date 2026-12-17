import { Module, Controller, Get, Post, Patch, Delete, Body, Param, Query, Req, BadRequestException, NotFoundException } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma.service";
import { Permissions, CurrentUser, JwtUser, isAdmin, isManager } from "../common/auth";
import { pagination, paged, AuditService } from "../common/helpers";
import { CreateAssetDto, CreateRiskDto, UpdateAssetDto, UpdateRiskDto } from "../common/dtos";

/** Risk scoring: inherent = likelihood (1-5) x impact (1-5), banded. Pure + unit-tested. */
export function scoreRisk(likelihood: number, impact: number) {
  const l = Math.min(5, Math.max(1, Math.round(+likelihood || 3)));
  const i = Math.min(5, Math.max(1, Math.round(+impact || 3)));
  const score = l * i;
  const riskLevel = score >= 15 ? "CRITICAL" : score >= 10 ? "HIGH" : score >= 5 ? "MEDIUM" : "LOW";
  return { likelihood: l, impactScore: i, score, riskLevel };
}
function riskData(dto: any, base: any = {}) {
  const d: any = { ...base };
  for (const k of ["title", "description", "category", "likelihood", "impactScore", "residualLikelihood", "residualImpactScore", "mitigationPlan", "contingencyPlan", "ownerId", "status"]) if (dto[k] !== undefined) d[k] = dto[k];
  if (dto.reviewDate !== undefined) d.reviewDate = dto.reviewDate ? new Date(dto.reviewDate) : null;
  if (d.likelihood !== undefined || d.impactScore !== undefined) {
    const s = scoreRisk(d.likelihood ?? base.likelihood ?? 3, d.impactScore ?? base.impactScore ?? 3);
    d.likelihood = s.likelihood; d.impactScore = s.impactScore; d.inherentScore = s.score; d.riskLevel = s.riskLevel;
  }
  if (d.residualLikelihood != null || d.residualImpactScore != null) {
    const s = scoreRisk(d.residualLikelihood ?? 3, d.residualImpactScore ?? 3);
    d.residualLikelihood = s.likelihood; d.residualImpactScore = s.impactScore; d.residualScore = s.score; d.residualRiskLevel = s.riskLevel;
  }
  return d;
}
const riskInclude = { owner: { select: { id: true, firstName: true, lastName: true, email: true } } };

@ApiTags("risks") @Controller("risks") class RisksController {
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

const assetInclude = {
  assignedUser: { select: { id: true, firstName: true, lastName: true, email: true } },
  team: { select: { id: true, name: true } },
};
function assetData(dto: any) {
  const d: any = {};
  for (const k of ["name", "type", "status", "serialNumber", "description", "location", "assignedUserId", "teamId", "notes"]) if (dto[k] !== undefined) d[k] = dto[k] || null;
  if (dto.purchaseDate !== undefined) d.purchaseDate = dto.purchaseDate ? new Date(dto.purchaseDate) : null;
  if (dto.warrantyUntil !== undefined) d.warrantyUntil = dto.warrantyUntil ? new Date(dto.warrantyUntil) : null;
  return d;
}
const ASSET_STATUSES = ["IN_USE", "IN_STOCK", "IN_REPAIR", "RETIRED", "LOST"];

@ApiTags("assets") @Controller("assets") class AssetsController {
  constructor(private db: PrismaService, private audit: AuditService) {}
  @Get() @Permissions("assets:read")
  async list(@Query() q: any) {
    const p = pagination(q); const where: any = {};
    if (q.status) where.status = q.status;
    if (q.type) where.type = q.type;
    if (q.assignedUserId) where.assignedUserId = q.assignedUserId;
    if (q.teamId) where.teamId = q.teamId;
    if (q.search) where.OR = [{ name: { contains: q.search, mode: "insensitive" } }, { serialNumber: { contains: q.search, mode: "insensitive" } }, { description: { contains: q.search, mode: "insensitive" } }];
    const [data, total] = await Promise.all([
      this.db.asset.findMany({ where, skip: p.skip, take: p.take, orderBy: { createdAt: "desc" }, include: assetInclude }),
      this.db.asset.count({ where }),
    ]);
    return paged(data, total, p.page, p.limit);
  }
  @Post() @Permissions("assets:manage")
  async create(@Body() dto: CreateAssetDto, @CurrentUser() u: JwtUser, @Req() req: any) {
    if (!dto.name?.trim()) throw new BadRequestException("name required");
    if (dto.status && !ASSET_STATUSES.includes(dto.status)) throw new BadRequestException("Invalid asset status: " + ASSET_STATUSES.join(", "));
    let a;
    try { a = await this.db.asset.create({ data: assetData(dto), include: assetInclude }); }
    catch (e: any) { if (e?.code === "P2002") throw new BadRequestException("serialNumber already exists"); throw e; }
    await this.audit.log(u.sub, "ASSET_CREATED", "Asset", a.id, { name: a.name }, req);
    return a;
  }
  @Get(":id") @Permissions("assets:read")
  async get(@Param("id") id: string) {
    const a = await this.db.asset.findUnique({ where: { id }, include: assetInclude });
    if (!a) throw new NotFoundException("Asset not found");
    return a;
  }
  @Patch(":id") @Permissions("assets:manage")
  async update(@Param("id") id: string, @Body() dto: UpdateAssetDto, @CurrentUser() u: JwtUser, @Req() req: any) {
    if (dto.status && !ASSET_STATUSES.includes(dto.status)) throw new BadRequestException("Invalid asset status: " + ASSET_STATUSES.join(", "));
    let a;
    try { a = await this.db.asset.update({ where: { id }, data: assetData(dto), include: assetInclude }); }
    catch (e: any) { if (e?.code === "P2002") throw new BadRequestException("serialNumber already exists"); throw e; }
    await this.audit.log(u.sub, "ASSET_UPDATED", "Asset", id, { status: a.status }, req);
    return a;
  }
  @Delete(":id") @Permissions("assets:manage")
  async remove(@Param("id") id: string, @CurrentUser() u: JwtUser, @Req() req: any) {
    await this.db.asset.delete({ where: { id } });
    await this.audit.log(u.sub, "ASSET_DELETED", "Asset", id, null, req);
    return { success: true };
  }
}

@ApiTags("infrastructure") @Controller("infrastructure") class InfrastructureController {
  constructor(private db: PrismaService) {}
  /** Infrastructure monitoring snapshot. Guarded by `infrastructure:read` (MANAGER/SUPER_ADMIN; not employees/agents). */
  @Get("status") @Permissions("infrastructure:read")
  async status() {
    let dbOk = false;
    try { await this.db.$queryRaw`SELECT 1`; dbOk = true; } catch {}
    let ollama = false, ollamaModel: string | null = null;
    try {
      const r = await fetch((process.env.OLLAMA_URL || "http://localhost:11434") + "/api/tags");
      ollama = r.ok;
      if (r.ok) { const j: any = await r.json(); ollamaModel = (j.models || []).map((m: any) => m.name).join(", ") || null; }
    } catch {}
    const [users, openIncidents, criticalOpen, overdue, assets, risksHigh, warrantyExpiring] = await Promise.all([
      this.db.user.count({ where: { deletedAt: null } }),
      this.db.incident.count({ where: { deletedAt: null, status: { notIn: ["RESOLVED", "CLOSED"] } } }),
      this.db.incident.count({ where: { deletedAt: null, priority: "CRITICAL", status: { notIn: ["RESOLVED", "CLOSED"] } } }),
      this.db.incident.count({ where: { deletedAt: null, resolvedAt: null, resolutionDueAt: { lt: new Date() } } }),
      this.db.asset.count(),
      this.db.risk.count({ where: { status: "OPEN", riskLevel: { in: ["HIGH", "CRITICAL"] } } }),
      this.db.asset.count({ where: { warrantyUntil: { lt: new Date(Date.now() + 30 * 864e5), gt: new Date() } } }),
    ]);
    return {
      database: dbOk ? "up" : "down",
      ollama: ollama ? "up" : "down",
      ollamaModels: ollamaModel,
      aiFallback: ollama ? "provider-optional" : "heuristic-fallback-active",
      uptimeSeconds: Math.round(process.uptime()),
      memoryMb: Math.round(process.memoryUsage().rss / 1048576),
      timestamp: new Date().toISOString(),
      counts: { users, openIncidents, criticalOpen, overdueIncidents: overdue, assets, openHighRisks: risksHigh, warrantiesExpiring30d: warrantyExpiring },
    };
  }
}

@Module({ controllers: [RisksController, AssetsController, InfrastructureController] })
export class DomainModule {}
export { isAdmin, isManager };
