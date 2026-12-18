import { Injectable, BadRequestException, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma.service";
import { JwtUser } from "../common/auth";
import { pagination, paged, AuditService, versionWhere, conflictOrThrow } from "../common/helpers";
import { CreateRiskDto, UpdateRiskDto } from "../common/dtos";
import { riskData } from "./risk-scoring";

/**
 * Risk business rules (extracted from RisksController, 10/10 Phase 2):
 * server-computed inherent/residual scoring via riskData (client scores are
 * never trusted), owner defaulting, recompute-on-update from stored values,
 * audit-after-write. The controller only routes HTTP to these methods.
 */
@Injectable()
export class RisksService {
  constructor(private db: PrismaService, private audit: AuditService) {}
  private include = { owner: { select: { id: true, firstName: true, lastName: true, email: true } } };

  async list(q: any) {
    const p = pagination(q); const where: any = {};
    if (q.status) where.status = q.status;
    if (q.riskLevel) where.riskLevel = q.riskLevel;
    if (q.ownerId) where.ownerId = q.ownerId;
    if (q.search) where.OR = [{ title: { contains: q.search, mode: "insensitive" } }, { description: { contains: q.search, mode: "insensitive" } }];
    const [data, total] = await Promise.all([
      this.db.risk.findMany({ where, skip: p.skip, take: p.take, orderBy: [{ inherentScore: "desc" }, { createdAt: "desc" }], include: this.include }),
      this.db.risk.count({ where }),
    ]);
    return paged(data, total, p.page, p.limit);
  }
  async create(dto: CreateRiskDto, u: JwtUser, req: any) {
    if (!dto.title?.trim()) throw new BadRequestException("title required");
    const data = riskData({ ...dto, ownerId: dto.ownerId || u.sub });
    const r = await this.db.risk.create({ data: { ...data, inherentScore: data.inherentScore ?? 9, riskLevel: data.riskLevel ?? "MEDIUM" } as any, include: this.include });
    await this.audit.log(u.sub, "RISK_CREATED", "Risk", r.id, { title: r.title, riskLevel: r.riskLevel }, req);
    return r;
  }
  async get(id: string) {
    const r = await this.db.risk.findUnique({ where: { id }, include: this.include });
    if (!r) throw new NotFoundException("Risk not found");
    return r;
  }
  async update(id: string, dto: UpdateRiskDto, u: JwtUser, req: any) {
    const cur = await this.db.risk.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException("Risk not found");
    let r;
    try { r = await this.db.risk.update({ where: { id, ...versionWhere(cur) }, data: { ...(riskData(dto, cur) as any), version: { increment: 1 } }, include: this.include }); }
    catch (e) { conflictOrThrow(e); }
    await this.audit.log(u.sub, "RISK_UPDATED", "Risk", id, { riskLevel: r.riskLevel, status: r.status }, req);
    return r;
  }
  async remove(id: string, u: JwtUser, req: any) {
    await this.db.risk.delete({ where: { id } });
    await this.audit.log(u.sub, "RISK_DELETED", "Risk", id, null, req);
    return { success: true };
  }
}
