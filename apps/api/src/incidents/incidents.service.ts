import { Injectable, BadRequestException, NotFoundException, ForbiddenException } from "@nestjs/common";
import { PrismaService } from "../prisma.service";
import { JwtUser, isManager, isAgent } from "../common/auth";
import { pagination, paged, TRANSITIONS, slaDeadlines, AuditService, NotificationService, upcomingHolidayKeys, versionWhere, conflictOrThrow } from "../common/helpers";
import { INCIDENT_STATUSES, PRIORITIES } from "../common/constants";
import { AssignIncidentDto, CommentDto, CreateIncidentDto, StatusIncidentDto, UpdateIncidentDto } from "../common/dtos";
import { assertAccess, history, myTeamIds, scrubInternalComments } from "./incident-access";
import { uploadRootDir, validateUploadFile, storedNameFor } from "./incident-upload";
import { getAttachmentStorage, AttachmentPathError } from "./attachment-storage";
import { findPolicy } from "./sla-policy";
import { WorkflowsService } from "../workflows/workflows.service";

/**
 * Incident business rules (extracted from IncidentsController, 10/10 Phase 2):
 * visibility scoping (employee own / agent own+team+untriaged / manager all),
 * staff-only assignment on create, SLA deadline computation, allowlisted
 * updates with per-field history, lifecycle transitions with timestamps and
 * notifications, escalation, comments/internal notes, attachments, soft delete.
 * The controller only routes HTTP (and performs the actual file download).
 */
@Injectable()
export class IncidentsService {
  constructor(private db: PrismaService, private audit: AuditService, private notify: NotificationService, private workflow: WorkflowsService) {}

  private incInclude = { category: true, reporter: { select: { id: true, firstName: true, lastName: true, email: true } }, assignee: { select: { id: true, firstName: true, lastName: true, email: true } }, team: true, problem: true, slaPolicy: true, comments: { include: { author: { select: { id: true, firstName: true, lastName: true } } } }, attachments: true, _count: { select: { comments: true, attachments: true } } };
  // Slimmer include for list endpoints (detail uses incInclude): avoids loading every comment/attachment per row.
  private incListInclude = { category: true, reporter: { select: { id: true, firstName: true, lastName: true, email: true } }, assignee: { select: { id: true, firstName: true, lastName: true, email: true } }, team: true, problem: true, slaPolicy: true, _count: { select: { comments: true, attachments: true } } };
  private SORT_FIELDS = ["createdAt", "updatedAt", "title", "priority", "status", "resolutionDueAt", "responseDueAt"];

  private enumOr400(field: string, value: any, allowed: readonly string[]) {
    if (value !== undefined && value !== null && value !== "" && !allowed.includes(value))
      throw new BadRequestException(`Invalid ${field}: ${value}. Allowed: ${allowed.join(", ")}`);
  }

  /**
   * Atomic read-then-write group (transaction-boundary audit, 2026-12-19): the guarded row
   * write and its history rows commit together, so a history failure can no longer leave a
   * committed update without its audit trail. Notifications and the audit log stay after
   * commit (a lost notification is recoverable; a lost history row is not).
   */
  private tx<T>(fn: (tx: any) => Promise<T>): Promise<T> {
    return this.db.$transaction(fn as any) as Promise<T>;
  }

  async list(q: any, u: JwtUser) {
    const { skip, take, page, limit } = pagination(q); const where: any = { deletedAt: null };
    if (!isManager(u) && !u.roles.includes("AGENT")) where.reporterId = u.sub;
    else if (u.roles.includes("AGENT") && !isManager(u)) {
      if (q.mine === "true") where.assigneeId = u.sub;
      else {
        const teams = await myTeamIds(this.db, u);
        where.AND = [{ OR: [{ assigneeId: u.sub }, { reporterId: u.sub }, { teamId: { in: teams } }, { assigneeId: null, teamId: null }] }];
      }
    }
    this.enumOr400("status", q.status, INCIDENT_STATUSES); this.enumOr400("priority", q.priority, PRIORITIES);
    if (q.status) where.status = q.status; if (q.priority) where.priority = q.priority;
    if (q.categoryId) where.categoryId = q.categoryId; if (q.assigneeId) where.assigneeId = q.assigneeId; if (q.teamId) where.teamId = q.teamId;
    if (q.search) where.OR = [{ title: { contains: q.search, mode: "insensitive" } }, { description: { contains: q.search, mode: "insensitive" } }];
    if (q.overdue === "true") where.resolutionDueAt = { lt: new Date() };
    if (q.dateFrom || q.dateTo) where.createdAt = { ...(q.dateFrom ? { gte: new Date(q.dateFrom) } : {}), ...(q.dateTo ? { lte: new Date(q.dateTo) } : {}) };
    const order: any = {}; const rawSort = (q.sort || "-createdAt").replace("-", ""); const s = this.SORT_FIELDS.includes(rawSort) ? rawSort : "createdAt"; order[s] = q.sort?.startsWith("-") || !q.sort ? "desc" : "asc";
    const [data, total] = await Promise.all([this.db.incident.findMany({ where, skip, take, orderBy: order, include: this.incListInclude }), this.db.incident.count({ where })]);
    return paged(data, total, page, limit);
  }

  async create(dto: CreateIncidentDto, u: JwtUser, req: any) {
    if (!dto.title?.trim()) throw new BadRequestException("title required");
    if (!dto.description?.trim()) throw new BadRequestException("description required");
    this.enumOr400("priority", dto.priority, PRIORITIES); this.enumOr400("urgency", dto.urgency, PRIORITIES); this.enumOr400("impact", dto.impact, PRIORITIES);
    // Employees create UNASSIGNED incidents — assignment is a staff workflow action, not a reporter input.
    const isStaff = isAgent(u);
    if (!isStaff) { dto.assigneeId = undefined; dto.teamId = undefined; }
    if (dto.categoryId && !(await this.db.incidentCategory.findUnique({ where: { id: dto.categoryId } }))) throw new BadRequestException("categoryId does not exist");
    if (dto.teamId && !(await this.db.team.findUnique({ where: { id: dto.teamId } }))) throw new BadRequestException("teamId does not exist");
    if (dto.assigneeId && !(await this.db.user.findFirst({ where: { id: dto.assigneeId, deletedAt: null } }))) throw new BadRequestException("assigneeId does not exist");
    if (dto.assigneeId && dto.teamId && !(await this.db.teamMember.findFirst({ where: { teamId: dto.teamId, userId: dto.assigneeId } }))) throw new BadRequestException("assigneeId is not a member of teamId");
    const policy = await findPolicy(this.db, dto.priority || "MEDIUM", dto.categoryId);
    const now = new Date(); const due = slaDeadlines(policy, now, await upcomingHolidayKeys(this.db, now));
    const inc = await this.db.incident.create({ data: { title: dto.title, description: dto.description, categoryId: dto.categoryId, priority: (dto.priority || "MEDIUM") as any, urgency: (dto.urgency || dto.priority || "MEDIUM") as any, impact: (dto.impact || dto.priority || "MEDIUM") as any, reporterId: u.sub, assigneeId: dto.assigneeId, teamId: dto.teamId, slaPolicyId: policy?.id, ...due }, include: this.incInclude });
    await history(this.db, inc.id, u.sub, "CREATED");
    if (dto.assigneeId) { await history(this.db, inc.id, u.sub, "ASSIGNED", "assigneeId", "", dto.assigneeId); await this.notify.create(dto.assigneeId, "INCIDENT_ASSIGNED", `Assigned: ${inc.title}`, "You were assigned an incident", "/incidents/" + inc.id); }
    await this.audit.log(u.sub, "INCIDENT_CREATED", "Incident", inc.id, { title: dto.title }, req);
    // Automation runs after the business write; a workflow failure never fails the request.
    await this.workflow.dispatch("incident.created", { entityType: "Incident", entityId: inc.id, eventKey: "created", actorId: u.sub,
      context: { priority: inc.priority, category: inc.category?.name, teamId: inc.teamId ?? undefined } }).catch(() => {});
    return inc;
  }

  async related(id: string, u: JwtUser) {
    const inc = await assertAccess(this.db, u, id);
    const rows = await this.db.incident.findMany({ where: { deletedAt: null, id: { not: id }, OR: [{ categoryId: inc.categoryId }, { title: { contains: inc.title.split(" ")[0], mode: "insensitive" } }] }, take: 5, include: this.incInclude });
    const data = rows.map(r => scrubInternalComments(r, u));
    return paged(data, data.length, 1, 5); // fixed top-5 derived list, enveloped like every other list
  }

  async get(id: string, u: JwtUser) {
    if (id === "related") throw new NotFoundException();
    await assertAccess(this.db, u, id); // single access rule shared by detail/update/assign/comments/downloads
    const inc = await this.db.incident.findFirst({ where: { id, deletedAt: null }, include: { ...this.incInclude, history: { include: { actor: { select: { id: true, firstName: true, lastName: true } } }, orderBy: { createdAt: "desc" } }, aiPredictions: { orderBy: { createdAt: "desc" }, take: 5 } } });
    if (!inc) throw new NotFoundException("Incident not found");
    return scrubInternalComments(inc, u);
  }

  async update(id: string, dto: UpdateIncidentDto, u: JwtUser, req: any) {
    const inc = await assertAccess(this.db, u, id);
    if (!isManager(u) && inc.assigneeId !== u.sub && inc.reporterId !== u.sub) throw new ForbiddenException();
    const allowed = ["title", "description", "categoryId", "priority", "urgency", "impact", "teamId", "problemId", "changeId", "serviceRequestId", "assetId", "kbArticleId"];
    this.enumOr400("priority", dto.priority, PRIORITIES); this.enumOr400("urgency", dto.urgency, PRIORITIES); this.enumOr400("impact", dto.impact, PRIORITIES);
    // A bad link id must be a 400, not a Prisma foreign-key 500.
    for (const [field, model] of Object.entries({ problemId: "problem", changeId: "changeRequest", serviceRequestId: "serviceRequest", assetId: "asset", kbArticleId: "knowledgeArticle" })) {
      const v = (dto as any)[field];
      if (v === null || v === undefined) continue;
      const found = await (this.db as any)[model].findUnique({ where: { id: v }, select: { id: true } });
      if (!found) throw new BadRequestException(`${field}: ${v} not found`);
    }
    const data: any = {}; for (const k of allowed) if ((dto as any)[k] !== undefined) data[k] = (dto as any)[k];
    let upd;
    try {
      upd = await this.tx(async (tx) => {
        const updated = await tx.incident.update({ where: { id, ...versionWhere(inc) }, data: { ...data, version: { increment: 1 } }, include: this.incInclude });
        for (const k of Object.keys(data)) if (String((inc as any)[k]) !== String(data[k])) await history(tx, id, u.sub, "UPDATED", k, String((inc as any)[k] ?? ""), String(data[k]));
        return updated;
      });
    } catch (e) { conflictOrThrow(e); }
    await this.audit.log(u.sub, "INCIDENT_UPDATED", "Incident", id, data, req);
    if (data.priority !== undefined && String(data.priority) !== String(inc.priority)) await this.workflow.dispatch("incident.priority_changed", { entityType: "Incident", entityId: id, eventKey: `priority:${data.priority}`, actorId: u.sub, context: { priority: data.priority, teamId: inc.teamId ?? undefined } }).catch(() => {});
    return scrubInternalComments(upd, u);  }

  async assign(id: string, dto: AssignIncidentDto, u: JwtUser, req: any) {
    const inc = await assertAccess(this.db, u, id);
    let upd;
    try {
      upd = await this.tx(async (tx) => {
        const updated = await tx.incident.update({ where: { id, ...versionWhere(inc) }, data: { assigneeId: dto.assigneeId, teamId: dto.teamId || inc.teamId, status: inc.status === "OPEN" ? "ASSIGNED" : inc.status, version: { increment: 1 } }, include: this.incInclude });
        await history(tx, id, u.sub, "ASSIGNED", "assigneeId", inc.assigneeId || "", dto.assigneeId || "");
        return updated;
      });
    } catch (e) { conflictOrThrow(e); }
    if (dto.assigneeId) await this.notify.create(dto.assigneeId, "INCIDENT_ASSIGNED", `Assigned: ${inc.title}`, "You were assigned an incident", "/incidents/" + id);
    await this.audit.log(u.sub, "INCIDENT_ASSIGNED", "Incident", id, { assigneeId: dto.assigneeId }, req); return scrubInternalComments(upd, u);
  }

  async setStatus(id: string, dto: StatusIncidentDto, u: JwtUser, req: any) {
    const inc = await assertAccess(this.db, u, id);
    const allowed = TRANSITIONS[inc.status] || [];
    if (!allowed.includes(dto.status)) throw new BadRequestException(`Transition ${inc.status} -> ${dto.status} not allowed. Allowed: ${allowed.join(", ")}`);
    const data: any = { status: dto.status };
    if (dto.status === "RESOLVED" || dto.status === "CLOSED") { data.resolvedAt = inc.resolvedAt || new Date(); if (dto.status === "CLOSED") data.closedAt = new Date(); }
    if (dto.status === "REOPENED") { data.reopenedCount = { increment: 1 }; data.resolvedAt = null; data.closedAt = null; }
    if (dto.status === "IN_PROGRESS" && !inc.respondedAt) data.respondedAt = new Date();
    data.version = { increment: 1 };
    let upd;
    try {
      upd = await this.tx(async (tx) => {
        const updated = await tx.incident.update({ where: { id, ...versionWhere(inc) }, data, include: this.incInclude });
        await history(tx, id, u.sub, "STATUS_CHANGED", "status", inc.status, dto.status);
        return updated;
      });
    } catch (e) { conflictOrThrow(e); }
    const targets = [inc.reporterId, inc.assigneeId].filter(x => x && x !== u.sub);
    for (const t of [...new Set(targets)]) await this.notify.create(t!, "INCIDENT_STATUS", `${inc.title} → ${dto.status}`, "Status changed", "/incidents/" + id);
    await this.audit.log(u.sub, "INCIDENT_STATUS_CHANGED", "Incident", id, { from: inc.status, to: dto.status }, req);
    await this.workflow.dispatch("incident.status_changed", { entityType: "Incident", entityId: id, eventKey: `status:${dto.status}`, actorId: u.sub, context: { priority: inc.priority, status: dto.status, teamId: inc.teamId ?? undefined } }).catch(() => {});
    return scrubInternalComments(upd, u);
  }

  async escalate(id: string, u: JwtUser, req?: any) {
    const inc = await assertAccess(this.db, u, id);
    const order = ["LOW", "MEDIUM", "HIGH", "CRITICAL"]; const idx = order.indexOf(inc.priority);
    const next = order[Math.min(3, idx + 1)];
    let upd;
    try {
      upd = await this.tx(async (tx) => {
        const updated = await tx.incident.update({ where: { id, ...versionWhere(inc) }, data: { priority: next as any, version: { increment: 1 } }, include: this.incInclude });
        await history(tx, id, u.sub, "ESCALATED", "priority", inc.priority, next);
        return updated;
      });
    } catch (e) { conflictOrThrow(e); }
    await this.audit.log(u.sub, "INCIDENT_ESCALATED", "Incident", id, { from: inc.priority, to: next }, req);
    return scrubInternalComments(upd, u);
  }

  async comment(id: string, dto: CommentDto, u: JwtUser, req?: any) {
    const inc = await assertAccess(this.db, u, id);
    if (!dto.body?.trim()) throw new BadRequestException("body required");
    if (dto.isInternal && !isAgent(u)) throw new ForbiddenException("Internal notes require agent role");
    const c = await this.db.incidentComment.create({ data: { incidentId: id, authorId: u.sub, body: dto.body, isInternal: !!dto.isInternal }, include: { author: { select: { id: true, firstName: true, lastName: true } } } });
    await history(this.db, id, u.sub, dto.isInternal ? "INTERNAL_NOTE" : "COMMENT");
    const other = inc.assigneeId === u.sub ? inc.reporterId : inc.assigneeId;
    if (other) await this.notify.create(other, "INCIDENT_COMMENT", `Comment on ${inc.title}`, dto.body?.slice(0, 120), "/incidents/" + id);
    await this.audit.log(u.sub, dto.isInternal ? "INCIDENT_INTERNAL_NOTE_ADDED" : "INCIDENT_COMMENT_ADDED", "Incident", id, { commentId: c.id }, req);
    return c;
  }

  async getHistory(id: string, u: JwtUser) {
    await assertAccess(this.db, u, id);
    const data = await this.db.incidentHistory.findMany({ where: { incidentId: id }, include: { actor: { select: { id: true, firstName: true, lastName: true } } }, orderBy: { createdAt: "desc" } });
    return paged(data, data.length, 1, Math.max(1, data.length));
  }

  /**
   * Unified ITSM timeline: every event and linked record for one incident in a
   * single access-checked feed - history, comments/internal notes, attachments,
   * SLA events, AI predictions, and the linked problem/change/request/asset/KB
   * article - newest first. Internal notes are hidden from non-staff exactly as
   * in the detail endpoint.
   */
  async timeline(id: string, u: JwtUser, limit = 100) {
    await assertAccess(this.db, u, id);
    const person = { select: { id: true, firstName: true, lastName: true } };
    const inc = await this.db.incident.findFirst({ where: { id, deletedAt: null }, include: {
      reporter: person, assignee: person, team: true, category: true,
      problem: true, change: true, serviceRequest: true, asset: true, kbArticle: true,
      history: { include: { actor: person }, orderBy: { createdAt: "asc" } },
      comments: { include: { author: person }, orderBy: { createdAt: "asc" } },
      attachments: { include: { uploadedBy: person }, orderBy: { createdAt: "asc" } },
      slaEvents: { orderBy: { createdAt: "asc" } },
      aiPredictions: { orderBy: { createdAt: "asc" } },
    } });
    if (!inc) throw new NotFoundException("Incident not found");
    const staff = isAgent(u);
    const name = (p: any) => p ? `${p.firstName} ${p.lastName}`.trim() : "System";
    const events: any[] = [{ type: "INCIDENT_CREATED", at: inc.createdAt, actor: name(inc.reporter), summary: `Incident created: ${inc.title}` }];
    for (const h of inc.history) events.push({ type: "HISTORY", at: h.createdAt, actor: name(h.actor), summary: h.field ? `${h.action} ${h.field}: ${h.oldValue || "-"} -> ${h.newValue || "-"}` : h.action });
    for (const c of inc.comments) { if (c.isInternal && !staff) continue; events.push({ type: c.isInternal ? "INTERNAL_NOTE" : "COMMENT", at: c.createdAt, actor: name(c.author), summary: c.body.length > 200 ? c.body.slice(0, 200) + "..." : c.body }); }
    for (const a of inc.attachments) events.push({ type: "ATTACHMENT", at: a.createdAt, actor: name(a.uploadedBy), summary: `Attached ${a.fileName} (${a.mimeType})` });
    for (const s of inc.slaEvents) events.push({ type: "SLA", at: s.createdAt, summary: `SLA ${s.type}${s.dueAt ? ` (due ${s.dueAt.toISOString()})` : ""}` });
    for (const p of inc.aiPredictions) events.push({ type: "AI", at: p.createdAt, summary: `AI ${p.type} via ${p.provider}` });
    const links: any = {};
    if (inc.problem) { links.problem = { id: inc.problem.id, title: inc.problem.title, status: inc.problem.status }; events.push({ type: "PROBLEM", at: inc.problem.createdAt, summary: `Problem: ${inc.problem.title} [${inc.problem.status}]` }); }
    if (inc.change) { links.change = { id: inc.change.id, title: inc.change.title, status: inc.change.status }; events.push({ type: "CHANGE", at: inc.change.createdAt, summary: `Change: ${inc.change.title} [${inc.change.status}]` }); }
    if (inc.serviceRequest) { links.serviceRequest = { id: inc.serviceRequest.id, title: inc.serviceRequest.title, status: inc.serviceRequest.status }; events.push({ type: "SERVICE_REQUEST", at: inc.serviceRequest.createdAt, summary: `Service request: ${inc.serviceRequest.title} [${inc.serviceRequest.status}]` }); }
    if (inc.asset) { links.asset = { id: inc.asset.id, name: inc.asset.name, status: inc.asset.status }; events.push({ type: "ASSET", at: inc.asset.createdAt, summary: `Asset: ${inc.asset.name} [${inc.asset.status}]` }); }
    if (inc.kbArticle) { links.kbArticle = { id: inc.kbArticle.id, title: inc.kbArticle.title, status: inc.kbArticle.status }; events.push({ type: "KNOWLEDGE", at: inc.kbArticle.createdAt, summary: `Knowledge: ${inc.kbArticle.title}` }); }
    events.sort((a, b) => +new Date(b.at) - +new Date(a.at));
    return { incidentId: inc.id, title: inc.title, status: inc.status, links, events: events.slice(0, Math.min(500, Math.max(1, limit))) };
  }

  async upload(id: string, file: any, u: JwtUser, req?: any) {
    await assertAccess(this.db, u, id);
    validateUploadFile(file);
    const stored = storedNameFor(file.originalname);
    await getAttachmentStorage().put(stored, file.buffer, file.mimetype);
    const att = await this.db.incidentAttachment.create({ data: { incidentId: id, uploadedById: u.sub, fileName: file.originalname, storedName: stored, mimeType: file.mimetype, sizeBytes: file.size } });
    await this.audit.log(u.sub, "INCIDENT_ATTACHMENT_UPLOADED", "Incident", id, { attachmentId: att.id, fileName: file.originalname, sizeBytes: file.size }, req);
    return att;
  }

  /** Resolve (and authorise) a download without touching the HTTP response: storage + access checks live here, streaming in the controller. */
  async resolveDownload(id: string, attId: string, u: JwtUser) {
    await assertAccess(this.db, u, id);
    const att = await this.db.incidentAttachment.findFirst({ where: { id: attId, incidentId: id } }); if (!att) throw new NotFoundException();
    const storage = getAttachmentStorage();
    try {
      if (!(await storage.exists(att.storedName))) throw new NotFoundException("File missing in storage");
      const opened = await storage.open(att.storedName);
      return { ...opened, fileName: att.fileName, mimeType: att.mimeType };
    } catch (e) {
      if (e instanceof AttachmentPathError) throw new ForbiddenException("Invalid attachment path");
      throw e;
    }
  }

  async remove(id: string, u: JwtUser, req: any) {
    const inc = await assertAccess(this.db, u, id);
    try { await this.db.incident.update({ where: { id, ...versionWhere(inc) }, data: { deletedAt: new Date(), version: { increment: 1 } } }); }
    catch (e) { conflictOrThrow(e); }
    await this.audit.log(u.sub, "INCIDENT_DELETED", "Incident", id, null, req); return { success: true };
  }
}
