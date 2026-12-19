import { BadRequestException } from "@nestjs/common";
import { CategoriesService } from "./categories.service";

function setup() {
  const db: any = { incidentCategory: {
    findMany: jest.fn(async () => []), count: jest.fn(async () => 0),
    create: jest.fn(async ({ data }: any) => ({ id: "c1", ...data })),
    update: jest.fn(async ({ data }: any) => ({ id: "c1", ...data })),
    delete: jest.fn(async () => ({})),
  } };
  return { s: new CategoriesService(db), db };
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
    await expect(s.create({ name: " " } as any)).rejects.toBeInstanceOf(BadRequestException);
    expect(db.incidentCategory.create).not.toHaveBeenCalled();
  });
  it("updates allowlisted fields only", async () => {
    const { s, db } = setup();
    await s.update("c1", { name: "Network", hacker: "x" } as any);
    expect(db.incidentCategory.update).toHaveBeenCalledWith({ where: { id: "c1" }, data: { name: "Network" } });
  });
  it("deletes by id", async () => {
    const { s, db } = setup();
    await expect(s.remove("c1")).resolves.toEqual({ success: true });
    expect(db.incidentCategory.delete).toHaveBeenCalledWith({ where: { id: "c1" } });
  });
});
