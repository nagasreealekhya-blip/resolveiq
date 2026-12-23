import { BadRequestException } from "@nestjs/common";
import { CategoriesService } from "./categories.service";

const actor: any = { sub: "admin1", roles: ["SUPER_ADMIN"], permissions: ["*"] };
const req: any = { ip: "127.0.0.1" };

function setup() {
  const db: any = { incidentCategory: {
    findMany: jest.fn(async () => []), count: jest.fn(async () => 0),
    create: jest.fn(async ({ data }: any) => ({ id: "c1", ...data })),
    update: jest.fn(async ({ data }: any) => ({ id: "c1", ...data })),
    delete: jest.fn(async () => ({})),
  } };
  const audit: any = { log: jest.fn(async () => {}) };
  return { s: new CategoriesService(db, audit), db, audit };
}

describe("CategoriesService", () => {
  it("paginates the list", async () => {
    const { s, db } = setup();
    const out: any = await s.list({ page: "3", limit: "5" });
    expect(db.incidentCategory.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 10, take: 5 }));
    expect(out.meta.page).toBe(3);
  });
  it("rejects a blank name", async () => {
    const { s, db } = setup();
    await expect(s.create({ name: " " } as any, actor, req)).rejects.toBeInstanceOf(BadRequestException);
    expect(db.incidentCategory.create).not.toHaveBeenCalled();
  });
  it("updates allowlisted fields only and audits the mutation", async () => {
    const { s, db, audit } = setup();
    await s.update("c1", { name: "Network", hacker: "x" } as any, actor, req);
    expect(db.incidentCategory.update).toHaveBeenCalledWith({ where: { id: "c1" }, data: { name: "Network" } });
    expect(audit.log).toHaveBeenCalledWith("admin1", "CATEGORY_UPDATED", "IncidentCategory", "c1", { name: "Network" }, req);
  });
  it("deletes by id and audits it", async () => {
    const { s, db, audit } = setup();
    await expect(s.remove("c1", actor, req)).resolves.toEqual({ success: true });
    expect(db.incidentCategory.delete).toHaveBeenCalledWith({ where: { id: "c1" } });
    expect(audit.log).toHaveBeenCalledWith("admin1", "CATEGORY_DELETED", "IncidentCategory", "c1", null, req);
  });
});
