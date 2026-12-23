import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma.service";
import { JwtUser } from "../common/auth";
import { AuditService, pagination, paged } from "../common/helpers";
import { AddTeamMemberDto, CreateTeamDto, UpdateTeamDto } from "../common/dtos";

/**
 * Team business rules (extracted from TeamsController, 10/10 Phase 5):
 * paginated listing, aggregated workload (no per-agent counts), audited
 * create/membership, guarded delete, and 404 (not a Prisma 500) on missing rows.
 */
@Injectable()
export class TeamsService {
  constructor(private db: PrismaService, private audit: AuditService) {}

  async list(q: any) {
    const p = pagination(q);
    const [data, total] = await Promise.all([
      this.db.team.findMany({ skip: p.skip, take: p.take, orderBy: { name: "asc" }, include: { manager: { select: { id: true, firstName: true, lastName: true, email: true } }, members: { include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } } }, _count: { select: { incidents: true } } } }),
      this.db.team.count(),
    ]);
    return paged(data, total, p.page, p.limit);
  }

  async workload(id: string) {
    const agents = await this.db.teamMember.findMany({ where: { teamId: id }, include: { user: true } });
    const ids = agents.map(m => m.userId);
    const [byStatus, open, resolved] = await Promise.all([
      this.db.incident.groupBy({ by: ["status"], where: { teamId: id, deletedAt: null }, _count: true }),
      this.db.incident.groupBy({ by: ["assigneeId"], where: { assigneeId: { in: ids }, deletedAt: null, status: { notIn: ["RESOLVED", "CLOSED"] } }, _count: true }),
      this.db.incident.groupBy({ by: ["assigneeId"], where: { assigneeId: { in: ids }, status: "RESOLVED" }, _count: true }),
    ]);
    const openMap = new Map(open.map(r => [r.assigneeId, r._count as any]));
    const resMap = new Map(resolved.map(r => [r.assigneeId, r._count as any]));
    return {
      byStatus,
      agents: agents.map(m => ({
        userId: m.userId,
        name: `${m.user.firstName} ${m.user.lastName}`,
        assigned: openMap.get(m.userId) || 0,
        resolved: resMap.get(m.userId) || 0,
      })),
    };
  }

  async create(dto: CreateTeamDto, a: JwtUser, req: any) {
    const t = await this.db.team.create({ data: { name: dto.name, description: dto.description, managerId: dto.managerId } });
    await this.audit.log(a.sub, "TEAM_CREATED", "Team", t.id, { name: dto.name }, req);
    return t;
  }

  async update(id: string, dto: UpdateTeamDto, a: JwtUser, req: any) {
    let t;
    try {
      t = await this.db.team.update({ where: { id }, data: { name: dto.name, description: dto.description, managerId: dto.managerId } });
    } catch (e: any) {
      if (e?.code === "P2025") throw new NotFoundException("Team not found");
      throw e;
    }
    await this.audit.log(a.sub, "TEAM_UPDATED", "Team", id, { name: t?.name }, req);
    return t;
  }

  async remove(id: string, a: JwtUser, req: any) {
    const c = await this.db.incident.count({ where: { teamId: id, deletedAt: null, status: { notIn: ["RESOLVED", "CLOSED"] } } });
    if (c) throw new BadRequestException("Team has open incidents");
    let deleted: any;
    try { deleted = await this.db.team.delete({ where: { id } }); }
    catch (e: any) { if (e?.code === "P2025") throw new NotFoundException("Team not found"); if (e?.code === "P2003") throw new BadRequestException("Team still has related records"); throw e; }
    await this.audit.log(a.sub, "TEAM_DELETED", "Team", id, { name: deleted?.name }, req);
    return { success: true };
  }

  async addMember(id: string, dto: AddTeamMemberDto, a: JwtUser, req: any) {
    const m = await this.db.teamMember.upsert({ where: { teamId_userId: { teamId: id, userId: dto.userId } }, update: { roleInTeam: dto.roleInTeam || "AGENT" }, create: { teamId: id, userId: dto.userId, roleInTeam: dto.roleInTeam || "AGENT" } });
    await this.audit.log(a.sub, "TEAM_MEMBER_ADDED", "Team", id, { userId: dto.userId }, req);
    return m;
  }

  async removeMember(id: string, userId: string, a: JwtUser, req: any) {
    await this.db.teamMember.deleteMany({ where: { teamId: id, userId } });
    await this.audit.log(a.sub, "TEAM_MEMBER_REMOVED", "Team", id, { userId }, req);
    return { success: true };
  }
}
