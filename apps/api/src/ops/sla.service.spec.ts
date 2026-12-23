import { NotFoundException } from "@nestjs/common";
import { SlaService } from "./sla.service";

/** Service-layer tests for the SLA extraction (10/10 Phase 2). */

const u: any = { sub: "mgr1", email: "m@x.local", roles: ["MANAGER"], permissions: ["sla:manage"] };
const req: any = {};

function setup(over: any = {}) {
  const db: any = {
    sLAPolicy: {
      findMany: jest.fn(async () => [{ id: "pol1" }]),
      count: jest.fn(async () => 1),
      create: jest.fn(async ({ data }: any) => ({ id: "pol1", ...data })),
      update: jest.fn(async ({ data }: any) => ({ id: "pol1", ...data })),
      delete: jest.fn(async () => ({})),
      findUnique: jest.fn(async () => ({ id: "pol1", responseMinutes: 60, resolutionMinutes: 480, businessHoursOnly: false })),
    },
    sLAEvent: { findMany: jest.fn(async () => [{ id: "e1" }]), count: jest.fn(async () => 1) },
    $queryRaw: jest.fn(async () => [{ due: 3n, ok: 2n }]),
    incident: {
      count: jest.fn(async () => 3),
      findMany: jest.fn(async () => []),
      findUnique: jest.fn(async () => ({ id: "inc1", slaPolicyId: "pol1", createdAt: new Date("2026-01-07T10:00:00"), version: 7 })),
      update: jest.fn(async ({ data }: any) => ({ id: "inc1", ...data })),
    },
    holiday: {
      findMany: jest.fn(async () => []),
      count: jest.fn(async () => 1),
      create: jest.fn(async ({ data }: any) => ({ id: "h1", ...data })),
      update: jest.fn(async ({ data }: any) => ({ id: "h1", ...data })),
      delete: jest.fn(async () => ({})),
    },
    ...over,
  };
  const audit: any = { log: jest.fn(async () => {}) };
  return { svc: new SlaService(db, audit), db, audit };
}

describe("SlaService policies", () => {
  it("createPolicy coerces numbers, defaults timezone/isActive/nulls, and audits", async () => {
    const { svc, db, audit } = setup();
    await svc.createPolicy({ name: "Gold", responseMinutes: "30", resolutionMinutes: "240" } as any, u, req);
    const data = db.sLAPolicy.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ responseMinutes: 30, resolutionMinutes: 240, priority: null, categoryId: null, businessHoursOnly: false, timezone: "Asia/Kolkata", isActive: true });
    expect(audit.log.mock.calls[0][1]).toBe("SLA_POLICY_CREATED");
  });
  it("updatePolicy is allowlisted and coerces numeric/boolean fields", async () => {
    const { svc, db } = setup();
    await svc.updatePolicy("pol1", { name: "Silver", responseMinutes: "45", resolutionMinutes: "120", businessHoursOnly: "yes", evil: "x" } as any);
    const data = db.sLAPolicy.update.mock.calls[0][0].data;
    expect(data.name).toBe("Silver");
    expect(data.responseMinutes).toBe(45);
    expect(data.resolutionMinutes).toBe(120); // numeric coercion, not the raw string
    expect(data.businessHoursOnly).toBe(true);
    expect(data.evil).toBeUndefined();
  });
  it("breaches lists only breach event types, paginated", async () => {
    const { svc, db } = setup();
    const out: any = await svc.breaches({});
    expect(db.sLAEvent.findMany.mock.calls[0][0].where.type.in).toEqual(["RESPONSE_BREACH", "RESOLUTION_BREACH"]);
    expect(out.meta.total).toBe(1);
  });
  it("compliance aggregates within-deadline counts in SQL and defaults to 100 with no data", async () => {
    const { svc, db } = setup();
    await expect(svc.compliance()).resolves.toEqual({ resolvedWithDeadline: 3, withinDeadline: 2, compliance: 66.67 });
    expect(db.$queryRaw).toHaveBeenCalled();
    expect(db.incident.findMany).not.toHaveBeenCalled();
    const { svc: s2 } = setup({ $queryRaw: jest.fn(async () => [{ due: 0n, ok: 0n }]) });
    await expect(s2.compliance()).resolves.toMatchObject({ resolvedWithDeadline: 0, withinDeadline: 0, compliance: 100 });
  });
});

describe("SlaService holidays + recalc", () => {
  it("createHoliday defaults region from SLA_REGION env and audits", async () => {
    const prev = process.env.SLA_REGION;
    process.env.SLA_REGION = "EU";
    try {
      const { svc, db, audit } = setup();
      await svc.createHoliday({ date: "2026-12-25", name: "Christmas" } as any, u, req);
      const data = db.holiday.create.mock.calls[0][0].data;
      expect(data.region).toBe("EU");
      expect(data.date).toBeInstanceOf(Date);
      expect(audit.log.mock.calls[0][1]).toBe("HOLIDAY_CREATED");
    } finally { if (prev === undefined) delete process.env.SLA_REGION; else process.env.SLA_REGION = prev; }
  });
  it("recalc: 404 missing incident, 400 without policy, deadlines from stored policy otherwise", async () => {
    const created = new Date("2026-01-07T10:00:00");
    const { svc: s404 } = setup({ incident: { findUnique: jest.fn(async () => null) } });
    await expect(s404.recalc("nope")).rejects.toBeInstanceOf(NotFoundException);
    const { svc: s400 } = setup({ incident: { findUnique: jest.fn(async () => ({ id: "i", slaPolicyId: null, createdAt: created })) } });
    await expect(s400.recalc("i")).rejects.toThrow("No SLA policy on incident");
    const { svc, db } = setup();
    await svc.recalc("inc1");
    const call = db.incident.update.mock.calls[0][0];
    expect(db.incident.findUnique).toHaveBeenCalledWith({ where: { id: "inc1" } });
    expect(db.sLAPolicy.findUnique).toHaveBeenCalledWith({ where: { id: "pol1" } });
    expect(call.where).toEqual({ id: "inc1", version: 7 }); // optimistic-concurrency guard is sent
    expect(call.data.version).toEqual({ increment: 1 });
    expect(call.data.responseDueAt.getTime()).toBe(created.getTime() + 60 * 60000);
    expect(call.data.resolutionDueAt.getTime()).toBe(created.getTime() + 480 * 60000);
  });
  it("recalc maps a lost optimistic-concurrency race to 409", async () => {
    const { svc } = setup({ incident: { findUnique: jest.fn(async () => ({ id: "i", slaPolicyId: "pol1", createdAt: new Date() })), update: jest.fn(async () => { throw { code: "P2025" }; }) } });
    await expect(svc.recalc("i")).rejects.toThrow("modified concurrently");
  });
});

describe("SlaService listings and holiday writes", () => {
  it("policies and holidays are paginated", async () => {
    const { svc, db } = setup();
    const pol: any = await svc.policies({ page: "2", limit: "5" });
    expect(db.sLAPolicy.findMany.mock.calls[0][0]).toMatchObject({ skip: 5, take: 5, orderBy: { createdAt: "asc" } });
    expect(pol.meta).toMatchObject({ total: 1, page: 2, limit: 5 });
    const hol: any = await svc.holidays({});
    expect(db.holiday.findMany.mock.calls[0][0]).toMatchObject({ skip: 0, take: 20, orderBy: { date: "asc" } });
    expect(hol.meta.total).toBe(1);
  });
  it("deletePolicy and deleteHoliday delete by id", async () => {
    const { svc, db } = setup();
    await expect(svc.deletePolicy("pol1")).resolves.toEqual({ success: true });
    expect(db.sLAPolicy.delete).toHaveBeenCalledWith({ where: { id: "pol1" } });
    await expect(svc.deleteHoliday("h1")).resolves.toEqual({ success: true });
    expect(db.holiday.delete).toHaveBeenCalledWith({ where: { id: "h1" } });
  });
  it("updateHoliday converts the date only when supplied", async () => {
    const { svc, db } = setup();
    await svc.updateHoliday("h1", { date: "2026-12-25", name: "Xmas", region: "IN" } as any);
    expect(db.holiday.update.mock.calls[0][0].data.date).toBeInstanceOf(Date);
    await svc.updateHoliday("h1", { name: "Xmas 2" } as any);
    expect(db.holiday.update.mock.calls[1][0].data).toEqual({ name: "Xmas 2", region: undefined });
  });
});

describe("SlaService mutation hardening", () => {
  // These pin the exact Prisma arguments / audit payloads that a surviving mutant
  // could otherwise change silently (report from Stryker, 2026-12-23).
  it("policies includes the category relation and counts without a filter", async () => {
    const { svc, db } = setup();
    await svc.policies({});
    expect(db.sLAPolicy.findMany.mock.calls[0][0].include).toEqual({ category: true });
    expect(db.sLAPolicy.count).toHaveBeenCalledWith();
  });
  it("createPolicy keeps isActive=false and audits the exact payload", async () => {
    const { svc, db, audit } = setup();
    await svc.createPolicy({ name: "Bronze", responseMinutes: 10, resolutionMinutes: 20, isActive: false, priority: "LOW", categoryId: "c1" } as any, u, req);
    const data = db.sLAPolicy.create.mock.calls[0][0].data;
    expect(data.isActive).toBe(false);
    expect(data.priority).toBe("LOW");
    expect(data.categoryId).toBe("c1");
    expect(audit.log.mock.calls[0]).toEqual(["mgr1", "SLA_POLICY_CREATED", "SLAPolicy", "pol1", { name: "Bronze" }, req]);
  });
  it("updatePolicy passes every allowlisted field through", async () => {
    const { svc, db } = setup();
    await svc.updatePolicy("pol1", { name: "N", description: "D", priority: "HIGH", categoryId: "c1", timezone: "UTC", isActive: false } as any);
    expect(db.sLAPolicy.update.mock.calls[0][0]).toEqual({
      where: { id: "pol1" },
      data: { name: "N", description: "D", priority: "HIGH", categoryId: "c1", timezone: "UTC", isActive: false },
    });
  });
  it("updatePolicy with a minimal dto writes only that field (no undefined keys)", async () => {
    const { svc, db } = setup();
    await svc.updatePolicy("pol1", { name: "Only" } as any);
    const data = db.sLAPolicy.update.mock.calls[0][0].data;
    expect(Object.keys(data)).toEqual(["name"]);
  });
  it("breaches sends the full query shape to findMany and count", async () => {
    const { svc, db } = setup();
    await svc.breaches({ page: "1", limit: "20" });
    const arg = db.sLAEvent.findMany.mock.calls[0][0];
    expect(arg).toMatchObject({ skip: 0, take: 20, orderBy: { createdAt: "desc" }, include: { incident: true, policy: true } });
    expect(arg.where).toEqual({ type: { in: ["RESPONSE_BREACH", "RESOLUTION_BREACH"] } });
    expect(db.sLAEvent.count).toHaveBeenCalledWith({ where: arg.where });
  });
  it("compliance survives an empty aggregate row", async () => {
    const { svc } = setup({ $queryRaw: jest.fn(async () => []) });
    await expect(svc.compliance()).resolves.toEqual({ resolvedWithDeadline: 0, withinDeadline: 0, compliance: 100 });
  });
  it("createHoliday defaults the region to IN and audits the exact payload", async () => {
    const prev = process.env.SLA_REGION;
    delete process.env.SLA_REGION;
    try {
      const { svc, db, audit } = setup();
      await svc.createHoliday({ date: "2026-12-25", name: "Christmas" } as any, u, req);
      expect(db.holiday.create.mock.calls[0][0].data.region).toBe("IN");
      expect(audit.log.mock.calls[0]).toEqual(["mgr1", "HOLIDAY_CREATED", "Holiday", "h1", { date: "2026-12-25", name: "Christmas" }, req]);
    } finally { if (prev === undefined) delete process.env.SLA_REGION; else process.env.SLA_REGION = prev; }
  });
  it("createHoliday prefers an explicit dto region over the environment", async () => {
    const { svc, db } = setup();
    await svc.createHoliday({ date: "2026-12-25", name: "X", region: "US" } as any, u, req);
    expect(db.holiday.create.mock.calls[0][0].data.region).toBe("US");
  });
  it("updateHoliday targets the row by id", async () => {
    const { svc, db } = setup();
    await svc.updateHoliday("h1", { name: "N" } as any);
    expect(db.holiday.update.mock.calls[0][0].where).toEqual({ id: "h1" });
  });
});