import { Injectable, BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma.service";
import { JwtUser, isAdmin } from "../common/auth";
import { pagination, paged, AuditService, versionWhere, conflictOrThrow } from "../common/helpers";
import { publicUserSelect } from "../common/sanitize";
import { ApproveDto, CreateChangeDto, UpdateChangeDto } from "../common/dtos";

/**
 * Change-request business rules: approval eligibility (separation of duties,
 * designated approvers, unanimous decisions) and lifecycle transitions.
 * Controllers only route HTTP to these methods.
 */
@Injectable()
export class ChangesService {
  constructor(private db: PrismaService, private audit: AuditService) {}
  private inc = { requester: { select: { id: true, firstName: true, lastName: true } }, approvals: { include: { approver: { select: publicUserSelect } } } };

  async list(q: any) {
    const p = pagination(q);
    const where: any = {};
    if (q.status) where.status = q.status;
    const [data, total] = await Promise.all([
      this.db.changeRequest.findMany({ where, skip: p.skip, take: p.take, orderBy: { createdAt: "desc" }, include: this.inc }),
      this.db.changeRequest.count({ where }),
    ]);
    return paged(data, total, p.page, p.limit);
  }

  async assertValidApprovers(ids: string[], requesterId: string) {
    if (ids.includes(requesterId)) throw new BadRequestException("Requester cannot be their own approver");
    const aps = await this.db.user.findMany({ where: { id: { in: ids }, deletedAt: null, isActive: true }, include: { userRoles: { include: { role: true } } } });
    if (aps.length !== new Set(ids).size) throw new BadRequestException("Unknown approverId(s)");
    for (const ap of aps) {
      const roles = ap.userRoles.map((r) => r.role.name);
      if (!roles.includes("MANAGER") && !roles.includes("SUPER_ADMIN")) throw new BadRequestException("Approvers must hold MANAGER or SUPER_ADMIN role");
    }
  }

  async create(dto: CreateChangeDto, u: JwtUser, req: any) {
    if (dto.approverIds?.length) await this.assertValidApprovers(dto.approverIds, u.sub);
    const c = await this.db.changeRequest.create({
      data: {
        title: dto.title, description: dto.description, category: dto.category || "STANDARD",
        risk: (dto.risk || "LOW") as any, justification: dto.justification,
        implementationPlan: dto.implementationPlan, rollbackPlan: dto.rollbackPlan,
        plannedStart: dto.plannedStart ? new Date(dto.plannedStart) : null,
        plannedEnd: dto.plannedEnd ? new Date(dto.plannedEnd) : null,
        requesterId: u.sub, status: dto.approverIds?.length ? "PENDING_APPROVAL" : "DRAFT",
      },
      include: this.inc,
    });
    if (dto.approverIds?.length) await this.db.changeApproval.createMany({ data: dto.approverIds.map((a: string) => ({ changeId: c.id, approverId: a })) });
    await this.audit.log(u.sub, "CHANGE_CREATED", "ChangeRequest", c.id, { title: c.title }, req);
    return c;
  }

  async get(id: string) {
    const c = await this.db.changeRequest.findUnique({ where: { id }, include: this.inc });
    if (!c) throw new NotFoundException();
    return c;
  }

  async update(id: string, dto: UpdateChangeDto, u?: JwtUser, req?: any) {
    // Approval states are only reachable through the dedicated approve endpoint.
    if (["APPROVED", "REJECTED", "PENDING_APPROVAL"].includes(dto.status || ""))
      throw new ForbiddenException("Approval status can only change via POST /changes/:id/approve");
    const d: any = {};
    for (const k of ["title", "description", "category", "risk", "justification", "implementationPlan", "rollbackPlan", "status"]) if ((dto as any)[k] !== undefined) d[k] = (dto as any)[k];
    if (dto.plannedStart) d.plannedStart = new Date(dto.plannedStart);
    if (dto.plannedEnd) d.plannedEnd = new Date(dto.plannedEnd);
    const cur = await this.db.changeRequest.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException();
    let upd;
    try { upd = await this.db.changeRequest.update({ where: { id, ...versionWhere(cur) }, data: { ...d, version: { increment: 1 } }, include: this.inc }); }
    catch (e) { conflictOrThrow(e); }
    if (u) await this.audit.log(u.sub, "CHANGE_UPDATED", "ChangeRequest", id, d, req);
    return upd;
  }

  async approve(id: string, dto: ApproveDto, u: JwtUser, req: any) {
    const c = await this.db.changeRequest.findUnique({ where: { id } });
    if (!c) throw new NotFoundException();
    // Separation of duties: the requester can never decide their own change (even as SUPER_ADMIN).
    if (c.requesterId === u.sub) throw new ForbiddenException("Requesters cannot approve their own change");
    // Only changes awaiting a decision can be decided; repeated/invalid transitions are rejected.
    if (!["DRAFT", "PENDING_APPROVAL"].includes(c.status)) throw new BadRequestException(`Change in ${c.status} cannot be approved`);
    const status = dto.action === "reject" ? "REJECTED" : "APPROVED";
    // Approval record + unanimous-status recompute atomically in one transaction.
    let upd;
    try {
    upd = await this.db.$transaction(async (tx) => {
      const mine = await tx.changeApproval.findFirst({ where: { changeId: id, approverId: u.sub, status: "PENDING" } });
      if (!mine && !isAdmin(u)) throw new ForbiddenException("Only a designated pending approver can decide this change");
      if (mine) await tx.changeApproval.update({ where: { id: mine.id }, data: { status, comment: dto.comment, decidedAt: new Date() } });
      const approvals = await tx.changeApproval.findMany({ where: { changeId: id } });
      const next = approvals.some((a) => a.status === "REJECTED") ? "REJECTED" : approvals.length && approvals.every((a) => a.status === "APPROVED") ? "APPROVED" : (isAdmin(u) && !mine ? status as any : "PENDING_APPROVAL");
      return tx.changeRequest.update({ where: { id, ...versionWhere(c) }, data: { status: next as any, version: { increment: 1 } }, include: this.inc });
    });
    } catch (e) { conflictOrThrow(e); }
    // Audited only after the transaction commits: a rollback leaves no misleading record.
    await this.audit.log(u.sub, status === "APPROVED" ? "CHANGE_APPROVED" : "CHANGE_REJECTED", "ChangeRequest", id, { comment: dto.comment }, req);
    return upd;
  }

  async remove(id: string, u?: JwtUser, req?: any) {
    await this.db.changeRequest.delete({ where: { id } });
    if (u) await this.audit.log(u.sub, "CHANGE_DELETED", "ChangeRequest", id, null, req);
    return { success: true };
  }
}
