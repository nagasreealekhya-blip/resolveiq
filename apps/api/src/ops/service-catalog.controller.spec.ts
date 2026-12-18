import { BadRequestException, NotFoundException } from "@nestjs/common";
import { ServiceCatalogController } from "./service-catalog.controller";

const perms = (method: keyof ServiceCatalogController) => Reflect.getMetadata("permissions", (ServiceCatalogController.prototype as any)[method]);

function setup(over: any = {}) {
  const db: any = {
    serviceCatalogItem: {
      findMany: jest.fn(async () => []), count: jest.fn(async () => 0), findUnique: jest.fn(async () => null),
      create: jest.fn(async ({ data }: any) => ({ id: "c1", ...data })), update: jest.fn(async ({ data }: any) => ({ id: "c1", ...data })),
      ...(over.item || {}),
    },
    team: { findUnique: jest.fn(async () => null), ...(over.team || {}) },
  };
  const audit = { log: jest.fn(async () => {}) };
  const actor: any = { sub: "a1", email: "a@x", roles: ["MANAGER"], permissions: ["catalog:manage"] };
  return { c: new ServiceCatalogController(db, audit as any), db, audit, actor, req: { ip: "127.0.0.1" } as any };
}

describe("ServiceCatalogController authorization metadata", () => {
  it("requires catalog:manage for mutations", () => {
    expect(perms("create")).toEqual(["catalog:manage"]);
    expect(perms("update")).toEqual(["catalog:manage"]);
    expect(perms("remove")).toEqual(["catalog:manage"]);
  });
  it("allows read or manage for listing and detail", () => {
    expect(perms("list")).toEqual(["catalog:read", "catalog:manage"]);
    expect(perms("get")).toEqual(["catalog:read", "catalog:manage"]);
  });
});

describe("ServiceCatalogController behaviour", () => {
  it("hides inactive items from non-managers", async () => {
    const { c, db } = setup();
    const employee: any = { sub: "e1", roles: ["EMPLOYEE"], permissions: ["catalog:read"] };
    await c.list({ includeInactive: "true" } as any, employee);
    expect(db.serviceCatalogItem.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: expect.objectContaining({ isActive: true }) }));
  });
  it("lets managers include inactive items and filters by category/search", async () => {
    const { c, db, actor } = setup();
    await c.list({ includeInactive: "true", category: "Hardware", search: "vpn" } as any, actor);
    const arg = db.serviceCatalogItem.findMany.mock.calls[0][0];
    expect(arg.where.isActive).toBeUndefined();
    expect(arg.where.category).toBe("Hardware");
    expect(arg.where.OR).toHaveLength(2);
  });
  it("rejects blank and duplicate names", async () => {
    const { c, db, actor, req } = setup();
    await expect(c.create({ name: " " } as any, actor, req)).rejects.toBeInstanceOf(BadRequestException);
    expect(db.serviceCatalogItem.create).not.toHaveBeenCalled();
    const dup = setup({ item: { findUnique: jest.fn(async () => ({ id: "x" })) } });
    await expect(dup.c.create({ name: "Laptop" } as any, dup.actor, dup.req)).rejects.toThrow("name already exists");
  });
  it("rejects an unknown fulfillment team", async () => {
    const { c, actor, req } = setup();
    await expect(c.create({ name: "X", fulfillmentTeamId: "nope" } as any, actor, req)).rejects.toThrow("fulfillmentTeamId does not exist");
  });
  it("creates an item with defaults and audits it", async () => {
    const { c, audit, actor, req } = setup();
    const out: any = await c.create({ name: "Printer setup" } as any, actor, req);
    expect(out).toMatchObject({ name: "Printer setup", category: "General", defaultPriority: "MEDIUM", isActive: true });
    expect(audit.log).toHaveBeenCalledWith("a1", "CATALOG_ITEM_CREATED", "ServiceCatalogItem", "c1", { name: "Printer setup" }, req);
  });
  it("404s detail and update for a missing item", async () => {
    const { c, actor, req } = setup();
    await expect(c.get("missing")).rejects.toBeInstanceOf(NotFoundException);
    await expect(c.update("missing", { name: "x" } as any, actor, req)).rejects.toBeInstanceOf(NotFoundException);
  });
  it("updates only allowlisted fields", async () => {
    const { c, db, actor, req } = setup({ item: { findUnique: jest.fn(async ({ where }: any) => where.name ? null : ({ id: "c1", name: "Old" })) } });
    await c.update("c1", { name: "New", hacker: "x", id: "evil" } as any, actor, req);
    expect(db.serviceCatalogItem.update).toHaveBeenCalledWith(expect.objectContaining({ data: { name: "New" } }));
  });
  it("soft-deletes (retires) instead of destroying request history", async () => {
    const { c, db, audit, actor, req } = setup({ item: { findUnique: jest.fn(async () => ({ id: "c1", name: "Old" })) } });
    await expect(c.remove("c1", actor, req)).resolves.toEqual({ success: true });
    expect(db.serviceCatalogItem.update).toHaveBeenCalledWith({ where: { id: "c1" }, data: { isActive: false } });
    expect(audit.log).toHaveBeenCalledWith("a1", "CATALOG_ITEM_RETIRED", "ServiceCatalogItem", "c1", { name: "Old" }, req);
  });
});
