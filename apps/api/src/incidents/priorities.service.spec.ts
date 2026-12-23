import { BadRequestException } from "@nestjs/common";
import { PrioritiesService } from "./priorities.service";

const actor: any = { sub: "admin1", roles: ["SUPER_ADMIN"], permissions: ["*"] };
const req: any = { ip: "127.0.0.1" };

function setup() {
  const db: any = { incidentPriority: {
    findMany: jest.fn(async () => []), count: jest.fn(async () => 0),
    create: jest.fn(async ({ data }: any) => ({ id: "p1", ...data })),
    update: jest.fn(async ({ data }: any) => ({ id: "p1", ...data })),
    delete: jest.fn(async () => ({})),
  } };
  const audit: any = { log: jest.fn(async () => {}) };
  return { s: new PrioritiesService(db, audit), db, audit };
}

describe("PrioritiesService", () => {
  it("requires both name and level when creating", async () => {
    const { s, db } = setup();
    await expect(s.create({ name: " " } as any, actor, req)).rejects.toBeInstanceOf(BadRequestException);
    await expect(s.create({ name: "P1" } as any, actor, req)).rejects.toBeInstanceOf(BadRequestException);
    expect(db.incidentPriority.create).not.toHaveBeenCalled();
  });
  it("coerces numeric fields on create and audits it", async () => {
    const { s, db, audit } = setup();
    await s.create({ name: "P1", level: "1", responseMinutes: "10", resolutionMinutes: "60" } as any, actor, req);
    expect(db.incidentPriority.create.mock.calls[0][0].data).toEqual({ name: "P1", level: 1, responseMinutes: 10, resolutionMinutes: 60 });
    expect(audit.log).toHaveBeenCalledWith("admin1", "PRIORITY_CREATED", "IncidentPriority", "p1", { name: "P1", level: 1 }, req);
  });
  it("coerces string numerics on update but never the name", async () => {
    const { s, db, audit } = setup();
    await s.update("p1", { name: "P2", level: "2", responseMinutes: "5" } as any, actor, req);
    expect(db.incidentPriority.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { name: "P2", level: 2, responseMinutes: 5 } });
    expect(audit.log).toHaveBeenCalledWith("admin1", "PRIORITY_UPDATED", "IncidentPriority", "p1", { name: "P2", level: 2, responseMinutes: 5 }, req);
  });
  it("deletes by id and audits it", async () => {
    const { s, db, audit } = setup();
    await expect(s.remove("p1", actor, req)).resolves.toEqual({ success: true });
    expect(db.incidentPriority.delete).toHaveBeenCalledWith({ where: { id: "p1" } });
    expect(audit.log).toHaveBeenCalledWith("admin1", "PRIORITY_DELETED", "IncidentPriority", "p1", null, req);
  });
});
