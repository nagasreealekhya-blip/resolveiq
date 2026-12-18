import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { RolesService } from "./roles.service";

function setup(over: any = {}) {
  const db: any = {
    role: {
      count: jest.fn(async () => 0),
      findMany: jest.fn(async () => []),
      create: jest.fn(async ({ data }: any) => ({ id: "r1", ...data })),
      findUnique: jest.fn(async () => null),
      delete: jest.fn(async () => ({})),
      ...(over.role || {}),
    },
    userRole: { count: jest.fn(async () => 0), ...(over.userRole || {}) },
    ...Object.fromEntries(Object.entries(over).filter(([k]) => !["role", "userRole"].includes(k))),
  };
  const audit = { log: jest.fn(async () => {}) };
  const rolePerms = { apply: jest.fn(async () => 3) };
  const actor = { sub: "admin1", email: "a@x", roles: ["SUPER_ADMIN"], permissions: ["*"] };
  return { svc: new RolesService(db, audit as any, rolePerms as any), db, audit, rolePerms, actor, req: { ip: "127.0.0.1" } as any };
}

describe("RolesService behaviour", () => {
  it("lists roles with permissions and user counts, enveloped + paginated", async () => {
    const { svc, db } = setup();
    const out: any = await svc.list({});
    expect(out).toEqual({ data: [], meta: { total: 0, page: 1, limit: 20, totalPages: 0 } });
    expect(db.role.findMany).toHaveBeenCalledWith(expect.objectContaining({
      include: expect.objectContaining({ permissions: expect.anything(), _count: expect.anything() }),
      orderBy: { name: "asc" },
    }));
  });

  it("rejects a blank role name before touching the database", async () => {
    const { svc, db, actor, req } = setup();
    await expect(svc.create({ name: "  " } as any, actor, req)).rejects.toBeInstanceOf(BadRequestException);
    expect(db.role.create).not.toHaveBeenCalled();
  });

  it("creates a role and applies requested permissions", async () => {
    const { svc, audit, rolePerms, actor, req } = setup();
    const r: any = await svc.create({ name: "AUDITOR", description: "read only", permissionCodes: ["roles:read"] } as any, actor, req);
    expect(r.name).toBe("AUDITOR");
    expect(rolePerms.apply).toHaveBeenCalledWith("r1", ["roles:read"], actor, req);
    expect(audit.log).toHaveBeenCalledWith("admin1", "ROLE_CREATED", "Role", "r1", { name: "AUDITOR" }, req);
  });

  it("does not apply permissions when none are supplied", async () => {
    const { svc, rolePerms, actor, req } = setup();
    await svc.create({ name: "EMPTY" } as any, actor, req);
    expect(rolePerms.apply).not.toHaveBeenCalled();
  });

  it("returns 404 when updating permissions of a missing role", async () => {
    const { svc, rolePerms, actor, req } = setup();
    await expect(svc.setPerms("missing", { codes: ["x"] } as any, actor, req)).rejects.toBeInstanceOf(NotFoundException);
    expect(rolePerms.apply).not.toHaveBeenCalled();
  });

  it("prefers `codes`, falls back to `permissionCodes`, then to an empty list", async () => {
    const role = { id: "r1", name: "R" };
    const { svc, db, rolePerms, actor, req } = setup({ role: { findUnique: jest.fn(async () => role) } });
    rolePerms.apply.mockResolvedValueOnce(2);
    const out: any = await svc.setPerms("r1", { codes: ["a", "b"], permissionCodes: ["ignored"] } as any, actor, req);
    expect(rolePerms.apply).toHaveBeenLastCalledWith("r1", ["a", "b"], actor, req);
    expect(out).toEqual({ success: true, count: 2 });
    await svc.setPerms("r1", { permissionCodes: ["c"] } as any, actor, req);
    expect(rolePerms.apply).toHaveBeenLastCalledWith("r1", ["c"], actor, req);
    await svc.setPerms("r1", {} as any, actor, req);
    expect(rolePerms.apply).toHaveBeenLastCalledWith("r1", [], actor, req);
    expect(db.role.findUnique).toHaveBeenCalledTimes(3);
  });

  it("returns 404 when deleting a missing role", async () => {
    const { svc, actor, req } = setup();
    await expect(svc.remove("missing", actor, req)).rejects.toBeInstanceOf(NotFoundException);
  });

  it("refuses to delete a role that is still assigned", async () => {
    const { svc, db, actor, req } = setup({
      role: { findUnique: jest.fn(async () => ({ id: "r1", name: "R" })) },
      userRole: { count: jest.fn(async () => 2) },
    });
    await expect(svc.remove("r1", actor, req)).rejects.toThrow("assigned to 2 user");
    expect(db.role.delete).not.toHaveBeenCalled();
  });

  it("deletes an unassigned role and audits it", async () => {
    const { svc, db, audit, actor, req } = setup({
      role: { findUnique: jest.fn(async () => ({ id: "r1", name: "R" })) },
    });
    await expect(svc.remove("r1", actor, req)).resolves.toEqual({ success: true });
    expect(db.role.delete).toHaveBeenCalledWith({ where: { id: "r1" } });
    expect(audit.log).toHaveBeenCalledWith("admin1", "ROLE_DELETED", "Role", "r1", { name: "R" }, req);
  });

  it("maps a concurrent-assignment foreign-key error to 409", async () => {
    const { svc, actor, req } = setup({
      role: { findUnique: jest.fn(async () => ({ id: "r1", name: "R" })), delete: jest.fn(async () => { const e: any = new Error("fk"); e.code = "P2003"; throw e; }) },
    });
    await expect(svc.remove("r1", actor, req)).rejects.toBeInstanceOf(ConflictException);
  });
});
