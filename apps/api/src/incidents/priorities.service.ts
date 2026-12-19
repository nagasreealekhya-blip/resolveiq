import { Injectable, BadRequestException } from "@nestjs/common";
import { PrismaService } from "../prisma.service";
import { pagination, paged } from "../common/helpers";
import { CreatePriorityDto, UpdatePriorityDto } from "../common/dtos";

/** Incident priority CRUD with numeric coercion (extracted from the controller). */
@Injectable()
export class PrioritiesService {
  constructor(private db: PrismaService) {}
  async list(q: any) {
    const p = pagination(q);
    const [data, total] = await Promise.all([this.db.incidentPriority.findMany({ skip: p.skip, take: p.take, orderBy: { level: "asc" } }), this.db.incidentPriority.count()]);
    return paged(data, total, p.page, p.limit);
  }
  async create(dto: CreatePriorityDto) {
    if (!dto.name?.trim() || dto.level === undefined) throw new BadRequestException("name and level required");
    return this.db.incidentPriority.create({ data: { name: dto.name, level: +dto.level, responseMinutes: dto.responseMinutes != null ? +dto.responseMinutes : null, resolutionMinutes: dto.resolutionMinutes != null ? +dto.resolutionMinutes : null } });
  }
  async update(id: string, dto: UpdatePriorityDto) {
    const d: any = {};
    for (const k of ["name", "level", "responseMinutes", "resolutionMinutes"]) {
      if ((dto as any)[k] === undefined) continue;
      d[k] = typeof (dto as any)[k] === "string" && k !== "name" ? +(dto as any)[k] : (dto as any)[k];
    }
    return this.db.incidentPriority.update({ where: { id }, data: d });
  }
  async remove(id: string) { await this.db.incidentPriority.delete({ where: { id } }); return { success: true }; }
}
