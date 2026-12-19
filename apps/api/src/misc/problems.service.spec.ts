import { BadRequestException, NotFoundException } from "@nestjs/common";
import { ProblemsService } from "./problems.service";

function setup(over: any = {}) {
  const db: any = {
    problem: {
      findMany: jest.fn(async () => []), count: jest.fn(async () => 0),
      create: jest.fn(async ({ data }: any) => ({ id: "p1", ...data })),
      findUnique: jest.fn(async () => null),
      update: jest.fn(async ({ data }: any) => ({ id: "p1", ...data })),
      delete: jest.fn(async () => ({})),
      ...(over.problem || {}),
    },
  };
  return { s: new ProblemsService(db), db };
}
const actor: any = { sub: "u1", roles: ["AGENT"], permissions: [] };

describe("ProblemsService", () => {
  it("filters by status and paginates", async () => {
    const { s, db } = setup();
    const out: any = await s.list({ status: "OPEN", page: "2", limit: "5" });
    expect(db.problem.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { status: "OPEN" }, skip: 5, take: 5 }));
    expect(out.meta.page).toBe(2);
  });
  it("rejects a blank title and creates with the caller as owner", async () => {
    const { s, db } = setup();
    await expect(s.create({ title: " " } as any, actor)).rejects.toBeInstanceOf(BadRequestException);
    const out: any = await s.create({ title: "Mail outage" } as any, actor);
    expect(out.ownerId).toBe("u1");
    expect(db.problem.create).toHaveBeenCalledTimes(1);
  });
  it("connects incidents on create and sets them on update", async () => {
    const { s, db } = setup();
    await s.create({ title: "X", incidentIds: ["i1", "i2"] } as any, actor);
    expect(db.problem.create.mock.calls[0][0].data.incidents).toEqual({ connect: [{ id: "i1" }, { id: "i2" }] });
    await s.update("p1", { title: "Y", incidentIds: ["i3"] } as any);
    expect(db.problem.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: expect.objectContaining({ incidents: { set: [{ id: "i3" }] } }) });
  });
  it("updates allowlisted fields only when no incidentIds are sent", async () => {
    const { s, db } = setup();
    await s.update("p1", { title: "Y", hacker: "x" } as any);
    expect(db.problem.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { title: "Y" } });
  });
  it("404s a missing problem and deletes by id", async () => {
    const { s, db } = setup();
    await expect(s.get("nope")).rejects.toBeInstanceOf(NotFoundException);
    await expect(s.remove("p1")).resolves.toEqual({ success: true });
    expect(db.problem.delete).toHaveBeenCalledWith({ where: { id: "p1" } });
  });
});
