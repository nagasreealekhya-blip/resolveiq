import "reflect-metadata";
import { PrismaClient } from "@prisma/client";
import { ConflictException } from "@nestjs/common";
import { versionWhere, conflictOrThrow } from "./helpers";
import { WorkflowsService } from "../workflows/workflows.service";

/**
 * Real-Postgres integration tests for the guarantees the unit tests only mock:
 * optimistic-concurrency version guards (exactly one writer wins), P2025→409
 * mapping, transactional rollback (no partial writes) and the idempotency-key
 * unique constraint under a genuine race.
 *
 * Opt-in only, so it never touches the dev database by accident:
 *   INTEGRATION_DATABASE_URL=postgresql://.../resolveiq_integration \
 *     corepack pnpm --filter @apps/api exec jest src/common/integration-db --runInBand
 * The scratch DB must already be migrated (`prisma migrate deploy`). In CI the
 * throwaway service database is allowed because GitHub sets CI=true.
 */
const url = process.env.INTEGRATION_DATABASE_URL;
const dbName = (() => {
  try { return decodeURIComponent(new URL(url as string).pathname.replace(/^\//, "")); } catch { return ""; }
})();
const allowed = /(^|_)integration($|_)/.test(dbName) || process.env.CI === "true";
const d = url && allowed ? describe : describe.skip;

d("Postgres integration: concurrency + rollback (real DB)", () => {
  // Constructed in beforeAll: a skipped describe still runs its callback to register tests,
  // but hooks are not executed, so no client is created without INTEGRATION_DATABASE_URL.
  let db: PrismaClient;
  const riskIds: string[] = [];
  const idemKeys: string[] = [];

  beforeAll(() => { db = new PrismaClient({ datasources: { db: { url: url as string } } }); });
  afterAll(async () => {
    if (riskIds.length) await db.risk.deleteMany({ where: { id: { in: riskIds } } });
    if (idemKeys.length) await db.idempotencyKey.deleteMany({ where: { key: { in: idemKeys } } });
    await db.$disconnect();
  });

  it("two concurrent updates at the same version: exactly one wins, the loser maps to 409", async () => {
    const row = await db.risk.create({ data: { title: "concurrency probe" } });
    riskIds.push(row.id);
    const attempt = () => db.risk.update({ where: { id: row.id, ...versionWhere(row) }, data: { title: "winner", version: { increment: 1 } } });

    const results = await Promise.allSettled([attempt(), attempt()]);
    const won = results.filter(r => r.status === "fulfilled");
    const lost = results.find(r => r.status === "rejected") as PromiseRejectedResult;

    expect(won).toHaveLength(1);
    expect((lost.reason as any).code).toBe("P2025"); // not a 500-able generic error
    expect(() => conflictOrThrow(lost.reason)).toThrow(ConflictException);
    const after = await db.risk.findUniqueOrThrow({ where: { id: row.id } });
    expect(after.version).toBe(row.version + 1);
  });

  it("a stale version can never silently overwrite a newer write", async () => {
    const row = await db.risk.create({ data: { title: "stale probe" } });
    riskIds.push(row.id);
    const fresh = await db.risk.update({ where: { id: row.id, ...versionWhere(row) }, data: { title: "first", version: { increment: 1 } } });
    await expect(db.risk.update({ where: { id: row.id, ...versionWhere(row) }, data: { title: "stale", version: { increment: 1 } } })).rejects.toMatchObject({ code: "P2025" });
    expect((await db.risk.findUniqueOrThrow({ where: { id: row.id } })).title).toBe(fresh.title);
  });

  it("a failed transaction leaves no partial writes", async () => {
    const title = `rollback probe ${Date.now()}`;
    const key = `rollback-${Date.now()}`;
    await expect(db.$transaction(async tx => {
      await tx.risk.create({ data: { title } });
      await tx.idempotencyKey.create({ data: { userId: "u", endpoint: "POST /probe", key, hash: "h", expiresAt: new Date(Date.now() + 60000) } });
      throw new Error("boom");
    })).rejects.toThrow("boom");
    expect(await db.risk.count({ where: { title } })).toBe(0);
    expect(await db.idempotencyKey.count({ where: { key } })).toBe(0);
  });

  it("concurrent idempotency reservations: one insert wins, the loser sees P2002", async () => {
    const key = `idem-${Date.now()}`;
    idemKeys.push(key);
    const data = { userId: "u1", endpoint: "POST /probe", key, hash: "h", expiresAt: new Date(Date.now() + 60000) };
    const results = await Promise.allSettled([db.idempotencyKey.create({ data }), db.idempotencyKey.create({ data })]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect((results.find(r => r.status === "rejected") as PromiseRejectedResult).reason).toMatchObject({ code: "P2002" });
  });
});

/**
 * The workflow executor's real-DB guarantees: a workflow incident mutation commits
 * its row write, history and audit together (or not at all), and concurrent
 * dispatches cannot lose a write. Unit tests mock the transaction; only Postgres
 * can prove the rollback.
 */
d("Postgres integration: workflow mutation atomicity (real DB)", () => {
  let db: PrismaClient;
  let svc: WorkflowsService;
  let userId = "";
  let createdUserId: string | null = null;
  let incidentId = "";
  let ruleId = "";
  let disabledRuleIds: string[] = [];
  let extraRuleIds: string[] = [];
  let emailResult: any = {};

  let id = 0;
  const eventKey = (tag: string) => `${tag}-${Date.now()}-${id++}`;
  const createProbeRule = (trigger: string, actions: any[]) => db.workflowRule.create({
    data: { name: `probe-${trigger}-${Date.now()}-${id++}`, trigger, conditions: [], actions, enabled: true, createdById: userId },
  }).then(rule => { extraRuleIds.push(rule.id); return rule; });

  beforeAll(async () => {
    db = new PrismaClient({ datasources: { db: { url: url as string } } });
    svc = new WorkflowsService(db as any, { log: async () => {} } as any, { create: async () => {} } as any, { send: async () => emailResult } as any);
    const user = await db.user.findFirst({ select: { id: true } });
    if (user) userId = user.id;
    else {
      const created = await db.user.create({ data: { email: `wf-probe-${Date.now()}@example.invalid`, passwordHash: "x", firstName: "Workflow", lastName: "Probe" } });
      userId = created.id; createdUserId = created.id;
    }
    const inc = await db.incident.create({ data: { title: "workflow atomicity probe", description: "probe", reporterId: userId, priority: "LOW" } });
    incidentId = inc.id;
    const rule = await db.workflowRule.create({ data: { name: `probe-${Date.now()}`, trigger: "incident.created", conditions: [], actions: [{ type: "set_priority", params: { priority: "HIGH" } }], enabled: true, createdById: userId } });
    ruleId = rule.id;
    // Isolate the probe from any other enabled rule in this scratch database.
    const others = await db.workflowRule.findMany({ where: { enabled: true, id: { not: ruleId } }, select: { id: true } });
    disabledRuleIds = others.map(r => r.id);
    if (disabledRuleIds.length) await db.workflowRule.updateMany({ where: { id: { in: disabledRuleIds } }, data: { enabled: false } });
  });

  afterAll(async () => {
    if (disabledRuleIds.length) await db.workflowRule.updateMany({ where: { id: { in: disabledRuleIds } }, data: { enabled: true } });
    if (incidentId) { await db.auditLog.deleteMany({ where: { resourceId: incidentId } }); await db.incident.deleteMany({ where: { id: incidentId } }); }
    if (extraRuleIds.length) await db.workflowRule.deleteMany({ where: { id: { in: extraRuleIds } } });
    if (ruleId) await db.workflowRule.deleteMany({ where: { id: ruleId } });
    if (createdUserId) await db.user.deleteMany({ where: { id: createdUserId } });
    await db.$disconnect();
  });

  it("commits the incident write, its history and its audit row together", async () => {
    const before = await db.incident.findUniqueOrThrow({ where: { id: incidentId } });
    const out = await svc.dispatch("incident.created", { entityType: "Incident", entityId: incidentId, eventKey: eventKey("ok"), actorId: userId, context: {} });
    expect(out.succeeded).toBe(1);
    const after = await db.incident.findUniqueOrThrow({ where: { id: incidentId } });
    expect(after.version).toBe(before.version + 1);
    expect(after.priority).toBe("HIGH");
    expect(await db.incidentHistory.count({ where: { incidentId } })).toBe(1);
    expect(await db.auditLog.count({ where: { resourceId: incidentId, action: "WORKFLOW_INCIDENT_UPDATED" } })).toBe(1);
  });

  it("rolls everything back when a later write in the transaction fails", async () => {
    const before = await db.incident.findUniqueOrThrow({ where: { id: incidentId } });
    const historyBefore = await db.incidentHistory.count({ where: { incidentId } });
    const auditBefore = await db.auditLog.count({ where: { resourceId: incidentId } });
    // A non-existent actor violates the history FK after the incident update: the whole tx must roll back.
    const out = await svc.dispatch("incident.created", { entityType: "Incident", entityId: incidentId, eventKey: eventKey("bad"), actorId: "00000000-0000-0000-0000-000000000000", context: {} });
    expect(out.failed).toBe(1);
    const after = await db.incident.findUniqueOrThrow({ where: { id: incidentId } });
    expect(after.version).toBe(before.version);
    expect(after.priority).toBe(before.priority);
    expect(await db.incidentHistory.count({ where: { incidentId } })).toBe(historyBefore);
    expect(await db.auditLog.count({ where: { resourceId: incidentId } })).toBe(auditBefore);
  });

  it("concurrent dispatches never lose a write: version and rows match the succeeded runs", async () => {
    const before = await db.incident.findUniqueOrThrow({ where: { id: incidentId } });
    const historyBefore = await db.incidentHistory.count({ where: { incidentId } });
    const t = Date.now();
    const [a, b] = await Promise.all([
      svc.dispatch("incident.created", { entityType: "Incident", entityId: incidentId, eventKey: `c1-${t}`, actorId: userId, context: {} }),
      svc.dispatch("incident.created", { entityType: "Incident", entityId: incidentId, eventKey: `c2-${t}`, actorId: userId, context: {} }),
    ]);
    const succeeded = a.succeeded + b.succeeded;
    const after = await db.incident.findUniqueOrThrow({ where: { id: incidentId } });
    expect(after.version - before.version).toBe(succeeded);
    expect(await db.incidentHistory.count({ where: { incidentId } })).toBe(historyBefore + succeeded);
    expect(await db.auditLog.count({ where: { resourceId: incidentId, action: "WORKFLOW_INCIDENT_UPDATED" } })).toBe(historyBefore + succeeded);
  });

  it("skips a replayed event idempotently: one run, one mutation", async () => {
    const before = await db.incident.findUniqueOrThrow({ where: { id: incidentId } });
    const historyBefore = await db.incidentHistory.count({ where: { incidentId } });
    const auditBefore = await db.auditLog.count({ where: { resourceId: incidentId, action: "WORKFLOW_INCIDENT_UPDATED" } });
    const runsBefore = await db.workflowRun.count({ where: { ruleId } });
    const key = eventKey("idem");
    const event = { entityType: "Incident", entityId: incidentId, eventKey: key, actorId: userId, context: {} };
    const first = await svc.dispatch("incident.created", event);
    const replay = await svc.dispatch("incident.created", event);
    expect(first.succeeded).toBe(1);
    expect(replay.succeeded).toBe(0);
    expect(replay.skipped).toBe(1);
    const after = await db.incident.findUniqueOrThrow({ where: { id: incidentId } });
    expect(after.version).toBe(before.version + 1);
    expect(await db.workflowRun.count({ where: { ruleId } })).toBe(runsBefore + 1);
    expect(await db.incidentHistory.count({ where: { incidentId } })).toBe(historyBefore + 1);
    expect(await db.auditLog.count({ where: { resourceId: incidentId, action: "WORKFLOW_INCIDENT_UPDATED" } })).toBe(auditBefore + 1);
  });

  it("retries a transient action failure to exhaustion and persists DEAD_LETTER", async () => {
    const rule = await createProbeRule("service_request.created", [{ type: "send_email", params: { to: "probe@example.invalid", subject: "probe" } }]);
    emailResult = { error: "smtp offline" };
    try {
      const out = await svc.dispatch("service_request.created", { entityType: "ServiceRequest", entityId: "probe-sr", eventKey: eventKey("email-fail"), actorId: userId, context: {} });
      expect(out.failed).toBe(1);
      const runs = await db.workflowRun.findMany({ where: { ruleId: rule.id } });
      expect(runs).toHaveLength(1);
      expect(runs[0]).toMatchObject({ status: "DEAD_LETTER", attempts: 3 });
      expect(runs[0].error).toContain("smtp offline");
      const log = runs[0].log as any[];
      expect(log).toHaveLength(3);
      expect(log.map(entry => entry.attempt)).toEqual([1, 2, 3]);
      expect(log.every(entry => entry.ok === false && entry.action === "send_email")).toBe(true);
    } finally {
      emailResult = {};
    }
  });

  it("records FAILED after one attempt for a permanent configuration error", async () => {
    const rule = await createProbeRule("service_request.created", [{ type: "assign_team", params: { teamId: "00000000-0000-0000-0000-000000000000" } }]);
    const out = await svc.dispatch("service_request.created", { entityType: "ServiceRequest", entityId: "probe-sr", eventKey: eventKey("permanent"), actorId: userId, context: {} });
    expect(out.failed).toBe(1);
    const run = await db.workflowRun.findFirstOrThrow({ where: { ruleId: rule.id } });
    expect(run).toMatchObject({ status: "FAILED", attempts: 1 });
    expect(run.error).toContain("assign_team needs an Incident event");
    expect(run.log as any[]).toHaveLength(1);
  });
});
