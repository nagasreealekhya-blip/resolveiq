import { Injectable, BadRequestException } from "@nestjs/common";
import { PrismaService } from "../prisma.service";
import { JwtUser } from "../common/auth";
import { AuditService, pagination, paged } from "../common/helpers";
import { CreatePriorityDto, UpdatePriorityDto } from "../common/dtos";

/** Incident priority CRUD with numeric coercion (extracted from the controller). */
@Injectable()
export class PrioritiesService {
  constructor(private db: PrismaService, private audit: AuditService) {}
  async list(q: any) {
    const p = pagination(q);
    const [data, total] = await Promise.all([this.db.incidentPriority.findMany({ skip: p.skip, take: p.take, orderBy: { level: "asc" } }), this.db.incidentPriority.count()]);
    return paged(data, total, p.page, p.limit);
  }
  async create(dto: CreatePriorityDto, u: JwtUser, req: any) {
    if (!dto.name?.trim() || dto.level === undefined) throw new BadRequestException("name and level required");
    const pr = await this.db.incidentPriority.create({ data: { name: dto.name, level: +dto.level, responseMinutes: dto.responseMinutes != null ? +dto.responseMinutes : null, resolutionMinutes: dto.resolutionMinutes != null ? +dto.resolutionMinutes : null } });
    await this.audit.log(u.sub, "PRIORITY_CREATED", "IncidentPriority", pr.id, { name: pr.name, level: pr.level }, req);
    return pr;
  }
  async update(id: string, dto: UpdatePriorityDto, u: JwtUser, req: any) {
    const d: any = {};
    for (const k of ["name", "level", "responseMinutes", "resolutionMinutes"]) {
      if ((dto as any)[k] === undefined) continue;
      d[k] = typeof (dto as any)[k] === "string" && k !== "name" ? +(dto as any)[k] : (dto as any)[k];
    }
    const pr = await this.db.incidentPriority.update({ where: { id }, data: d });
    await this.audit.log(u.sub, "PRIORITY_UPDATED", "IncidentPriority", id, d, req);
    return pr;
  }
  async remove(id: string, u: JwtUser, req: any) { await this.db.incidentPriority.delete({ where: { id } }); await this.audit.log(u.sub, "PRIORITY_DELETED", "IncidentPriority", id, null, req); return { success: true }; }
}
