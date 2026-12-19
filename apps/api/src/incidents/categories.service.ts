import { Injectable, BadRequestException } from "@nestjs/common";
import { PrismaService } from "../prisma.service";
import { pagination, paged } from "../common/helpers";
import { CreateCategoryDto, UpdateCategoryDto } from "../common/dtos";

/** Incident category CRUD (extracted from the controller). */
@Injectable()
export class CategoriesService {
  constructor(private db: PrismaService) {}
  async list(q: any) {
    const p = pagination(q);
    const [data, total] = await Promise.all([this.db.incidentCategory.findMany({ skip: p.skip, take: p.take, orderBy: { name: "asc" }, include: { _count: { select: { incidents: true } } } }), this.db.incidentCategory.count()]);
    return paged(data, total, p.page, p.limit);
  }
  async create(dto: CreateCategoryDto) {
    if (!dto.name?.trim()) throw new BadRequestException("name required");
    return this.db.incidentCategory.create({ data: { name: dto.name, description: dto.description, color: dto.color } });
  }
  async update(id: string, dto: UpdateCategoryDto) {
    const d: any = {}; for (const k of ["name", "description", "color"]) if ((dto as any)[k] !== undefined) d[k] = (dto as any)[k];
    return this.db.incidentCategory.update({ where: { id }, data: d });
  }
  async remove(id: string) { await this.db.incidentCategory.delete({ where: { id } }); return { success: true }; }
}
