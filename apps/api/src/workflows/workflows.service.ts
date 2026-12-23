import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { createHash } from "crypto";
import { PrismaService } from "../prisma.service";
import { AuditService, NotificationService } from "../common/helpers";
import { EmailService } from "../common/email.service";
import { JwtUser } from "../common/auth";
import { metrics } from "../common/metrics";
import { pagination, paged, versionWhere } from "../common/helpers";
import {
  MAX_ATTEMPTS, MAX_DEPTH, matchesConditions, validateWorkflowDefinition,
  WorkflowAction, WorkflowTrigger,
} from "./workflow.types";

export type WorkflowEvent = {
  entityType?: string;
  entityId?: string;
  /** Distinguishes two events of the same trigger on the same entity (e.g. a status value). */
  eventKey: string;
  actorId?: string;
  context?: Record<string, unknown>;
  depth?: number;
};

/** One level more severe, capped at CRITICAL - used by escalate_incident. */
const NEXT_PRIORITY: Record<string, string> = { LOW: "MEDIUM", MEDIUM: "HIGH", HIGH: "CRITICAL", CRITICAL: "CRITICAL" };
/** A configuration/data error that retrying cannot fix (vs a transient DB/email failure). */
class PermanentActionError extends Error {}

/**
 * Workflow automation (v1.0 Phase 2).
 *
 * Rules are data validated against allowlists; actions are a fixed switch, so no
 * user-supplied code can run. Execution is idempotent per (rule, event), retried,
 * bounded by depth, and recorded in WorkflowRun. A workflow failure is logged and
 * never fails the business request that triggered it.
 */
@Injectable()
export class WorkflowsService {
  constructor(private db: PrismaService, private audit: AuditService, private notify: NotificationService, private email: EmailService) {}

  // ---------- rule management ----------
  async listRules(q: any) {
    const p = pagination(q);
    const where: any = { ...(q.trigger ? { trigger: q.trigger } : {}), ...(q.enabled !== undefined ? { enabled: q.enabled === "true" } : {}) };
    const [data, total] = await Promise.all([
      this.db.workflowRule.findMany({ where, skip: p.skip, take: p.take, orderBy: { createdAt: "desc" }, include: { createdBy: { select: { id: true, firstName: true, lastName: true } }, _count: { select: { runs: true } } } }),
      this.db.workflowRule.count({ where }),
    ]);
    return paged(data, total, p.page, p.limit);
  }
  async getRule(id: string) {
    const rule = await this.db.workflowRule.findUnique({ where: { id }, include: { createdBy: { select: { id: true, firstName: true, lastName: true } } } });
    if (!rule) throw new NotFoundException("Workflow rule not found");
    return rule;
  }
  private definition(dto: any) {
    const errors = validateWorkflowDefinition({ trigger: dto.trigger, conditions: dto.conditions, actions: dto.actions });
    if (errors.length) throw new BadRequestException(`Invalid workflow: ${errors.join("; ")}`);
  }
  async createRule(dto: any, u: JwtUser, req: any) {
    this.definition(dto);
    const rule = await this.db.workflowRule.create({ data: { name: dto.name, description: dto.description, trigger: dto.trigger, conditions: dto.conditions ?? [], actions: dto.actions, enabled: dto.enabled !== false, createdById: u.sub } });
    await this.audit.log(u.sub, "WORKFLOW_CREATED", "WorkflowRule", rule.id, { name: rule.name, trigger: rule.trigger }, req);
    return rule;
  }
  async updateRule(id: string, dto: any, u: JwtUser, req: any) {
    const existing = await this.getRule(id);
    if (dto.trigger !== undefined || dto.actions !== undefined || dto.conditions !== undefined) {
      this.definition({ trigger: dto.trigger ?? existing.trigger, conditions: dto.conditions ?? existing.conditions, actions: dto.actions ?? existing.actions });
    }
    // Optimistic concurrency: two admins editing the same rule cannot silently overwrite each other.
    const claimed = await this.db.workflowRule.updateMany({
      where: { id, ...versionWhere(existing) },
      data: { name: dto.name, description: dto.description, trigger: dto.trigger, conditions: dto.conditions, actions: dto.actions, enabled: dto.enabled, version: { increment: 1 } },
    });
    if (claimed.count === 0) throw new ConflictException("This workflow rule was modified concurrently. Reload it and retry.");
    await this.audit.log(u.sub, "WORKFLOW_UPDATED", "WorkflowRule", id, dto, req);
    return this.getRule(id);
  }
  async removeRule(id: string, u: JwtUser, req: any) {
    await this.getRule(id);
    await this.db.workflowRule.delete({ where: { id } });
    await this.audit.log(u.sub, "WORKFLOW_DELETED", "WorkflowRule", id, {}, req);
    return { success: true };
  }
  async listRuns(q: any) {
    const p = pagination(q);
    const where: any = { ...(q.ruleId ? { ruleId: q.ruleId } : {}), ...(q.status ? { status: q.status } : {}) };
    const [data, total] = await Promise.all([
      this.db.workflowRun.findMany({ where, skip: p.skip, take: p.take, orderBy: { createdAt: "desc" }, include: { rule: { select: { id: true, name: true, trigger: true } } } }),
      this.db.workflowRun.count({ where }),
    ]);
    return paged(data, total, p.page, p.limit);
  }

  // ---------- execution ----------
  /**
   * Run every enabled rule for an event. Never throws: the caller's business
   * action has already succeeded and must not be rolled back by automation.
   */
  async dispatch(trigger: WorkflowTrigger, event: WorkflowEvent) {
    const depth = event.depth ?? 0;
    const summary = { trigger, matched: 0, succeeded: 0, failed: 0, skipped: 0, depthLimited: depth >= MAX_DEPTH };
    if (summary.depthLimited) return summary;
    try {
      const rules = await this.db.workflowRule.findMany({ where: { trigger, enabled: true } });
      const context = { ...(event.context ?? {}), entityType: event.entityType, entityId: event.entityId };
      for (const rule of rules) {
        if (!matchesConditions(rule.conditions, context)) continue;
        summary.matched++;
        const key = createHash("sha256").update(`${rule.id}:${trigger}:${event.entityType ?? ""}:${event.entityId ?? ""}:${event.eventKey}`).digest("hex");
        let run: any;
        try {
          run = await this.db.workflowRun.create({ data: { ruleId: rule.id, trigger, entityType: event.entityType, entityId: event.entityId, depth, idempotencyKey: key, context: context as any, startedAt: new Date() } });
        } catch { summary.skipped++; continue; } // unique key: this event already ran for this rule
        const log: any[] = [];
        let status = "SUCCEEDED", error: string | undefined, attempts = 0;
        for (const action of (rule.actions as unknown as WorkflowAction[])) {
          let ok = false, permanent = false;
          for (let attempt = 1; attempt <= MAX_ATTEMPTS && !ok; attempt++) {
            attempts++;
            try { await this.runAction(action, { rule, event, depth }); log.push({ action: action.type, attempt, ok: true }); ok = true; }
            catch (e: any) {
              error = String(e?.message || e);
              log.push({ action: action.type, attempt, ok: false, error });
              // A bad rule/event cannot be fixed by retrying: stop and mark FAILED, not DEAD_LETTER.
              if (e instanceof PermanentActionError) { permanent = true; break; }
            }
          }
          if (!ok) { status = permanent ? "FAILED" : "DEAD_LETTER"; break; }
        }
        await this.db.workflowRun.update({ where: { id: run.id }, data: { status: status as any, attempts, log: log as any, error, finishedAt: new Date() } });
        metrics.counter("workflow_runs_total", "Workflow runs by terminal status", { status });
        if (status === "SUCCEEDED") summary.succeeded++; else summary.failed++;
      }
    } catch { /* automation must never break the caller */ }
    return summary;
  }

  /**
   * Version-guarded incident mutation for workflow actions: the row write, its
   * history entry and its audit entry commit in one transaction. A concurrent user
   * edit can never be overwritten (the version no longer matches, the executor
   * retries and re-reads), and a privileged automation change can never exist
   * without both its history and its audit trail. Unlike the interactive path's
   * best-effort audit, a failed audit here rolls the mutation back - the retry loop
   * then either succeeds or dead-letters with the incident untouched.
   */
  private async mutateIncident(
    incidentId: string,
    actorId: string | undefined,
    rule: any,
    plan: (inc: any) => { data: any; action: string; field: string; oldValue: string; newValue: string },
  ) {
    await this.db.$transaction(async (tx: any) => {
      const inc = await tx.incident.findUnique({ where: { id: incidentId }, select: { id: true, version: true, priority: true, teamId: true } });
      if (!inc) throw new PermanentActionError("incident not found");
      const { data, action, field, oldValue, newValue } = plan(inc);
      const claimed = await tx.incident.updateMany({ where: { id: incidentId, ...versionWhere(inc) }, data: { ...data, version: { increment: 1 } } });
      if (claimed.count === 0) throw new Error("incident modified concurrently - retrying");
      await tx.incidentHistory.create({ data: { incidentId, actorId: actorId ?? null, action, field, oldValue, newValue } });
      await tx.auditLog.create({ data: { actorId: actorId ?? undefined, action: "WORKFLOW_INCIDENT_UPDATED", resource: "Incident", resourceId: incidentId, metadata: { ruleId: rule?.id, ruleName: rule?.name, trigger: rule?.trigger, workflowAction: action, field, oldValue, newValue } } });
    });
  }

  private async runAction(action: WorkflowAction, ctx: { rule: any; event: WorkflowEvent; depth: number }) {
    const incidentId = ctx.event.entityType === "Incident" ? ctx.event.entityId : undefined;
    const params = action.params ?? {};
    switch (action.type) {
      case "assign_team":
        if (!incidentId) throw new PermanentActionError("assign_team needs an Incident event");
        await this.mutateIncident(incidentId, ctx.event.actorId, ctx.rule, (inc) => ({ data: { teamId: params.teamId as string }, action: "WORKFLOW_TEAM_ASSIGNED", field: "teamId", oldValue: inc.teamId ?? "", newValue: String(params.teamId) }));
        return;
      case "set_priority":
        if (!incidentId) throw new PermanentActionError("set_priority needs an Incident event");
        await this.mutateIncident(incidentId, ctx.event.actorId, ctx.rule, (inc) => ({ data: { priority: params.priority as any }, action: "WORKFLOW_PRIORITY_CHANGED", field: "priority", oldValue: inc.priority, newValue: String(params.priority) }));
        return;
      case "escalate_incident": {
        if (!incidentId) throw new PermanentActionError("escalate_incident needs an Incident event");
        await this.mutateIncident(incidentId, ctx.event.actorId, ctx.rule, (inc) => ({ data: { priority: NEXT_PRIORITY[inc.priority] as any }, action: "WORKFLOW_ESCALATED", field: "priority", oldValue: inc.priority, newValue: NEXT_PRIORITY[inc.priority] }));
        return;
      }
      case "notify_manager": {
        const team = incidentId ? await this.db.incident.findUnique({ where: { id: incidentId }, select: { team: { select: { managerId: true } } } }) : null;
        const userId = (params.userId as string) || team?.team?.managerId;
        if (!userId) throw new PermanentActionError("no manager to notify");
        await this.notify.create(userId, "WORKFLOW", String(params.title || `Automation: ${ctx.rule.name}`), String(params.message || "A workflow rule ran for an incident."), incidentId ? `/incidents/${incidentId}` : undefined);
        return;
      }
      case "create_approval_task": {
        if (!params.userId) throw new PermanentActionError("create_approval_task needs params.userId");
        await this.notify.create(String(params.userId), "APPROVAL_TASK", String(params.title || "Approval needed"), String(params.message || "A workflow requests your approval."), params.link as string | undefined);
        return;
      }
      case "recommend_kb": {
        if (!incidentId) throw new PermanentActionError("recommend_kb needs an Incident event");
        const inc = await this.db.incident.findUnique({ where: { id: incidentId }, select: { title: true, category: { select: { name: true } } } });
        const article = await this.db.knowledgeArticle.findFirst({ where: { status: "PUBLISHED", OR: [{ title: { contains: inc?.category?.name ?? "", mode: "insensitive" } }, { title: { contains: (inc?.title ?? "").split(" ")[0] ?? "", mode: "insensitive" } }] }, orderBy: { views: "desc" } });
        if (!article) throw new Error("no published knowledge article matched");
        await this.notify.create(ctx.event.actorId || "", "KB_RECOMMENDATION", `Suggested article: ${article.title}`, "A workflow matched this article to an incident.", `/knowledge-base/${article.id}`);
        return;
      }
      case "send_email": {
        const res = await this.email.send(String(params.to), String(params.subject), String(params.text || params.subject));
        if (res?.error) throw new Error(res.error);
        return;
      }
      case "audit_event":
        await this.audit.log(ctx.event.actorId ?? null, "WORKFLOW_ACTION", "WorkflowRule", ctx.rule.id, { message: params.message, trigger: ctx.event.eventKey });
        return;
      default:
        throw new PermanentActionError(`action not allowed: ${(action as any).type}`);
    }
  }
}
