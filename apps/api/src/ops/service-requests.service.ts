import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma.service";
import { JwtUser, isAdmin, isManager } from "../common/auth";
import { pagination, paged, AuditService, NotificationService, versionWhere, conflictOrThrow } from "../common/helpers";
import { ApproveDto, CreateServiceRequestDto, UpdateServiceRequestDto } from "../common/dtos";
import { srInclude } from "./sr-include";

@Injectable() export class ServiceRequestsService {
  constructor(private db: PrismaService, private audit: AuditService, private notify: NotificationService) {}

  /** Approvers must exist, be active, be MANAGER/SUPER_ADMIN, and not be the requester. */
  async assertValidApprover(approverId: string, requesterId: string) {
    if (approverId === requesterId) throw new BadRequestException("Requester cannot be their own approver");
    const ap = await this.db.user.findFirst({ where: { id: approverId, deletedAt: null, isActive: true }, include: { userRoles: { include: { role: true } } } });
    if (!ap) throw new BadRequestException("approverId does not exist");
    const roles = ap.userRoles.map(r => r.role.name);
    if (!roles.includes("MANAGER") && !roles.includes("SUPER_ADMIN")) throw new BadRequestException("Approver must hold MANAGER or SUPER_ADMIN role");
  }

  /** Record an approval decision and flip the request status in one transaction. */
  async recordDecision(id: string, status: "APPROVED" | "REJECTED", comment: string | undefined, actorId: string, isAdminActor: boolean) {
    try {
      return await this.db.$transaction(async tx => {
        const decided = await tx.serviceRequestApproval.updateMany({ where: { serviceRequestId: id, approverId: actorId, status: "PENDING" }, data: { status, comment, decidedAt: new Date() } });
        if (decided.count === 0 && !isAdminActor) throw new ForbiddenException("No pending approval assigned to you for this request");
        const cur = await tx.serviceRequest.findUnique({ where: { id } });
        return tx.serviceRequest.update({ where: { id, ...versionWhere(cur) }, data: { status: status as any, version: { increment: 1 } }, include: srInclude });
      });
    } catch (e) { conflictOrThrow(e); }
  }

  async list(q: any, u: JwtUser) {
    const { skip, take, page, limit } = pagination(q); const where: any = {};
    if (!isManager(u) && !u.roles.includes("AGENT")) where.requesterId = u.sub;
    if (q.status) where.status = q.status; if (q.category) where.category = q.category;
    if (q.search) where.OR = [{ title: { contains: q.search, mode: "insensitive" } }, { description: { contains: q.search, mode: "insensitive" } }];
    const [data, total] = await Promise.all([this.db.serviceRequest.findMany({ where, skip, take, orderBy: { createdAt: "desc" }, include: srInclude }), this.db.serviceRequest.count({ where })]);
    return paged(data, total, page, limit);
  }

  async create(dto: CreateServiceRequestDto, u: JwtUser, req: any) {
    // A catalog item prefills category/priority/team and can require an approval route.
    const catalog = dto.catalogItemId ? await this.db.serviceCatalogItem.findFirst({ where: { id: dto.catalogItemId, isActive: true } }) : null;
    if (dto.catalogItemId && !catalog) throw new BadRequestException("catalogItemId does not exist or is inactive");
    const teamId = dto.teamId || catalog?.fulfillmentTeamId || null;
    let approverId = dto.approverId || null;
    if (catalog?.requiresApproval && !approverId) {
      // Auto-route to the fulfillment team manager, else the requester's own team manager.
      const team = teamId ? await this.db.team.findUnique({ where: { id: teamId } }) : (await this.db.teamMember.findFirst({ where: { userId: u.sub }, include: { team: true } }))?.team;
      approverId = team?.managerId || null;
      if (!approverId) throw new BadRequestException("This catalog service requires an approver, but no team manager is configured");
    }
    if (approverId) await this.assertValidApprover(approverId, u.sub);
    const sr = await this.db.serviceRequest.create({ data: { title: dto.title, description: dto.description, category: dto.category || catalog?.category || "General", priority: (dto.priority || catalog?.defaultPriority || "MEDIUM") as any, requesterId: u.sub, approverId, assigneeId: dto.assigneeId, teamId, catalogItemId: catalog?.id, dueAt: dto.dueAt ? new Date(dto.dueAt) : null, status: approverId ? "PENDING_APPROVAL" : "OPEN" }, include: srInclude });
    if (approverId) { await this.db.serviceRequestApproval.create({ data: { serviceRequestId: sr.id, approverId } }); await this.notify.create(approverId, "SR_APPROVAL", `Approval needed: ${sr.title}`, "Service request awaiting approval", "/service-requests"); }
    await this.audit.log(u.sub, "SERVICE_REQUEST_CREATED", "ServiceRequest", sr.id, { title: sr.title, catalogItemId: catalog?.id }, req);
    return sr;
  }

  async get(id: string, u: JwtUser) {
    const sr = await this.db.serviceRequest.findUnique({ where: { id }, include: srInclude }); if (!sr) throw new NotFoundException();
    // No blanket AGENT access: staff reach a request as assignee/approver (or manager/admin).
    if (!isManager(u) && sr.requesterId !== u.sub && sr.assigneeId !== u.sub && sr.approverId !== u.sub) throw new ForbiddenException();
    return sr;
  }

  async update(id: string, dto: UpdateServiceRequestDto, u: JwtUser, req?: any) {
    const sr = await this.get(id, u);
    const isStaff = isManager(u) || sr.assigneeId === u.sub || sr.approverId === u.sub;
    // Requesters may only edit descriptive fields on still-open requests — never status/assignment/approver (self-approval escalation).
    const fields = isStaff ? ["title", "description", "category", "priority", "status", "assigneeId", "teamId", "fulfillmentNotes", "approverId"] : ["title", "description", "category", "priority"];
    if (!isStaff && !["OPEN", "PENDING_APPROVAL"].includes(sr.status)) throw new ForbiddenException("Requester can only edit while OPEN/PENDING_APPROVAL");
    const data: any = {}; for (const k of fields) if ((dto as any)[k] !== undefined) data[k] = (dto as any)[k];
    // Approval-decision statuses may only be set by the approve workflow — never by generic PATCH.
    if (["APPROVED", "REJECTED", "PENDING_APPROVAL"].includes(data.status)) throw new ForbiddenException("Approval status can only change via POST /service-requests/:id/approve");
    if (data.approverId && data.approverId !== sr.approverId) await this.assertValidApprover(data.approverId, sr.requesterId);
    if (data.status === "FULFILLED") data.fulfilledAt = new Date();
    let upd;
    try { upd = await this.db.serviceRequest.update({ where: { id, ...versionWhere(sr) }, data: { ...data, version: { increment: 1 } }, include: srInclude }); }
    catch (e) { conflictOrThrow(e); }
    await this.audit.log(u.sub, "SERVICE_REQUEST_UPDATED", "ServiceRequest", id, data, req);
    return upd;
  }

  async approve(id: string, dto: ApproveDto, u: JwtUser, req: any) {
    const sr = await this.db.serviceRequest.findUnique({ where: { id } }); if (!sr) throw new NotFoundException();
    // Designated-approver rule: a manager who is not the designated approver cannot approve on their behalf (SUPER_ADMIN excepted).
    if (sr.approverId && sr.approverId !== u.sub && !isAdmin(u)) throw new ForbiddenException("Only the designated approver can decide this request");
    if (!sr.approverId && !isManager(u)) throw new ForbiddenException("Only approver/manager");
    const status = dto.action === "reject" ? "REJECTED" : "APPROVED";
    // Approval record + status flip atomically (recordDecision).
    const upd = await this.recordDecision(id, status, dto.comment, u.sub, isAdmin(u));
    await this.notify.create(sr.requesterId, "SR_APPROVAL_DECISION", `Request ${status.toLowerCase()}: ${sr.title}`, dto.comment, "/service-requests");
    const auditAction = status === "APPROVED" ? "SERVICE_REQUEST_APPROVED" : "SERVICE_REQUEST_REJECTED";
    await this.audit.log(u.sub, auditAction, "ServiceRequest", id, { comment: dto.comment }, req);
    return upd;
  }

  async remove(id: string, u?: JwtUser, req?: any) { await this.db.serviceRequest.delete({ where: { id } }); if (u) await this.audit.log(u.sub, "SERVICE_REQUEST_DELETED", "ServiceRequest", id, null, req); return { success: true }; }
}
