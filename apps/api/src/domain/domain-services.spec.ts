import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { AssetsService } from "./assets.service";
import { RisksService } from "./risks.service";

/** Service-layer tests for the Assets/Risks extraction (10/10 Phase 2). */

const u: any = { sub: "u1", email: "a@x.local", roles: ["SUPER_ADMIN"], permissions: ["*"] };
const req: any = {};

function assetSetup(over: any = {}) {
  const db: any = {
    asset: {
      findMany: jest.fn(async () => [{ id: "a1" }]),
      count: jest.fn(async () => 1),
      create: jest.fn(async ({ data }: any) => ({ id: "a1", status: "IN_USE", ...data })),
      findUnique: jest.fn(async () => ({ id: "a1", name: "Laptop" })),
      update: jest.fn(async ({ data }: any) => ({ id: "a1", status: "IN_STOCK", ...data })),
      delete: jest.fn(async () => ({})),
      ...over,
    },
  };
  const audit: any = { log: jest.fn(async () => {}) };
  return { svc: new AssetsService(db, audit), db, audit };
}

describe("AssetsService", () => {
  it("list paginates and passes filters through", async () => {
    const { svc, db } = assetSetup();
    const out: any = await svc.list({ status: "IN_USE", page: "1", limit: "10" });
    expect(out.data).toHaveLength(1);
    expect(out.meta.total).toBe(1);
    expect(db.asset.findMany.mock.calls[0][0].where).toMatchObject({ status: "IN_USE" });
  });
  it("create requires a name and a valid status", async () => {
    const { svc } = assetSetup();
    await expect(svc.create({ name: "  " } as any, u, req)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.create({ name: "L", status: "BROKEN" } as any, u, req)).rejects.toBeInstanceOf(BadRequestException);
  });
  it("duplicate serialNumber (P2002) maps to 400, other errors propagate", async () => {
    const { svc: s1 } = assetSetup({ create: jest.fn(async () => { throw { code: "P2002" }; }) });
    await expect(s1.create({ name: "L", serialNumber: "S1" } as any, u, req)).rejects.toBeInstanceOf(BadRequestException);
    const { svc: s2 } = assetSetup({ create: jest.fn(async () => { throw new Error("db down"); }) });
    await expect(s2.create({ name: "L" } as any, u, req)).rejects.toThrow("db down");
  });
  it("create/update/delete audit after write with the right actions", async () => {
    const { svc, audit } = assetSetup();
    await svc.create({ name: "Laptop", purchaseDate: "2026-01-15" } as any, u, req);
    await svc.update("a1", { status: "IN_STOCK" } as any, u, req);
    await svc.remove("a1", u, req);
    expect(audit.log.mock.calls.map((c: any[]) => c[1])).toEqual(["ASSET_CREATED", "ASSET_UPDATED", "ASSET_DELETED"]);
  });
  it("get 404s on missing asset; update validates status before writing", async () => {
    const { svc, db } = assetSetup({ findUnique: jest.fn(async () => null) });
    await expect(svc.get("nope")).rejects.toBeInstanceOf(NotFoundException);
    await expect(svc.update("a1", { status: "NOPE" } as any, u, req)).rejects.toBeInstanceOf(BadRequestException);
    expect(db.asset.update).not.toHaveBeenCalled();
  });
});

function riskSetup(over: any = {}) {
  const db: any = {
    risk: {
      findMany: jest.fn(async () => [{ id: "r1" }]),
      count: jest.fn(async () => 1),
      create: jest.fn(async ({ data }: any) => ({ id: "r1", riskLevel: "HIGH", ...data })),
      findUnique: jest.fn(async () => ({ id: "r1", title: "Outage", likelihood: 4, impactScore: 3, inherentScore: 12, riskLevel: "HIGH" })),
      update: jest.fn(async ({ data }: any) => ({ id: "r1", status: "OPEN", riskLevel: "CRITICAL", ...data })),
      delete: jest.fn(async () => ({})),
      ...over,
    },
  };
  const audit: any = { log: jest.fn(async () => {}) };
  return { svc: new RisksService(db, audit), db, audit };
}

describe("RisksService", () => {
  it("create defaults owner to the creator and computes server-side scores (client scores ignored)", async () => {
    const { svc, db } = riskSetup();
    await svc.create({ title: "Outage", likelihood: 4, impactScore: 4, inherentScore: 1, riskLevel: "LOW" } as any, u, req);
    const data = db.risk.create.mock.calls[0][0].data;
    expect(data.ownerId).toBe("u1");
    expect(data.inherentScore).toBe(16); // 4x4 — not the client-supplied 1
    expect(data.riskLevel).toBe("CRITICAL");
  });
  it("create requires a title", async () => {
    const { svc } = riskSetup();
    await expect(svc.create({ title: "" } as any, u, req)).rejects.toBeInstanceOf(BadRequestException);
  });
  it("update recomputes from stored base when only one dimension changes", async () => {
    const { svc, db } = riskSetup();
    await svc.update("r1", { likelihood: 5 } as any, u, req);
    const data = db.risk.update.mock.calls[0][0].data;
    expect(data.inherentScore).toBe(15); // stored impact 3 x new likelihood 5
    expect(data.riskLevel).toBe("CRITICAL");
  });
  it("update/get 404 on missing risk; delete audits", async () => {
    const { svc, audit } = riskSetup({ findUnique: jest.fn(async () => null) });
    await expect(svc.get("nope")).rejects.toBeInstanceOf(NotFoundException);
    await expect(svc.update("nope", { title: "x" } as any, u, req)).rejects.toBeInstanceOf(NotFoundException);
    const { svc: s2, audit: a2 } = riskSetup();
    await s2.remove("r1", u, req);
    expect(a2.log.mock.calls[0][1]).toBe("RISK_DELETED");
    expect(audit.log).not.toHaveBeenCalled();
  });
});

describe("optimistic concurrency (assets/risks)", () => {
  it("asset update guards on the loaded version, increments, and 409s on conflict", async () => {
    const { svc, db } = assetSetup({ findUnique: jest.fn(async () => ({ id: "a1", version: 4 })) });
    await svc.update("a1", { name: "New" } as any, u, req);
    expect(db.asset.update.mock.calls[0][0].where).toEqual({ id: "a1", version: 4 });
    expect(db.asset.update.mock.calls[0][0].data.version).toEqual({ increment: 1 });

    const { svc: s2 } = assetSetup({
      findUnique: jest.fn(async () => ({ id: "a1", version: 4 })),
      update: jest.fn(async () => { throw { code: "P2025" }; }),
    });
    await expect(s2.update("a1", { name: "New" } as any, u, req)).rejects.toBeInstanceOf(ConflictException);
  });
  it("asset update 404s (not 500) on a missing asset", async () => {
    const { svc } = assetSetup({ findUnique: jest.fn(async () => null) });
    await expect(svc.update("nope", { name: "x" } as any, u, req)).rejects.toBeInstanceOf(NotFoundException);
  });
  it("risk update guards on the stored version and increments", async () => {
    const { svc, db } = riskSetup({ findUnique: jest.fn(async () => ({ id: "r1", title: "t", likelihood: 2, impactScore: 2, version: 5 })) });
    await svc.update("r1", { title: "t2" } as any, u, req);
    expect(db.risk.update.mock.calls[0][0].where).toEqual({ id: "r1", version: 5 });
    expect(db.risk.update.mock.calls[0][0].data.version).toEqual({ increment: 1 });
  });
});
