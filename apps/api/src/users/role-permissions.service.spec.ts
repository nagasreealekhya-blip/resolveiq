import { BadRequestException } from "@nestjs/common";
import { RolePermissionsService } from "./role-permissions.service";
import { invalidateClaimsCache } from "../common/auth";

jest.mock("../common/auth", () => ({ invalidateClaimsCache: jest.fn() }));
const invalidate = invalidateClaimsCache as jest.Mock;

const actor = { sub: "admin-1", email: "admin@example.com", roles: ["SUPER_ADMIN"], permissions: ["*"] } as any;

function setup(opts: { known?: string[]; failAudit?: boolean; failCreate?: boolean } = {}) {
  const known = opts.known ?? ["incidents:read", "kb:read"];
  const tx = {
    rolePermission: {
      findMany: jest.fn(async () => [{ permission: { code: "incidents:read" } }]),
      deleteMany: jest.fn(async () => ({ count: 1 })),
      createMany: jest.fn(async () => { if (opts.failCreate) throw new Error("create failed"); return { count: known.length }; }),
    },
    auditLog: { create: jest.fn(async () => { if (opts.failAudit) throw new Error("audit failed"); return {}; }) },
  };
  const db: any = {
    permission: { findMany: jest.fn(async ({ where }: any) => where.code.in.filter((c: string) => known.includes(c)).map((code: string) => ({ id: "p-" + code, code }))) },
    $transaction: jest.fn(async (fn: any) => fn(tx)),
  };
  return { svc: new RolePermissionsService(db), db, tx };
}

beforeEach(() => jest.clearAllMocks());

describe("RolePermissionsService", () => {
  it("applies deduplicated permissions and audits the diff", async () => {
    const { svc, db, tx } = setup();
    await expect(svc.apply("role-1", ["kb:read", "kb:read"], actor, { ip: "1.2.3.4", headers: { "user-agent": "jest" } })).resolves.toBe(1);
    expect(db.permission.findMany).toHaveBeenCalledWith({ where: { code: { in: ["kb:read"] } } });
    expect(tx.rolePermission.createMany).toHaveBeenCalledWith({ data: [{ roleId: "role-1", permissionId: "p-kb:read" }] });
    expect(tx.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ actorId: "admin-1", action: "ROLE_PERMISSIONS_CHANGED", resourceId: "role-1", metadata: { before: ["incidents:read"], after: ["kb:read"] }, ipAddress: "1.2.3.4" }) });
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it("rejects unknown codes before opening a transaction", async () => {
    const { svc, db } = setup();
    await expect(svc.apply("role-1", ["kb:read", "nope:perm"], actor)).rejects.toThrow(BadRequestException);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("does not invalidate cached claims when the audit write rolls the transaction back", async () => {
    const { svc } = setup({ failAudit: true });
    await expect(svc.apply("role-1", ["kb:read"], actor)).rejects.toThrow("audit failed");
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("does not invalidate cached claims when the permission write fails", async () => {
    const { svc, tx } = setup({ failCreate: true });
    await expect(svc.apply("role-1", ["kb:read"], actor)).rejects.toThrow("create failed");
    expect(tx.auditLog.create).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("skips the audit row when there is no actor but still drops cached claims", async () => {
    const { svc, tx } = setup();
    await svc.apply("role-1", ["kb:read"]);
    expect(tx.auditLog.create).not.toHaveBeenCalled();
    expect(invalidate).toHaveBeenCalledTimes(1);
  });
});
