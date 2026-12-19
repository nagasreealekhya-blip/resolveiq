import { AiController } from "./ai.controller";
import { ForbiddenException, NotFoundException } from "@nestjs/common";

/**
 * AI endpoint authorization + prediction feedback contract:
 * - incident access is only checked when the request references a stored incident,
 * - non-staff prediction history is limited to the caller's own predictions,
 * - accept/reject feedback records the outcome and is owner-or-manager/admin only.
 */
const employee: any = { sub: "emp1", email: "e@x.local", roles: ["EMPLOYEE"], permissions: ["ai:use"] };
const other: any = { sub: "emp2", email: "o@x.local", roles: ["EMPLOYEE"], permissions: ["ai:use"] };
const manager: any = { sub: "mgr1", email: "m@x.local", roles: ["MANAGER"], permissions: ["*"] };
const admin: any = { sub: "adm1", email: "a@x.local", roles: ["SUPER_ADMIN"], permissions: ["*"] };

function setup(over: any = {}) {
  const db: any = {
    incident: { findFirst: jest.fn(async () => ({ id: "inc1", reporterId: "emp1", assigneeId: null, teamId: null, deletedAt: null })) },
    aIPrediction: {
      findMany: jest.fn(async () => []),
      count: jest.fn(async () => 0),
      findUnique: jest.fn(async ({ where }: any) => (where.id === "missing" ? null : { id: where.id, userId: "emp1" })),
      update: jest.fn(async ({ where, data }: any) => ({ id: where.id, ...data })),
    },
    ...over,
  };
  const ai: any = { classify: jest.fn(async () => ({ source: "heuristic" })) };
  return { c: new AiController(db, ai), db, ai };
}

describe("AiController incident authorization", () => {
  it("does not touch the incident table for free-text calls without an incidentId", async () => {
    const { c, db } = setup();
    await c.classify({ text: "printer jam" } as any, employee);
    expect(db.incident.findFirst).not.toHaveBeenCalled();
  });

  it("checks access when an incidentId is supplied", async () => {
    const { c, db } = setup();
    await c.classify({ text: "x", incidentId: "inc1" } as any, employee);
    expect(db.incident.findFirst).toHaveBeenCalledWith({ where: { id: "inc1", deletedAt: null } });
  });

  it("rejects a free-text call that references someone else's incident", async () => {
    const { c } = setup({ incident: { findFirst: jest.fn(async () => ({ id: "inc9", reporterId: "emp2", assigneeId: "agent9", teamId: "team9", deletedAt: null })) } });
    await expect(c.classify({ text: "x", incidentId: "inc9" } as any, employee)).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe("AiController prediction history scoping", () => {
  it("limits non-staff to their own predictions and never probes an arbitrary incident", async () => {
    const { c, db } = setup();
    await c.preds({} as any, employee);
    expect(db.incident.findFirst).not.toHaveBeenCalled();
    expect(db.aIPrediction.findMany.mock.calls[0][0].where).toEqual({ userId: "emp1" });
  });

  it("lets staff read all predictions", async () => {
    const { c, db } = setup();
    await c.preds({} as any, manager);
    expect(db.aIPrediction.findMany.mock.calls[0][0].where).toEqual({});
  });
});

describe("AiController trends", () => {
  it("applies the soft-delete filter to counts and category aggregation alike", async () => {
    const incident = { count: jest.fn(async () => 4), groupBy: jest.fn(async () => [{ categoryId: "c1", _count: 4 }]) };
    const { c, db } = setup({ incident });
    const out: any = await c.trends();
    expect(db.incident.count.mock.calls[0][0].where.deletedAt).toBeNull();
    expect(db.incident.count.mock.calls[1][0].where.deletedAt).toBeNull();
    expect(db.incident.groupBy.mock.calls[0][0].where).toMatchObject({ deletedAt: null });
    expect(out.last30Days).toBe(4);
  });
});

describe("AiController feedback (accept/reject outcomes)", () => {
  it("records ACCEPTED and REJECTED for the prediction owner", async () => {
    const { c, db } = setup();
    expect(await c.feedback("p1", { accept: true } as any, employee)).toMatchObject({ id: "p1", status: "ACCEPTED" });
    expect(await c.feedback("p1", { accept: false } as any, employee)).toMatchObject({ id: "p1", status: "REJECTED" });
    expect(db.aIPrediction.update).toHaveBeenCalledTimes(2);
  });

  it("denies feedback on someone else's prediction for another employee", async () => {
    const { c } = setup();
    await expect(c.feedback("p1", { accept: true } as any, other)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("allows managers and admins to override feedback", async () => {
    const { c } = setup();
    await expect(c.feedback("p1", { accept: true } as any, manager)).resolves.toMatchObject({ status: "ACCEPTED" });
    await expect(c.feedback("p1", { accept: false } as any, admin)).resolves.toMatchObject({ status: "REJECTED" });
  });

  it("404s an unknown prediction", async () => {
    const { c } = setup();
    await expect(c.feedback("missing", { accept: true } as any, employee)).rejects.toBeInstanceOf(NotFoundException);
  });
});
