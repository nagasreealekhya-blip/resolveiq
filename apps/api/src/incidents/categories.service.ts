import { Injectable, BadRequestException } from "@nestjs/common";
import { PrismaService } from "../prisma.service";
import { JwtUser } from "../common/auth";
import { AuditService, pagination, paged } from "../common/helpers";
import { CreateCategoryDto, UpdateCategoryDto } from "../common/dtos";

/** Incident category CRUD (extracted from the controller). */
@Injectable()
export class CategoriesService {
  constructor(private db: PrismaService, private audit: AuditService) {}
  async list(q: any) {
    const p = pagination(q);
    const [data, total] = await Promise.all([this.db.incidentCategory.findMany({ skip: p.skip, take: p.take, orderBy: { name: "asc" }, include: { _count: { select: { incidents: true } } } }), this.db.incidentCategory.count()]);
    return paged(data, total, p.page, p.limit);
  }
  async create(dto: CreateCategoryDto, u: JwtUser, req: any) {
    if (!dto.name?.trim()) throw new BadRequestException("name required");
    const c = await this.db.incidentCategory.create({ data: { name: dto.name, description: dto.description, color: dto.color } });
    await this.audit.log(u.sub, "CATEGORY_CREATED", "IncidentCategory", c.id, { name: c.name }, req);
    return c;
  }
  async update(id: string, dto: UpdateCategoryDto, u: JwtUser, req: any) {
    const d: any = {}; for (const k of ["name", "description", "color"]) if ((dto as any)[k] !== undefined) d[k] = (dto as any)[k];
    const c = await this.db.incidentCategory.update({ where: { id }, data: d });
    await this.audit.log(u.sub, "CATEGORY_UPDATED", "IncidentCategory", id, d, req);
    return c;
  }
  async remove(id: string, u: JwtUser, req: any) { await this.db.incidentCategory.delete({ where: { id } }); await this.audit.log(u.sub, "CATEGORY_DELETED", "IncidentCategory", id, null, req); return { success: true }; }
}
