import { Injectable, BadRequestException, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma.service";
import { JwtUser } from "../common/auth";
import { pagination, paged } from "../common/helpers";
import { publicUserSelect } from "../common/sanitize";
import { CreateProblemDto, UpdateProblemDto } from "../common/dtos";

/** Problem management: list/create/read/update/delete, with incidents linked by id. */
@Injectable()
export class ProblemsService {
  constructor(private db: PrismaService) {}
  async list(q: any) {
    const p = pagination(q); const where: any = {}; if (q.status) where.status = q.status;
    const [data, total] = await Promise.all([
      this.db.problem.findMany({ where, skip: p.skip, take: p.take, orderBy: { createdAt: "desc" }, include: { owner: { select: publicUserSelect }, _count: { select: { incidents: true } } } }),
      this.db.problem.count({ where }),
    ]);
    return paged(data, total, p.page, p.limit);
  }
  private pick(dto: any) { const d: any = {}; for (const k of ["title", "description", "rootCause", "workaround", "permanentSolution", "status", "isKnownError", "ownerId"]) if (dto[k] !== undefined) d[k] = dto[k]; return d; }
  async create(dto: CreateProblemDto, u: JwtUser) {
    if (!dto.title?.trim()) throw new BadRequestException("title required");
    const d = this.pick(dto);
    return this.db.problem.create({ data: { ...d, ownerId: d.ownerId || u.sub, ...(dto.incidentIds?.length ? { incidents: { connect: dto.incidentIds.map((id: string) => ({ id })) } } : {}) } });
  }
  async get(id: string) {
    const p = await this.db.problem.findUnique({ where: { id }, include: { incidents: true, owner: { select: publicUserSelect } } });
    if (!p) throw new NotFoundException();
    return p;
  }
  async update(id: string, dto: UpdateProblemDto) {
    const d = this.pick(dto);
    if (dto.incidentIds) return this.db.problem.update({ where: { id }, data: { ...d, incidents: { set: dto.incidentIds.map((x: string) => ({ id: x })) } } });
    return this.db.problem.update({ where: { id }, data: d });
  }
  async remove(id: string) { await this.db.problem.delete({ where: { id } }); return { success: true }; }
}
