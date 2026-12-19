import { BadRequestException } from "@nestjs/common";
import { PrioritiesService } from "./priorities.service";

function setup() {
  const db: any = { incidentPriority: {
    findMany: jest.fn(async () => []), count: jest.fn(async () => 0),
    create: jest.fn(async ({ data }: any) => ({ id: "p1", ...data })),
    update: jest.fn(async ({ data }: any) => ({ id: "p1", ...data })),
    delete: jest.fn(async () => ({})),
  } };
  return { s: new PrioritiesService(db), db };
}

describe("PrioritiesService", () => {
  it("requires both name and level when creating", async () => {
    const { s, db } = setup();
    await expect(s.create({ name: " " } as any)).rejects.toBeInstanceOf(BadRequestException);
    await expect(s.create({ name: "P1" } as any)).rejects.toBeInstanceOf(BadRequestException);
    expect(db.incidentPriority.create).not.toHaveBeenCalled();
  });
  it("coerces numeric fields on create", async () => {
    const { s, db } = setup();
    await s.create({ name: "P1", level: "1", responseMinutes: "10", resolutionMinutes: "60" } as any);
    expect(db.incidentPriority.create.mock.calls[0][0].data).toEqual({ name: "P1", level: 1, responseMinutes: 10, resolutionMinutes: 60 });
  });
  it("coerces string numerics on update but never the name", async () => {
    const { s, db } = setup();
    await s.update("p1", { name: "P2", level: "2", responseMinutes: "5" } as any);
    expect(db.incidentPriority.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { name: "P2", level: 2, responseMinutes: 5 } });
  });
  it("deletes by id", async () => {
    const { s, db } = setup();
    await expect(s.remove("p1")).resolves.toEqual({ success: true });
    expect(db.incidentPriority.delete).toHaveBeenCalledWith({ where: { id: "p1" } });
  });
});
