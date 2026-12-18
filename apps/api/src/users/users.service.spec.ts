import { BadRequestException, NotFoundException } from "@nestjs/common";
import { UsersService } from "./users.service";

/** Service-layer tests for the Users extraction (10/10 Phase 2). */

const actor: any = { sub: "admin1", email: "admin@x.local", roles: ["SUPER_ADMIN"], permissions: ["*"] };
const req: any = {};

function setup(over: any = {}, txOver: any = {}) {
  const tx: any = {
    user: { update: jest.fn(async () => ({ id: "u9" })) },
    role: { findMany: jest.fn(async () => [{ id: "r-agent", name: "AGENT" }]) },
    userRole: { deleteMany: jest.fn(async () => ({})), createMany: jest.fn(async () => ({})) },
    ...txOver,
  };
  const db: any = {
    user: {
      findMany: jest.fn(async () => [{ id: "u9" }]),
      count: jest.fn(async () => 1),
      findFirst: jest.fn(async () => ({ id: "u9", email: "target@x.local" })),
      findUnique: jest.fn(async () => null),
      create: jest.fn(async ({ data }: any) => ({ id: "u9", email: data.email })),
      update: jest.fn(async () => ({})),
      ...over,
    },
    role: { findMany: jest.fn(async ({ where }: any) => where.name.in.map((n: string) => ({ id: "r-" + n.toLowerCase(), name: n }))) },
    refreshToken: { updateMany: jest.fn(async () => ({})) },
    userMfa: { deleteMany: jest.fn(async () => ({})) },
    $transaction: jest.fn(async (fn: any) => fn(tx)),
  };
  const audit: any = { log: jest.fn(async () => {}) };
  return { svc: new UsersService(db, audit), db, tx, audit };
}

describe("UsersService.create", () => {
  it("requires identity fields and an admin-set password (no defaults)", async () => {
    const { svc } = setup();
    await expect(svc.create({ firstName: "A", lastName: "B", password: "longenough1" } as any, actor, req)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.create({ email: "e@x.local", firstName: "A", lastName: "B" } as any, actor, req)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.create({ email: "e@x.local", firstName: "A", lastName: "B", password: "short" } as any, actor, req)).rejects.toBeInstanceOf(BadRequestException);
  });
  it("rejects duplicate email and unknown roles; defaults role to EMPLOYEE", async () => {
    const { svc: s1 } = setup({ findUnique: jest.fn(async () => ({ id: "other" })) });
    await expect(s1.create({ email: "dup@x.local", firstName: "A", lastName: "B", password: "longenough1" } as any, actor, req)).rejects.toThrow(/Email exists/);
    const { svc: s2, db: d2 } = setup({ findUnique: jest.fn(async () => null) }, {});
    // role.findMany (top-level db) returns rows only for known names — simulate partial match:
    d2.role.findMany = jest.fn(async () => [{ id: "r1", name: "AGENT" }]);
    await expect(s2.create({ email: "e@x.local", firstName: "A", lastName: "B", password: "longenough1", roles: ["AGENT", "WIZARD"] } as any, actor, req)).rejects.toThrow(/WIZARD/);
    const { svc: s3, db: d3 } = setup();
    await s3.create({ email: "e@x.local", firstName: "A", lastName: "B", password: "longenough1" } as any, actor, req);
    const data = d3.user.create.mock.calls[0][0].data;
    expect(data.passwordHash).toMatch(/^\$2[aby]\$/); // bcrypt hash, never plaintext
    expect(data.passwordHash).not.toContain("longenough1");
    expect(data.userRoles.create).toEqual([{ roleId: "r-employee" }]);
  });
});

describe("UsersService.update", () => {
  it("allowlist blocks mass-assignment of deletedAt/id/passwordHash", async () => {
    const { svc, tx } = setup();
    await svc.update("u9", { firstName: "New", deletedAt: "2026-01-01", id: "hijack", passwordHash: "plaintext" } as any, actor, req);
    const data = tx.user.update.mock.calls[0][0].data;
    expect(data.firstName).toBe("New");
    expect(data.deletedAt).toBeUndefined();
    expect(data.id).toBeUndefined();
    expect(data.passwordHash).toBeUndefined();
  });
  it("rejects short passwords and email clashes with other users", async () => {
    const { svc } = setup();
    await expect(svc.update("u9", { password: "short" } as any, actor, req)).rejects.toBeInstanceOf(BadRequestException);
    const { svc: s2 } = setup({ findUnique: jest.fn(async () => ({ id: "someone-else" })) });
    await expect(s2.update("u9", { email: "taken@x.local" } as any, actor, req)).rejects.toThrow(/Email exists/);
  });
  it("role replacement runs inside the transaction (delete + createMany)", async () => {
    const { svc, tx } = setup();
    await svc.update("u9", { roles: ["AGENT"] } as any, actor, req);
    expect(tx.userRole.deleteMany).toHaveBeenCalledWith({ where: { userId: "u9" } });
    expect(tx.userRole.createMany).toHaveBeenCalledWith({ data: [{ userId: "u9", roleId: "r-agent" }] });
  });
});

describe("UsersService.remove / resetMfa / get", () => {
  it("cannot deactivate yourself", async () => {
    const { svc, db } = setup();
    await expect(svc.remove("admin1", actor, req)).rejects.toBeInstanceOf(BadRequestException);
    expect(db.user.update).not.toHaveBeenCalled();
  });
  it("deactivation soft-deletes, revokes refresh tokens, and audits", async () => {
    const { svc, db, audit } = setup();
    await svc.remove("u9", actor, req);
    expect(db.user.update.mock.calls[0][0].data.isActive).toBe(false);
    expect(db.refreshToken.updateMany).toHaveBeenCalled();
    expect(audit.log.mock.calls[0][1]).toBe("USER_DEACTIVATED");
  });
  it("MFA reset wipes enrollment + sessions and audits; 404 on missing user", async () => {
    const { svc, db, audit } = setup();
    await svc.resetMfa("u9", actor, req);
    expect(db.userMfa.deleteMany).toHaveBeenCalledWith({ where: { userId: "u9" } });
    expect(audit.log.mock.calls[0][1]).toBe("MFA_RESET_BY_ADMIN");
    const { svc: s2 } = setup({ findFirst: jest.fn(async () => null) });
    await expect(s2.resetMfa("nope", actor, req)).rejects.toBeInstanceOf(NotFoundException);
    await expect(s2.get("nope")).rejects.toBeInstanceOf(NotFoundException);
  });
});
