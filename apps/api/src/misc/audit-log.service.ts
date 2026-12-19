import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma.service";
import { pagination, paged } from "../common/helpers";

/** Read side of the audit trail (the write side is the common AuditService). */
@Injectable()
export class AuditLogService {
  constructor(private db: PrismaService) {}
  async list(q: any) {
    const p = pagination(q);
    const where: any = {};
    if (q.action) where.action = { contains: q.action, mode: "insensitive" };
    if (q.actorId) where.actorId = q.actorId;
    const [data, total] = await Promise.all([
      this.db.auditLog.findMany({ where, skip: p.skip, take: p.take, orderBy: { createdAt: "desc" }, include: { actor: { select: { id: true, firstName: true, lastName: true, email: true } } } }),
      this.db.auditLog.count({ where }),
    ]);
    return paged(data, total, p.page, p.limit);
  }
}
