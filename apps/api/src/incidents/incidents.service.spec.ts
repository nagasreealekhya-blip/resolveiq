import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { IncidentsService } from "./incidents.service";

/**
 * Service-layer tests for the Incidents extraction (10/10 Phase 2), grouped by
 * slice: read paths → create → update/assign → status/escalate →
 * comments → attachments/download → delete.
 */

const uploadRoot = fs.mkdtempSync(path.join(os.tmpdir(), "riq-inc-"));
process.env.UPLOAD_DIR = uploadRoot;
afterAll(() => fs.rmSync(uploadRoot, { recursive: true, force: true }));

const employee: any = { sub: "emp1", email: "e@x.local", roles: ["EMPLOYEE"], permissions: ["incidents:create", "incidents:read"] };
const agent: any = { sub: "agent1", email: "a@x.local", roles: ["AGENT"], permissions: ["incidents:read", "incidents:update"] };
const manager: any = { sub: "mgr1", email: "m@x.local", roles: ["MANAGER"], permissions: ["*"] };
const req: any = {};

const baseIncident = (over: any = {}) => ({
  id: "inc1", title: "VPN drops", description: "d", status: "OPEN", priority: "MEDIUM",
  reporterId: "emp1", assigneeId: null, teamId: null, categoryId: "cat1",
  respondedAt: null, resolvedAt: null, closedAt: null, deletedAt: null,
  comments: [{ body: "public", isInternal: false }, { body: "secret", isInternal: true }],
  ...over,
});

function setup(over: any = {}) {
  const db: any = {
    incident: {
      findFirst: jest.fn(async () => baseIncident()),
      findMany: jest.fn(async () => [baseIncident()]),
      count: jest.fn(async () => 1),
      create: jest.fn(async ({ data }: any) => ({ id: "inc9", ...data })),
      update: jest.fn(async ({ data }: any) => ({ ...baseIncident(), ...data })),
    },
    incidentCategory: { findUnique: jest.fn(async () => ({ id: "cat1" })) },
    team: { findUnique: jest.fn(async () => ({ id: "team1" })) },
    user: { findFirst: jest.fn(async () => ({ id: "agent1" })) },
    teamMember: {
      findFirst: jest.fn(async () => ({ id: "tm1" })),
      findMany: jest.fn(async () => [{ teamId: "team1" }]),
    },
    sLAPolicy: { findFirst: jest.fn(async () => ({ id: "pol1", responseMinutes: 60, resolutionMinutes: 480, businessHoursOnly: false })) },
    holiday: { findMany: jest.fn(async () => []) },
    incidentHistory: { create: jest.fn(async ({ data }: any) => ({ id: "h1", ...data })), findMany: jest.fn(async () => [{ id: "h1" }]) },
    incidentComment: { create: jest.fn(async ({ data }: any) => ({ id: "c1", ...data })) },
    incidentAttachment: {
      create: jest.fn(async ({ data }: any) => ({ id: "att1", ...data })),
      findFirst: jest.fn(async () => ({ id: "att1", incidentId: "inc1", storedName: "stored.png", fileName: "shot.png" })),
    },
    ...over,
  };
  db.$transaction = jest.fn(async (fn: any) => fn(db)); // interactive tx: the callback receives the same mock client
  const audit: any = { log: jest.fn(async () => {}) };
  const notify: any = { create: jest.fn(async () => {}) };
  const workflow: any = { dispatch: jest.fn(async () => ({ matched: 0 })) };
  return { svc: new IncidentsService(db, audit, notify, workflow as any), db, audit, notify, workflow };
}

// ---------- Slice 1: read paths ----------

describe("read paths: list scoping", () => {
  it("employees are scoped to their own reported incidents", async () => {
    const { svc, db } = setup();
    const out: any = await svc.list({}, employee);
    expect(db.incident.findMany.mock.calls[0][0].where).toMatchObject({ deletedAt: null, reporterId: "emp1" });
    expect(out.meta.total).toBe(1);
  });
  it("agents default to own + reported + own-team + untriaged; mine=true narrows to assignee", async () => {
    const { svc, db } = setup();
    await svc.list({}, agent);
    const where = db.incident.findMany.mock.calls[0][0].where;
    expect(where.AND[0].OR).toEqual(expect.arrayContaining([
      { assigneeId: "agent1" }, { reporterId: "agent1" }, { teamId: { in: ["team1"] } }, { assigneeId: null, teamId: null },
    ]));
    await svc.list({ mine: "true" }, agent);
    expect(db.incident.findMany.mock.calls[1][0].where.assigneeId).toBe("agent1");
  });
  it("managers are unscoped; invalid status/priority rejected; sort allow-listed", async () => {
    const { svc, db } = setup();
    await svc.list({ sort: "title" }, manager);
    expect(db.incident.findMany.mock.calls[0][0].where.reporterId).toBeUndefined();
    expect(db.incident.findMany.mock.calls[0][0].orderBy).toEqual({ title: "asc" });
    await svc.list({ sort: "-resolutionDueAt" }, manager);
    expect(db.incident.findMany.mock.calls[1][0].orderBy).toEqual({ resolutionDueAt: "desc" });
    await expect(svc.list({ status: "BOGUS" }, manager)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.list({ priority: "MEH" }, manager)).rejects.toBeInstanceOf(BadRequestException);
    await svc.list({ sort: "id; DROP TABLE incidents" }, manager);
    expect(db.incident.findMany.mock.calls[2][0].orderBy).toEqual(expect.objectContaining({ createdAt: expect.any(String) }));
  });
});

describe("read paths: get / related / history", () => {
  it("get scrubs internal comments for employees but not agents", async () => {
    const { svc } = setup();
    const asEmp: any = await svc.get("inc1", employee);
    expect(asEmp.comments.map((c: any) => c.body)).toEqual(["public"]);
    const { svc: s2 } = setup();
    const asAgent: any = await s2.get("inc1", agent); // untriaged pool: agent may access
    expect(asAgent.comments).toHaveLength(2);
  });
  it("get rejects the literal id 'related' and other employees' incidents", async () => {
    const { svc } = setup();
    await expect(svc.get("related", manager)).rejects.toBeInstanceOf(NotFoundException);
    const other: any = { ...employee, sub: "emp2" };
    await expect(svc.get("inc1", other)).rejects.toBeInstanceOf(ForbiddenException);
  });
  it("related scrubs internal notes and excludes self", async () => {
    const { svc, db } = setup();
    const out: any = await svc.related("inc1", employee);
    expect(db.incident.findMany.mock.calls[0][0].where.id).toEqual({ not: "inc1" });
    expect(out.data[0].comments.map((c: any) => c.body)).toEqual(["public"]);
    expect(out.meta).toMatchObject({ total: 1, page: 1, limit: 5 });
  });
  it("history requires access and returns rows", async () => {
    const { svc, db } = setup();
    const out: any = await svc.getHistory("inc1", manager);
    expect(out.data).toEqual([{ id: "h1" }]);
    expect(out.meta).toMatchObject({ total: 1, page: 1, limit: 1 });
    // An incident with no history still gets a numeric envelope (never totalPages null).
    db.incidentHistory.findMany.mockResolvedValueOnce([]);
    const empty: any = await svc.getHistory("inc1", manager);
    expect(empty.meta).toEqual({ total: 0, page: 1, limit: 1, totalPages: 0 });
  });
});

// ---------- Slice 2: create ----------

describe("create", () => {
  it("employees create unassigned incidents (assignee/team stripped)", async () => {
    const { svc, db, notify } = setup();
    const inc: any = await svc.create({ title: "VPN drops", description: "d", assigneeId: "agent1", teamId: "team1" } as any, employee, req);
    const data = db.incident.create.mock.calls[0][0].data;
    expect(data.assigneeId).toBeUndefined();
    expect(data.teamId).toBeUndefined();
    expect(data.reporterId).toBe("emp1");
    expect(data.slaPolicyId).toBe("pol1");
    expect(inc.id).toBe("inc9");
    expect(notify.create).not.toHaveBeenCalled();
    expect(db.incidentHistory.create.mock.calls.map((c: any) => c[0].data.action)).toEqual(["CREATED"]);
  });
  it("staff assignment validates team membership, records history and notifies", async () => {
    const { svc, db, notify } = setup();
    await svc.create({ title: "VPN drops", description: "d", assigneeId: "agent1", teamId: "team1" } as any, agent, req);
    expect(db.incident.create.mock.calls[0][0].data.assigneeId).toBe("agent1");
    expect(db.incidentHistory.create.mock.calls.map((c: any) => c[0].data.action)).toEqual(["CREATED", "ASSIGNED"]);
    expect(notify.create).toHaveBeenCalledWith("agent1", "INCIDENT_ASSIGNED", expect.stringContaining("VPN drops"), expect.any(String), "/incidents/inc9");
  });
  it("validates title/description/enums and referential integrity", async () => {
    const { svc, db } = setup();
    await expect(svc.create({ description: "d" } as any, employee, req)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.create({ title: "t" } as any, employee, req)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.create({ title: "t", description: "d", priority: "URGENT" } as any, employee, req)).rejects.toBeInstanceOf(BadRequestException);
    const { svc: s2 } = setup({ incidentCategory: { findUnique: jest.fn(async () => null) } });
    await expect(s2.create({ title: "t", description: "d", categoryId: "nope" } as any, employee, req)).rejects.toThrow(/categoryId does not exist/);
    const { svc: s3 } = setup({ teamMember: { findFirst: jest.fn(async () => null), findMany: jest.fn(async () => []) } });
    await expect(s3.create({ title: "t", description: "d", assigneeId: "agent1", teamId: "team1" } as any, agent, req)).rejects.toThrow(/not a member/);
    expect(db.incident.create).not.toHaveBeenCalled();
  });
});

// ---------- Slice 3: update / assign ----------

describe("update / assign", () => {
  it("update allow-list drops status/deletedAt/reporterId mass-assignment", async () => {
    const { svc, db } = setup();
    await svc.update("inc1", { title: "New", status: "CLOSED", deletedAt: "2026-01-01", reporterId: "victim" } as any, manager, req);
    const data = db.incident.update.mock.calls[0][0].data;
    expect(data).toEqual({ title: "New", version: { increment: 1 } }); // + version bump; nothing else client-controlled survives
  });
  it("update writes history only for changed fields", async () => {
    const { svc, db } = setup();
    await svc.update("inc1", { title: "VPN drops", priority: "HIGH" } as any, manager, req); // title unchanged vs base row
    const fields = db.incidentHistory.create.mock.calls.map((c: any) => c[0].data.field);
    expect(fields).toEqual(["priority"]);
  });
  it("update is forbidden for an agent who is neither assignee nor reporter (access via untriaged pool)", async () => {
    const { svc, db } = setup();
    await expect(svc.update("inc1", { title: "x" } as any, agent, req)).rejects.toBeInstanceOf(ForbiddenException);
    expect(db.incident.update).not.toHaveBeenCalled();
  });
  it("assign moves OPEN -> ASSIGNED, preserves later statuses, notifies assignee", async () => {
    const { svc, db, notify } = setup();
    await svc.assign("inc1", { assigneeId: "agent1" } as any, manager, req);
    expect(db.incident.update.mock.calls[0][0].data).toMatchObject({ assigneeId: "agent1", status: "ASSIGNED" });
    expect(notify.create).toHaveBeenCalledWith("agent1", "INCIDENT_ASSIGNED", expect.any(String), expect.any(String), "/incidents/inc1");
    const { svc: s2, db: d2 } = setup({ incident: { findFirst: jest.fn(async () => baseIncident({ status: "IN_PROGRESS" })) } });
    // update mock missing on override — add it back through the factory shape:
    d2.incident.update = jest.fn(async ({ data }: any) => ({ ...baseIncident(), ...data }));
    await s2.assign("inc1", { assigneeId: "agent1" } as any, manager, req);
    expect(d2.incident.update.mock.calls[0][0].data.status).toBe("IN_PROGRESS");
  });
});

// ---------- Slice 4: status / escalate ----------

describe("status transitions / escalate", () => {
  it("rejects illegal transitions with the allowed list", async () => {
    const { svc, db } = setup();
    await expect(svc.setStatus("inc1", { status: "RESOLVED" } as any, manager, req)).rejects.toThrow(/OPEN -> RESOLVED not allowed/);
    expect(db.incident.update).not.toHaveBeenCalled();
  });
  it("OPEN -> ASSIGNED records history and notifies reporter (not the actor)", async () => {
    const { svc, db, notify } = setup();
    await svc.setStatus("inc1", { status: "ASSIGNED" } as any, manager, req);
    expect(db.incidentHistory.create.mock.calls[0][0].data).toMatchObject({ action: "STATUS_CHANGED", oldValue: "OPEN", newValue: "ASSIGNED" });
    expect(notify.create.mock.calls.map((c: any) => c[0])).toEqual(["emp1"]);
  });
  it("RESOLVED stamps resolvedAt once; REOPENED increments and clears; first IN_PROGRESS stamps respondedAt", async () => {
    const { svc, db } = setup({ incident: { findFirst: jest.fn(async () => baseIncident({ status: "IN_PROGRESS", respondedAt: null })) } });
    db.incident.update = jest.fn(async ({ data }: any) => ({ ...baseIncident(), ...data }));
    await svc.setStatus("inc1", { status: "RESOLVED" } as any, manager, req);
    expect(db.incident.update.mock.calls[0][0].data.resolvedAt).toBeInstanceOf(Date);

    const { svc: s2, db: d2 } = setup({ incident: { findFirst: jest.fn(async () => baseIncident({ status: "RESOLVED", resolvedAt: new Date(), closedAt: new Date() })) } });
    d2.incident.update = jest.fn(async ({ data }: any) => ({ ...baseIncident(), ...data }));
    await s2.setStatus("inc1", { status: "REOPENED" } as any, manager, req);
    expect(d2.incident.update.mock.calls[0][0].data.reopenedCount).toEqual({ increment: 1 });
    expect(d2.incident.update.mock.calls[0][0].data.resolvedAt).toBeNull();

    // IN_PROGRESS on an already-responded incident must not overwrite respondedAt
    const { svc: s3, db: d3 } = setup({ incident: { findFirst: jest.fn(async () => baseIncident({ status: "PENDING", respondedAt: new Date(0) })) } });
    d3.incident.update = jest.fn(async ({ data }: any) => ({ ...baseIncident(), ...data }));
    await s3.setStatus("inc1", { status: "IN_PROGRESS" } as any, manager, req);
    expect(d3.incident.update.mock.calls[0][0].data.respondedAt).toBeUndefined();
  });
  it("escalate bumps priority one rung and caps at CRITICAL", async () => {
    const { svc, db } = setup();
    await svc.escalate("inc1", manager);
    expect(db.incident.update.mock.calls[0][0].data.priority).toBe("HIGH");
    const { svc: s2, db: d2 } = setup({ incident: { findFirst: jest.fn(async () => baseIncident({ priority: "CRITICAL" })) } });
    d2.incident.update = jest.fn(async ({ data }: any) => ({ ...baseIncident(), ...data }));
    await s2.escalate("inc1", manager);
    expect(d2.incident.update.mock.calls[0][0].data.priority).toBe("CRITICAL");
  });
});

// ---------- Slice 5: comments ----------

describe("comments", () => {
  it("requires a body; internal notes are staff-only", async () => {
    const { svc } = setup();
    await expect(svc.comment("inc1", { body: "  " } as any, agent)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.comment("inc1", { body: "secret", isInternal: true } as any, employee)).rejects.toBeInstanceOf(ForbiddenException);
  });
  it("agent internal note records INTERNAL_NOTE history and notifies the reporter", async () => {
    const { svc, db, notify } = setup({ incident: { findFirst: jest.fn(async () => baseIncident({ assigneeId: "agent1" })) } });
    db.incidentComment = { create: jest.fn(async ({ data }: any) => ({ id: "c1", ...data })) };
    const c: any = await svc.comment("inc1", { body: "root cause found", isInternal: true } as any, agent);
    expect(c.isInternal).toBe(true);
    expect(db.incidentHistory.create.mock.calls[0][0].data.action).toBe("INTERNAL_NOTE");
    expect(notify.create.mock.calls[0][0]).toBe("emp1"); // other party = reporter when commenter is assignee
  });
});

// ---------- Slice 6: attachments / download / delete ----------

describe("attachments and delete", () => {
  const png = { originalname: "shot.png", mimetype: "image/png", buffer: Buffer.from("x"), size: 1 };
  it("upload writes under UPLOAD_DIR with a random stored name; bad mime rejected pre-write", async () => {
    const { svc, db } = setup();
    const a: any = await svc.upload("inc1", png, manager);
    expect(a.storedName).toMatch(/^[0-9a-f]{32}-shot\.png$/);
    expect(fs.existsSync(path.join(uploadRoot, a.storedName))).toBe(true);
    await expect(svc.upload("inc1", { ...png, mimetype: "application/x-msdownload", originalname: "e.exe" }, manager)).rejects.toBeInstanceOf(BadRequestException);
    expect(db.incidentAttachment.create).toHaveBeenCalledTimes(1);
  });
  it("resolveDownload enforces containment, existence, and attachment ownership", async () => {
    fs.writeFileSync(path.join(uploadRoot, "stored.png"), "x");
    const { svc } = setup();
    await expect(svc.resolveDownload("inc1", "att1", manager)).resolves.toMatchObject({ fileName: "shot.png" });

    const { svc: s2 } = setup({ incidentAttachment: { findFirst: jest.fn(async () => ({ id: "a", incidentId: "inc1", storedName: "../secret.txt", fileName: "s.txt" })) } });
    await expect(s2.resolveDownload("inc1", "a", manager)).rejects.toBeInstanceOf(ForbiddenException);

    const { svc: s3 } = setup({ incidentAttachment: { findFirst: jest.fn(async () => ({ id: "a", incidentId: "inc1", storedName: "missing.png", fileName: "m.png" })) } });
    await expect(s3.resolveDownload("inc1", "a", manager)).rejects.toBeInstanceOf(NotFoundException);

    const { svc: s4 } = setup({ incidentAttachment: { findFirst: jest.fn(async () => null) } });
    await expect(s4.resolveDownload("inc1", "nope", manager)).rejects.toBeInstanceOf(NotFoundException);
  });
  it("remove soft-deletes and audits", async () => {
    const { svc, db, audit } = setup();
    await svc.remove("inc1", manager, req);
    expect(db.incident.update.mock.calls[0][0].data.deletedAt).toBeInstanceOf(Date);
    expect(audit.log.mock.calls[0][1]).toBe("INCIDENT_DELETED");
  });
});

// ---------- Slice 7: optimistic concurrency ----------

describe("optimistic concurrency", () => {
  it("update guards on the read version and increments it", async () => {
    const { svc, db } = setup({ incident: { findFirst: jest.fn(async () => baseIncident({ version: 3 })) } });
    db.incident.update = jest.fn(async ({ where, data }: any) => ({ ...baseIncident(), ...data, version: (where.version ?? 0) + 1 }));
    await svc.update("inc1", { title: "New" } as any, manager, req);
    expect(db.incident.update.mock.calls[0][0].where).toEqual({ id: "inc1", version: 3 });
    expect(db.incident.update.mock.calls[0][0].data.version).toEqual({ increment: 1 });
  });
  it("a lost race (P2025) becomes 409 with no history/audit side effects", async () => {
    const { svc, db, audit } = setup({ incident: { findFirst: jest.fn(async () => baseIncident({ version: 3 })) } });
    db.incident.update = jest.fn(async () => { throw { code: "P2025" }; });
    db.incidentHistory = { create: jest.fn(async () => ({})), findMany: jest.fn(async () => []) };
    await expect(svc.update("inc1", { title: "New" } as any, manager, req)).rejects.toBeInstanceOf(ConflictException);
    expect(db.incidentHistory.create).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });
  it("status transitions are guarded too", async () => {
    const { svc, db } = setup({ incident: { findFirst: jest.fn(async () => baseIncident({ version: 7 })) } });
    db.incident.update = jest.fn(async ({ data }: any) => ({ ...baseIncident(), ...data }));
    await svc.setStatus("inc1", { status: "ASSIGNED" } as any, manager, req);
    expect(db.incident.update.mock.calls[0][0].where).toEqual({ id: "inc1", version: 7 });
    expect(db.incident.update.mock.calls[0][0].data.version).toEqual({ increment: 1 });
  });
});

// ---------- Slice 8: transaction boundaries (audit 2026-12-19) ----------

describe("transaction boundaries", () => {
  it("update runs the guarded row write and its history in one transaction", async () => {
    const { svc, db } = setup();
    const order: string[] = [];
    db.$transaction = jest.fn(async (fn: any) => { order.push("begin"); const r = await fn(db); order.push("commit"); return r; });
    db.incident.update = jest.fn(async ({ data }: any) => { order.push("update"); return { ...baseIncident(), ...data }; });
    db.incidentHistory.create = jest.fn(async ({ data }: any) => { order.push("history:" + data.field); return { id: "h1", ...data }; });
    await svc.update("inc1", { priority: "HIGH" } as any, manager, req);
    expect(order).toEqual(["begin", "update", "history:priority", "commit"]);
  });

  it("a history failure rejects the update instead of returning success", async () => {
    const { svc, db, audit } = setup();
    db.incidentHistory = { create: jest.fn(async () => { throw new Error("history down"); }), findMany: jest.fn(async () => []) };
    await expect(svc.update("inc1", { priority: "HIGH" } as any, manager, req)).rejects.toThrow("history down");
    expect(audit.log).not.toHaveBeenCalled(); // audit only after the transaction commits
  });

  it("assign, status change and escalation also write their history inside the transaction", async () => {
    const { svc, db } = setup();
    await svc.assign("inc1", { assigneeId: "agent1" } as any, manager, req);
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    await svc.setStatus("inc1", { status: "ASSIGNED" } as any, manager, req);
    expect(db.$transaction).toHaveBeenCalledTimes(2);
    await svc.escalate("inc1", manager);
    expect(db.$transaction).toHaveBeenCalledTimes(3);
  });
});

// ---------- Slice 9: unified timeline + link validation ----------
describe("unified timeline", () => {
  const at = (d: string) => new Date(d);
  const richIncident = () => baseIncident({
    createdAt: at("2026-12-01T08:00:00Z"),
    history: [{ id: "h1", action: "UPDATED", field: "priority", oldValue: "LOW", newValue: "HIGH", createdAt: at("2026-12-02T08:00:00Z"), actor: null }],
    comments: [
      { id: "c1", body: "public note", isInternal: false, createdAt: at("2026-12-03T08:00:00Z"), author: { id: "emp1", firstName: "Emma", lastName: "Employee" } },
      { id: "c2", body: "secret note", isInternal: true, createdAt: at("2026-12-04T08:00:00Z"), author: { id: "agent1", firstName: "Alex", lastName: "Agent" } },
    ],
    attachments: [{ id: "a1", fileName: "shot.png", mimeType: "image/png", createdAt: at("2026-12-05T08:00:00Z"), uploadedBy: { id: "agent1", firstName: "Alex", lastName: "Agent" } }],
    slaEvents: [{ id: "s1", type: "RESPONSE_BREACH", dueAt: at("2026-12-06T08:00:00Z"), createdAt: at("2026-12-06T09:00:00Z") }],
    aiPredictions: [{ id: "p1", type: "CLASSIFY", provider: "heuristic-fallback", createdAt: at("2026-12-07T08:00:00Z") }],
    problem: { id: "pr1", title: "Recurring VPN", status: "OPEN", createdAt: at("2026-12-08T08:00:00Z") },
    change: { id: "ch1", title: "Gateway firmware", status: "DRAFT", createdAt: at("2026-12-09T08:00:00Z") },
    serviceRequest: { id: "sr1", title: "VPN access", status: "OPEN", createdAt: at("2026-12-10T08:00:00Z") },
    asset: { id: "as1", name: "Laptop 1", status: "IN_USE", createdAt: at("2026-12-11T08:00:00Z") },
    kbArticle: { id: "kb1", title: "VPN troubleshooting", status: "PUBLISHED", createdAt: at("2026-12-12T08:00:00Z") },
  });

  it("merges every source into one feed, newest first, and includes linked records", async () => {
    const { svc } = setup({ incident: { findFirst: jest.fn(async () => richIncident()) } });
    const out: any = await svc.timeline("inc1", manager);
    expect(out.events.map((e: any) => e.type)).toEqual([
      "KNOWLEDGE", "ASSET", "SERVICE_REQUEST", "CHANGE", "PROBLEM", "AI", "SLA", "ATTACHMENT", "INTERNAL_NOTE", "COMMENT", "HISTORY", "INCIDENT_CREATED",
    ]);
    expect(Object.keys(out.links).sort()).toEqual(["asset", "change", "kbArticle", "problem", "serviceRequest"]);
    expect(out.events.find((e: any) => e.type === "HISTORY").summary).toContain("priority: LOW -> HIGH");
  });

  it("hides internal notes from employees but keeps them for agents", async () => {
    const { svc } = setup({ incident: { findFirst: jest.fn(async () => baseIncident({ ...richIncident(), reporterId: "emp1" })) } });
    const asEmp: any = await svc.timeline("inc1", employee);
    expect(asEmp.events.some((e: any) => e.type === "INTERNAL_NOTE")).toBe(false);
    const { svc: s2 } = setup({ incident: { findFirst: jest.fn(async () => richIncident()) } });
    const asAgent: any = await s2.timeline("inc1", agent);
    expect(asAgent.events.some((e: any) => e.type === "INTERNAL_NOTE")).toBe(true);
  });

  it("caps the feed with the requested limit", async () => {
    const { svc } = setup({ incident: { findFirst: jest.fn(async () => richIncident()) } });
    const out: any = await svc.timeline("inc1", manager, 3);
    expect(out.events).toHaveLength(3);
  });

  it("rejects a missing incident and unauthorized access", async () => {
    const { svc } = setup({ incident: { findFirst: jest.fn(async () => null) } });
    await expect(svc.timeline("inc1", manager)).rejects.toBeInstanceOf(NotFoundException);
    const { svc: s2 } = setup();
    await expect(s2.timeline("inc1", { ...employee, sub: "emp2" })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("validates link ids on update (400 instead of a foreign-key 500) and stores valid ones", async () => {
    const { svc, db } = setup({ changeRequest: { findUnique: jest.fn(async () => null) } });
    await expect(svc.update("inc1", { changeId: "nope" } as any, manager, req)).rejects.toThrow(/changeId: nope not found/);
    expect(db.incident.update).not.toHaveBeenCalled();

    const { svc: s2, db: db2 } = setup({ changeRequest: { findUnique: jest.fn(async () => ({ id: "ch1" })) } });
    await s2.update("inc1", { changeId: "ch1" } as any, manager, req);
    expect(db2.incident.update.mock.calls[0][0].data.changeId).toBe("ch1");
  });
});

// ---------- Slice 10: workflow automation hooks ----------

describe("workflow automation hooks", () => {
  it("dispatches incident.created after a successful create", async () => {
    const { svc, workflow } = setup();
    await svc.create({ title: "VPN drops", description: "d" } as any, employee, req);
    expect(workflow.dispatch).toHaveBeenCalledWith("incident.created", expect.objectContaining({ entityType: "Incident", entityId: "inc9", eventKey: "created" }));
  });
  it("dispatches priority_changed only when the priority actually changes", async () => {
    const { svc, workflow } = setup();
    await svc.update("inc1", { title: "x" } as any, manager, req);
    expect(workflow.dispatch).not.toHaveBeenCalled();
    await svc.update("inc1", { priority: "HIGH" } as any, manager, req);
    expect(workflow.dispatch).toHaveBeenCalledWith("incident.priority_changed", expect.objectContaining({ eventKey: "priority:HIGH" }));
  });
  it("dispatches status_changed on a transition", async () => {
    const { svc, workflow } = setup();
    await svc.setStatus("inc1", { status: "ASSIGNED" } as any, manager, req);
    expect(workflow.dispatch).toHaveBeenCalledWith("incident.status_changed", expect.objectContaining({ eventKey: "status:ASSIGNED" }));
  });
});
