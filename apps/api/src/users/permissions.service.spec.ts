import { PermissionsService } from "./permissions.service";

function setup() {
  const db: any = { permission: {
    findMany: jest.fn(async () => []), count: jest.fn(async () => 0),
    create: jest.fn(async ({ data }: any) => ({ id: "perm1", ...data })),
  } };
  return { s: new PermissionsService(db), db };
}

describe("PermissionsService", () => {
  it("paginates the catalogue ordered by code", async () => {
    const { s, db } = setup();
    const out: any = await s.list({ page: "2", limit: "10" });
    expect(db.permission.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 10, take: 10, orderBy: { code: "asc" } }));
    expect(out.meta.page).toBe(2);
  });
  it("creates a permission with its code, description and resource", async () => {
    const { s, db } = setup();
    const out: any = await s.create({ code: "incidents:read", description: "Read incidents", resource: "incidents" } as any);
    expect(out).toMatchObject({ code: "incidents:read", resource: "incidents" });
    expect(db.permission.create).toHaveBeenCalledWith({ data: { code: "incidents:read", description: "Read incidents", resource: "incidents" } });
  });
});
