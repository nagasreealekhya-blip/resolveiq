import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { AiService } from "./ai.service";

function setup(over: any = {}) {
  const db: any = {
    incident: {
      findFirst: jest.fn(async () => ({ id: "inc1", reporterId: "emp1", assigneeId: null, teamId: null, deletedAt: null })),
      findUnique: jest.fn(async () => ({ id: "inc1", title: "T", description: "D", comments: [] })),
      count: jest.fn(async () => 4),
      groupBy: jest.fn(async () => []),
    },
    aIPrediction: {
      findMany: jest.fn(async () => []), count: jest.fn(async () => 0),
      findUnique: jest.fn(async ({ where }: any) => where.id === "missing" ? null : ({ id: where.id, userId: "emp1" })),
      update: jest.fn(async ({ where, data }: any) => ({ id: where.id, ...data })),
      create: jest.fn(async ({ data }: any) => ({ id: "pred1", ...data })),
    },
    ...over,
  };
  return { s: new AiService(db, { log: jest.fn(async () => {}) } as any), db };
}
const employee: any = { sub: "emp1", roles: ["EMPLOYEE"], permissions: ["ai:use"] };
const other: any = { sub: "emp2", roles: ["EMPLOYEE"], permissions: ["ai:use"] };
const manager: any = { sub: "mgr1", roles: ["MANAGER"], permissions: ["*"] };
const admin: any = { sub: "adm1", roles: ["SUPER_ADMIN"], permissions: ["*"] };

describe("AiService incident authorization", () => {
  it("does not touch the incident table for free-text calls without an incidentId", async () => {
    const { s, db } = setup();
    await s.assertIncident(employee);
    expect(db.incident.findFirst).not.toHaveBeenCalled();
  });
  it("checks access when an incidentId is supplied", async () => {
    const { s, db } = setup();
    await s.assertIncident(employee, "inc1");
    expect(db.incident.findFirst).toHaveBeenCalledWith({ where: { id: "inc1", deletedAt: null } });
  });
  it("rejects someone else's incident", async () => {
    const { s } = setup({ incident: { findFirst: jest.fn(async () => ({ id: "inc9", reporterId: "emp2", assigneeId: "agent9", teamId: "team9", deletedAt: null })) } });
    await expect(s.assertIncident(employee, "inc9")).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe("AiService prediction history scoping", () => {
  it("limits non-staff to their own predictions and never probes an arbitrary incident", async () => {
    const { s, db } = setup();
    await s.predictions({}, employee);
    expect(db.incident.findFirst).not.toHaveBeenCalled();
    expect(db.aIPrediction.findMany.mock.calls[0][0].where).toEqual({ userId: "emp1" });
  });
  it("lets staff read all predictions", async () => {
    const { s, db } = setup();
    await s.predictions({}, manager);
    expect(db.aIPrediction.findMany.mock.calls[0][0].where).toEqual({});
  });
});

describe("AiService feedback (accept/reject outcomes)", () => {
  it("records ACCEPTED and REJECTED for the prediction owner", async () => {
    const { s, db } = setup();
    expect(await s.feedback("p1", { accept: true } as any, employee)).toMatchObject({ id: "p1", status: "ACCEPTED" });
    expect(await s.feedback("p1", { accept: false } as any, employee)).toMatchObject({ id: "p1", status: "REJECTED" });
    expect(db.aIPrediction.update).toHaveBeenCalledTimes(2);
  });
  it("denies feedback on someone else's prediction for another employee", async () => {
    const { s } = setup();
    await expect(s.feedback("p1", { accept: true } as any, other)).rejects.toBeInstanceOf(ForbiddenException);
  });
  it("allows managers and admins to override feedback", async () => {
    const { s } = setup();
    await expect(s.feedback("p1", { accept: true } as any, manager)).resolves.toMatchObject({ status: "ACCEPTED" });
    await expect(s.feedback("p1", { accept: false } as any, admin)).resolves.toMatchObject({ status: "REJECTED" });
  });
  it("404s an unknown prediction", async () => {
    const { s } = setup();
    await expect(s.feedback("missing", { accept: true } as any, employee)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe("AiService trends", () => {
  it("applies the soft-delete filter to counts and category aggregation alike", async () => {
    const { s, db } = setup();
    const out: any = await s.trends();
    expect(db.incident.count.mock.calls[0][0].where.deletedAt).toBeNull();
    expect(db.incident.count.mock.calls[1][0].where.deletedAt).toBeNull();
    expect(db.incident.groupBy.mock.calls[0][0].where).toMatchObject({ deletedAt: null });
    expect(out.last30Days).toBe(4);
  });
});
