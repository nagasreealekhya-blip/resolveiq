import { BadRequestException, ConflictException } from "@nestjs/common";
import { WorkflowsService } from "./workflows.service";
import { matchesConditions, validateWorkflowDefinition } from "./workflow.types";
import { metrics } from "../common/metrics";

/**
 * Workflow automation: the definition allowlist (no user code) and the executor's
 * safety properties - idempotency, condition gating, retries/dead-letter, depth
 * bound, and "never fail the caller".
 */
const rule = (over: any = {}) => ({
  id: "r1", name: "Auto assign", trigger: "incident.created", enabled: true, version: 1,
  conditions: [{ field: "priority", op: "eq", value: "HIGH" }],
  actions: [{ type: "assign_team", params: { teamId: "t1" } }],
  ...over,
});

function setup(over: any = {}) {
  const db: any = {
    $transaction: jest.fn(async (fn: any) => fn(db)),
    workflowRule: {
      findMany: jest.fn(async () => [rule()]),
      findUnique: jest.fn(async () => rule()),
      create: jest.fn(async ({ data }: any) => ({ id: "r1", ...data })),
      updateMany: jest.fn(async () => ({ count: 1 })),
      delete: jest.fn(async () => ({})),
    },
    workflowRun: {
      create: jest.fn(async ({ data }: any) => ({ id: "run1", ...data })),
      update: jest.fn(async ({ data }: any) => ({ id: "run1", ...data })),
      findMany: jest.fn(async () => []),
      count: jest.fn(async () => 0),
    },
    incident: {
      findUnique: jest.fn(async () => ({ id: "inc1", version: 3, priority: "MEDIUM", teamId: null, title: "VPN down", team: { managerId: "mgr1" }, category: { name: "Network" } })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    incidentHistory: { create: jest.fn(async ({ data }: any) => ({ id: "h1", ...data })) },
    auditLog: { create: jest.fn(async ({ data }: any) => ({ id: "a1", ...data })) },
    knowledgeArticle: { findFirst: jest.fn(async () => ({ id: "kb1", title: "VPN fix" })) },
    ...over,
  };
  const audit = { log: jest.fn(async () => {}) };
  const notify = { create: jest.fn(async () => {}) };
  const email = { send: jest.fn(async () => ({ sent: true })) };
  return { svc: new WorkflowsService(db, audit as any, notify as any, email as any), db, audit, notify, email };
}
const event = (over: any = {}) => ({ entityType: "Incident", entityId: "inc1", eventKey: "created", actorId: "agent1", context: { priority: "HIGH" }, ...over });

describe("workflow definition allowlist", () => {
  it("accepts a valid definition", () => {
    expect(validateWorkflowDefinition({ trigger: "incident.created", conditions: [{ field: "priority", op: "eq", value: "HIGH" }], actions: [{ type: "assign_team", params: { teamId: "t1" } }] })).toEqual([]);
  });
  it("rejects unknown triggers, fields, ops and actions", () => {
    const errors = validateWorkflowDefinition({ trigger: "shell.exec", conditions: [{ field: "code", op: "matches", value: "x" }], actions: [{ type: "run_js" }] });
    expect(errors.join(" ")).toMatch(/trigger must be one of/);
    expect(errors.join(" ")).toMatch(/field must be one of/);
    expect(errors.join(" ")).toMatch(/op must be one of/);
    expect(errors.join(" ")).toMatch(/type must be one of/);
  });
  it("requires action params and enforces size limits", () => {
    expect(validateWorkflowDefinition({ trigger: "incident.created", actions: [{ type: "assign_team" }] }).join(" ")).toMatch(/assign_team needs params.teamId/);
    expect(validateWorkflowDefinition({ trigger: "incident.created", actions: [{ type: "set_priority", params: { priority: "URGENT" } }] }).join(" ")).toMatch(/set_priority needs/);
    expect(validateWorkflowDefinition({ trigger: "incident.created", actions: Array.from({ length: 11 }, () => ({ type: "audit_event", params: { message: "x" } })) }).join(" ")).toMatch(/at most 10 actions/);
  });
  it("rejects non-object params and empty action lists", () => {
    expect(validateWorkflowDefinition({ trigger: "incident.created", actions: [] }).join(" ")).toMatch(/non-empty/);
    expect(validateWorkflowDefinition({ trigger: "incident.created", actions: [{ type: "audit_event", params: [1], }] }).join(" ")).toMatch(/params must be an object/);
  });
});

describe("condition matching", () => {
  it("supports eq, in and exists and never matches a missing field", () => {
    expect(matchesConditions([{ field: "priority", op: "eq", value: "HIGH" }], { priority: "HIGH" })).toBe(true);
    expect(matchesConditions([{ field: "priority", op: "in", value: ["HIGH", "CRITICAL"] }], { priority: "CRITICAL" })).toBe(true);
    expect(matchesConditions([{ field: "teamId", op: "exists" }], { teamId: "t1" })).toBe(true);
    expect(matchesConditions([{ field: "teamId", op: "exists" }], {})).toBe(false);
    expect(matchesConditions([{ field: "priority", op: "eq", value: "HIGH" }], {})).toBe(false);
    expect(matchesConditions(undefined, {})).toBe(true);
  });
});

describe("workflow execution", () => {
  it("runs a matching rule's allowlisted action", async () => {
    const { svc, db, audit } = setup();
    const out = await svc.dispatch("incident.created", event());
    expect(out).toMatchObject({ matched: 1, succeeded: 1, failed: 0 });
    // Version-guarded write, not a blind update: a concurrent edit can never be lost.
    expect(db.incident.updateMany).toHaveBeenCalledWith({ where: { id: "inc1", version: 3 }, data: { teamId: "t1", version: { increment: 1 } } });
    expect(db.incidentHistory.create).toHaveBeenCalledWith({ data: { incidentId: "inc1", actorId: "agent1", action: "WORKFLOW_TEAM_ASSIGNED", field: "teamId", oldValue: "", newValue: "t1" } });
    // Audit is part of the same transaction, after the guarded write and the history row.
    expect(db.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ actorId: "agent1", action: "WORKFLOW_INCIDENT_UPDATED", resource: "Incident", resourceId: "inc1", metadata: expect.objectContaining({ ruleId: "r1", workflowAction: "WORKFLOW_TEAM_ASSIGNED", field: "teamId" }) }) });
    const order = (m: any) => m.mock.invocationCallOrder[0];
    expect(order(db.incident.updateMany)).toBeLessThan(order(db.incidentHistory.create));
    expect(order(db.incidentHistory.create)).toBeLessThan(order(db.auditLog.create));
    expect(db.workflowRun.update.mock.calls[0][0].data.status).toBe("SUCCEEDED");
    expect(audit.log).not.toHaveBeenCalled();
  });

  it("retries a lost version race instead of overwriting the concurrent edit", async () => {
    const { svc, db } = setup();
    db.incident.updateMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValue({ count: 1 });
    const out = await svc.dispatch("incident.created", event());
    expect(out).toMatchObject({ succeeded: 1, failed: 0 });
    expect(db.incident.updateMany).toHaveBeenCalledTimes(2);
    // The losing attempt wrote no history; only the winning retry did.
    expect(db.incidentHistory.create).toHaveBeenCalledTimes(1);
  });

  it("dead-letters after persistent conflicts with no history side effects", async () => {
    const { svc, db } = setup();
    db.incident.updateMany.mockResolvedValue({ count: 0 });
    const out = await svc.dispatch("incident.created", event());
    expect(out.failed).toBe(1);
    expect(db.incident.updateMany).toHaveBeenCalledTimes(3);
    expect(db.incidentHistory.create).not.toHaveBeenCalled();
    expect(db.workflowRun.update.mock.calls[0][0].data.status).toBe("DEAD_LETTER");
  });

  it("rolls the mutation back and dead-letters when the audit write keeps failing", async () => {
    const { svc, db } = setup();
    db.auditLog.create.mockRejectedValue(new Error("audit down"));
    const out = await svc.dispatch("incident.created", event());
    expect(out.failed).toBe(1);
    // The transaction rejects on every attempt, so the retry loop exhausts.
    expect(db.incident.updateMany).toHaveBeenCalledTimes(3);
    const updated = db.workflowRun.update.mock.calls[0][0].data;
    expect(updated.status).toBe("DEAD_LETTER");
    expect(updated.error).toContain("audit down");
  });

  it("does not create a run when conditions do not match", async () => {
    const { svc, db } = setup();
    const out = await svc.dispatch("incident.created", event({ context: { priority: "LOW" } }));
    expect(out.matched).toBe(0);
    expect(db.workflowRun.create).not.toHaveBeenCalled();
  });

  it("is idempotent: a duplicate event is skipped, not executed twice", async () => {
    const { svc, db } = setup();
    db.workflowRun.create.mockRejectedValueOnce(Object.assign(new Error("unique"), { code: "P2002" }));
    const out = await svc.dispatch("incident.created", event());
    expect(out).toMatchObject({ matched: 1, skipped: 1, succeeded: 0 });
    expect(db.incident.updateMany).not.toHaveBeenCalled();
  });

  it("retries a failing action and ends in DEAD_LETTER", async () => {
    const { svc, db, email } = setup({ workflowRule: { findMany: jest.fn(async () => [rule({ actions: [{ type: "send_email", params: { to: "a@x", subject: "s" } }], conditions: [] })]) } });
    email.send.mockRejectedValue(new Error("smtp down"));
    const out = await svc.dispatch("incident.created", event());
    expect(out.failed).toBe(1);
    expect(email.send).toHaveBeenCalledTimes(3);
    const updated = db.workflowRun.update.mock.calls[0][0].data;
    expect(updated.status).toBe("DEAD_LETTER");
    expect(updated.attempts).toBe(3);
    expect(updated.error).toContain("smtp down");
  });

  it("marks a permanent configuration error FAILED after one attempt instead of retrying", async () => {
    const { svc, db } = setup({ workflowRule: { findMany: jest.fn(async () => [rule({ conditions: [], actions: [{ type: "assign_team", params: { teamId: "t1" } }] })]) } });
    const out = await svc.dispatch("incident.created", event({ entityType: "ServiceRequest", entityId: "sr1" }));
    expect(out.failed).toBe(1);
    const updated = db.workflowRun.update.mock.calls[0][0].data;
    expect(updated.status).toBe("FAILED");
    expect(updated.attempts).toBe(1);
    expect(updated.log).toHaveLength(1);
    expect(updated.error).toContain("needs an Incident event");
  });

  it("keeps the status decision per action even when earlier actions retried", async () => {
    const actions = [
      { type: "send_email", params: { to: "a@x", subject: "s" } },
      { type: "assign_team", params: { teamId: "t1" } },
    ];
    const { svc, db, email } = setup({ workflowRule: { findMany: jest.fn(async () => [rule({ conditions: [], actions })]) } });
    email.send.mockRejectedValueOnce(new Error("flaky")).mockResolvedValue({ sent: true });
    const out = await svc.dispatch("incident.created", event({ entityType: "ServiceRequest", entityId: "sr1" }));
    expect(out.failed).toBe(1);
    const updated = db.workflowRun.update.mock.calls[0][0].data;
    expect(updated.status).toBe("FAILED"); // not DEAD_LETTER just because the total reached 3
    expect(updated.attempts).toBe(3); // 2 for the transient email failure + 1 permanent
  });

  it("stops at the depth limit instead of looping", async () => {
    const { svc, db } = setup();
    const out = await svc.dispatch("incident.created", event({ depth: 3 }));
    expect(out.depthLimited).toBe(true);
    expect(db.workflowRule.findMany).not.toHaveBeenCalled();
  });

  it("never throws to the caller even when the database fails", async () => {
    const { svc } = setup({ workflowRule: { findMany: jest.fn(async () => { throw new Error("db down"); }) } });
    await expect(svc.dispatch("incident.created", event())).resolves.toMatchObject({ matched: 0 });
  });

  it("records terminal workflow run counters by status", async () => {
    const count = (status: string) => metrics.value("workflow_runs_total", { status }) ?? 0;
    const succeeded0 = count("SUCCEEDED");
    const dead0 = count("DEAD_LETTER");
    const failed0 = count("FAILED");

    const ok = setup();
    await ok.svc.dispatch("incident.created", event());

    const dead = setup({ workflowRule: { findMany: jest.fn(async () => [rule({ conditions: [], actions: [{ type: "send_email", params: { to: "a@x", subject: "s" } }] })]) } });
    dead.email.send.mockRejectedValue(new Error("smtp down"));
    await dead.svc.dispatch("incident.created", event());

    const failed = setup({ workflowRule: { findMany: jest.fn(async () => [rule({ conditions: [], actions: [{ type: "assign_team", params: { teamId: "t1" } }] })]) } });
    await failed.svc.dispatch("incident.created", event({ entityType: "ServiceRequest", entityId: "sr1" }));

    expect(count("SUCCEEDED")).toBe(succeeded0 + 1);
    expect(count("DEAD_LETTER")).toBe(dead0 + 1);
    expect(count("FAILED")).toBe(failed0 + 1);
    expect(metrics.render()).toContain('workflow_runs_total{status="DEAD_LETTER"}');
  });

  it("records an audit event action", async () => {
    const { svc, audit } = setup({ workflowRule: { findMany: jest.fn(async () => [rule({ conditions: [], actions: [{ type: "audit_event", params: { message: "noted" } }] })]) } });
    await svc.dispatch("incident.created", event());
    expect(audit.log).toHaveBeenCalledWith("agent1", "WORKFLOW_ACTION", "WorkflowRule", "r1", { message: "noted", trigger: "created" });
  });
});

describe("rule management", () => {
  it("rejects an invalid definition before writing", async () => {
    const { svc, db } = setup();
    const u: any = { sub: "admin1", roles: ["SUPER_ADMIN"], permissions: ["*"] };
    await expect(svc.createRule({ name: "bad", trigger: "incident.created", actions: [{ type: "run_js" }] }, u, {})).rejects.toBeInstanceOf(BadRequestException);
    expect(db.workflowRule.create).not.toHaveBeenCalled();
  });
  it("creates, updates and deletes with audit entries", async () => {
    const { svc, db, audit } = setup();
    const u: any = { sub: "admin1", roles: ["SUPER_ADMIN"], permissions: ["*"] };
    await svc.createRule({ name: "n", trigger: "incident.created", actions: [{ type: "audit_event", params: { message: "m" } }] }, u, {});
    await svc.updateRule("r1", { enabled: false }, u, {});
    await svc.removeRule("r1", u, {});
    expect(db.workflowRule.create).toHaveBeenCalled();
    expect(db.workflowRule.updateMany.mock.calls[0][0].where).toEqual({ id: "r1", version: 1 });
    expect(db.workflowRule.updateMany.mock.calls[0][0].data.version).toEqual({ increment: 1 });
    expect(db.workflowRule.delete).toHaveBeenCalledWith({ where: { id: "r1" } });
    expect(audit.log.mock.calls.map((c: any) => c[1])).toEqual(["WORKFLOW_CREATED", "WORKFLOW_UPDATED", "WORKFLOW_DELETED"]);
  });
  it("rejects a concurrent rule edit with 409 and writes no audit entry", async () => {
    const { svc, db, audit } = setup();
    db.workflowRule.updateMany.mockResolvedValue({ count: 0 });
    const u: any = { sub: "admin1", roles: ["SUPER_ADMIN"], permissions: ["*"] };
    await expect(svc.updateRule("r1", { enabled: false }, u, {})).rejects.toBeInstanceOf(ConflictException);
    expect(audit.log).not.toHaveBeenCalled();
  });
});
