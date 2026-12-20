import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { ChangesService } from "./changes.service";

const requesterId = "req1";
const admin = { sub: "admin1", email: "a@b.c", roles: ["SUPER_ADMIN"], permissions: ["*"] } as any;
const approver = { sub: "app1", email: "ap@b.c", roles: ["MANAGER"], permissions: ["changes:approve"] } as any;
const requester = { sub: requesterId, email: "r@b.c", roles: ["MANAGER"], permissions: ["changes:manage"] } as any;

function setup(opts: { change?: any; approvers?: any[]; pending?: any; approvals?: any[]; failUpdate?: boolean } = {}) {
  const tx = {
    changeApproval: {
      findFirst: jest.fn(async () => opts.pending ?? null),
      update: jest.fn(async () => ({})),
      findMany: jest.fn(async () => opts.approvals ?? []),
    },
    changeRequest: { update: jest.fn(async ({ where, data }: any) => { if (opts.failUpdate) throw new Error("db update failed"); return { id: where.id, ...data }; }) },
  };
  const db: any = {
    changeRequest: {
      findUnique: jest.fn(async () => (opts.change === undefined ? { id: "ch1", requesterId, status: "PENDING_APPROVAL", version: 5 } : opts.change)),
      create: jest.fn(async ({ data }: any) => ({ id: "ch1", ...data })),
      update: jest.fn(async ({ where, data }: any) => ({ id: where.id, ...data })),
    },
    changeApproval: { createMany: jest.fn(async () => ({})) },
    user: { findMany: jest.fn(async () => opts.approvers ?? [{ id: "app1", userRoles: [{ role: { name: "MANAGER" } }] }]) },
    $transaction: jest.fn(async (fn: any) => fn(tx)),
  };
  const audit = { log: jest.fn(async () => {}) };
  return { c: new ChangesService(db, audit as any), db, tx, audit };
}

describe("ChangesService approval authorization", () => {
  it("rejects the requester as their own approver on create", async () => {
    const { c, db } = setup();
    await expect(c.create({ title: "t", description: "d", approverIds: [requesterId] } as any, requester, {})).rejects.toThrow("Requester cannot be their own approver");
    expect(db.changeRequest.create).not.toHaveBeenCalled();
  });

  it("rejects unknown or non-manager approvers on create", async () => {
    const unknown = setup({ approvers: [{ id: "app1", userRoles: [{ role: { name: "MANAGER" } }] }] });
    await expect(unknown.c.create({ title: "t", description: "d", approverIds: ["app1", "ghost"] } as any, requester, {})).rejects.toThrow("Unknown approverId(s)");
    const employee = setup({ approvers: [{ id: "app1", userRoles: [{ role: { name: "EMPLOYEE" } }] }] });
    await expect(employee.c.create({ title: "t", description: "d", approverIds: ["app1"] } as any, requester, {})).rejects.toThrow("Approvers must hold MANAGER or SUPER_ADMIN role");
  });

  it("creates a PENDING_APPROVAL change with valid approvers", async () => {
    const { c, db } = setup({ approvers: [{ id: "app1", userRoles: [{ role: { name: "MANAGER" } }] }] });
    const out: any = await c.create({ title: "t", description: "d", approverIds: ["app1"] } as any, requester, {});
    expect(out.status).toBe("PENDING_APPROVAL");
    // The exact mapped rows are asserted, not merely that createMany ran.
    expect(db.changeApproval.createMany).toHaveBeenCalledWith({ data: [{ changeId: "ch1", approverId: "app1" }] });
    expect(db.user.findMany).toHaveBeenCalledWith({
      where: { id: { in: ["app1"] }, deletedAt: null, isActive: true },
      include: { userRoles: { include: { role: true } } },
    });
  });

  it("maps one approval row per approver for a multi-approver change", async () => {
    const { c, db } = setup({ approvers: [
      { id: "app1", userRoles: [{ role: { name: "MANAGER" } }] },
      { id: "app2", userRoles: [{ role: { name: "SUPER_ADMIN" } }] },
    ] });
    await c.create({ title: "t", description: "d", approverIds: ["app1", "app2"] } as any, requester, {});
    expect(db.changeApproval.createMany).toHaveBeenCalledWith({ data: [
      { changeId: "ch1", approverId: "app1" },
      { changeId: "ch1", approverId: "app2" },
    ] });
  });

  it("generic PATCH cannot set approval states", async () => {
    for (const status of ["APPROVED", "REJECTED", "PENDING_APPROVAL"]) {
      const { c, db } = setup();
      await expect(c.update("ch1", { status } as any)).rejects.toThrow(ForbiddenException);
      expect(db.changeRequest.update).not.toHaveBeenCalled();
    }
  });

  it("requester cannot approve their own change (even as admin)", async () => {
    const { c, db } = setup();
    await expect(c.approve("ch1", {} as any, requester, {})).rejects.toThrow("Requesters cannot approve their own change");
    await expect(c.approve("ch1", {} as any, { ...admin, sub: requesterId }, {})).rejects.toThrow("Requesters cannot approve their own change");
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("rejects decisions on changes that are no longer awaiting approval", async () => {
    for (const status of ["APPROVED", "REJECTED", "COMPLETED", "CANCELLED"]) {
      const { c } = setup({ change: { id: "ch1", requesterId, status } });
      await expect(c.approve("ch1", {} as any, approver, {})).rejects.toThrow(BadRequestException);
    }
  });

  it("rejects a non-designated approver without admin rights", async () => {
    const { c, audit } = setup({ pending: null });
    await expect(c.approve("ch1", {} as any, approver, {})).rejects.toThrow(ForbiddenException);
    expect(audit.log).not.toHaveBeenCalled();
  });

  it("records an accurate audit entry after a successful approval", async () => {
    const { c, audit, tx } = setup({ pending: { id: "ap1" }, approvals: [{ status: "APPROVED" }] });
    const out: any = await c.approve("ch1", { comment: "looks good" } as any, approver, { ip: "1.2.3.4" });
    expect(out.status).toBe("APPROVED");
    expect(audit.log).toHaveBeenCalledWith("app1", "CHANGE_APPROVED", "ChangeRequest", "ch1", { comment: "looks good" }, { ip: "1.2.3.4" });
    // The approval row itself and the version-guarded status write are asserted, not just the return value.
    expect(tx.changeApproval.update).toHaveBeenCalledWith({ where: { id: "ap1" }, data: { status: "APPROVED", comment: "looks good", decidedAt: expect.any(Date) } });
    // Approval reads are scoped to this change / this approver's pending row.
    expect(tx.changeApproval.findFirst).toHaveBeenCalledWith({ where: { changeId: "ch1", approverId: "app1", status: "PENDING" } });
    expect(tx.changeApproval.findMany).toHaveBeenCalledWith({ where: { changeId: "ch1" } });
    const reqUpdate = tx.changeRequest.update.mock.calls[0][0];
    expect(reqUpdate.where).toEqual({ id: "ch1", version: 5 });
    expect(reqUpdate.data.version).toEqual({ increment: 1 });
  });

  it("records a rejection audit entry", async () => {
    const { c, audit } = setup({ pending: { id: "ap1" }, approvals: [{ status: "REJECTED" }] });
    const out: any = await c.approve("ch1", { action: "reject", comment: "no" } as any, approver, {});
    expect(out.status).toBe("REJECTED");
    expect(audit.log).toHaveBeenCalledWith("app1", "CHANGE_REJECTED", "ChangeRequest", "ch1", { comment: "no" }, {});
  });

  it("does not audit when the decision transaction fails", async () => {
    const { c, audit } = setup({ pending: { id: "ap1" }, failUpdate: true });
    await expect(c.approve("ch1", {} as any, approver, {})).rejects.toThrow("db update failed");
    expect(audit.log).not.toHaveBeenCalled();
  });

  it("recomputes unanimity: any pending stays pending, a rejection rejects, all approved approves", async () => {
    const cases: [any[], string][] = [
      [[{ status: "APPROVED" }, { status: "PENDING" }], "PENDING_APPROVAL"],
      [[{ status: "APPROVED" }, { status: "REJECTED" }], "REJECTED"],
      [[{ status: "APPROVED" }, { status: "APPROVED" }], "APPROVED"],
    ];
    for (const [approvals, expected] of cases) {
      const { c } = setup({ pending: { id: "ap1" }, approvals });
      const out: any = await c.approve("ch1", {} as any, approver, {});
      expect(out.status).toBe(expected);
    }
  });

  it("an admin without a pending row records the decision status directly", async () => {
    const { c } = setup({ pending: null, approvals: [{ status: "PENDING" }] });
    const out: any = await c.approve("ch1", { action: "reject" } as any, admin, {});
    expect(out.status).toBe("REJECTED");
  });

  it("an admin who is also a pending approver still waits for the remaining approvers", async () => {
    // Distinguishes `isAdmin && !mine` from `isAdmin || !mine`: as an admin WITH
    // their own pending row, the other approver's PENDING must still win.
    const { c } = setup({ pending: { id: "ap1" }, approvals: [{ status: "APPROVED" }, { status: "PENDING" }] });
    const out: any = await c.approve("ch1", {} as any, admin, {});
    expect(out.status).toBe("PENDING_APPROVAL");
  });

  it("approve 404s on a missing change, loads it by id, and maps a lost race to 409", async () => {
    const missing = setup({ change: null });
    await expect(missing.c.approve("x", {} as any, approver, {})).rejects.toThrow("Not Found");
    expect(missing.db.changeRequest.findUnique).toHaveBeenCalledWith({ where: { id: "x" } });
    const raced = setup({ pending: { id: "ap1" }, approvals: [{ status: "APPROVED" }] });
    raced.tx.changeRequest.update.mockRejectedValueOnce({ code: "P2025" });
    await expect(raced.c.approve("ch1", {} as any, approver, {})).rejects.toThrow("modified concurrently");
  });
});

describe("ChangesService CRUD", () => {
  function setupCrud(over: any = {}) {
    const db: any = {
      changeApproval: { createMany: jest.fn(async () => ({})) },
      changeRequest: {
        findMany: jest.fn(async () => [{ id: "ch1" }]),
        count: jest.fn(async () => 1),
        findUnique: jest.fn(async () => ({ id: "ch1", version: 3 })),
        create: jest.fn(async ({ data }: any) => ({ id: "ch1", ...data })),
        update: jest.fn(async ({ where, data }: any) => ({ id: where.id, ...data })),
        delete: jest.fn(async () => ({})),
        ...over,
      },
    };
    const audit = { log: jest.fn(async () => {}) };
    return { c: new ChangesService(db, audit as any), db, audit };
  }

  it("lists changes paginated, optionally filtered by status", async () => {
    const { c, db } = setupCrud();
    const out: any = await c.list({ page: "2", limit: "5" });
    expect(db.changeRequest.findMany.mock.calls[0][0]).toMatchObject({ where: {}, skip: 5, take: 5, orderBy: { createdAt: "desc" } });
    expect(out.meta).toMatchObject({ total: 1, page: 2, limit: 5 });
    await c.list({ status: "DRAFT" });
    expect(db.changeRequest.findMany.mock.calls[1][0].where).toEqual({ status: "DRAFT" });
    await c.list({});
    expect(db.changeRequest.findMany.mock.calls[2][0].where).toEqual({}); // no undefined status key
  });

  it("get throws 404 for a missing change and loads by id with relations", async () => {
    const { c, db } = setupCrud();
    await expect(c.get("ch1")).resolves.toMatchObject({ id: "ch1" });
    expect(db.changeRequest.findUnique).toHaveBeenCalledWith({ where: { id: "ch1" }, include: expect.any(Object) });
    const missing = setupCrud({ findUnique: jest.fn(async () => null) });
    await expect(missing.c.get("nope")).rejects.toThrow("Not Found");
  });

  it("create defaults category/risk to STANDARD/LOW, converts dates and stays DRAFT without approvers", async () => {
    const { c, db } = setupCrud();
    await c.create({ title: "t", description: "d", plannedStart: "2026-01-01T00:00:00Z" } as any, requester, {});
    const data = db.changeRequest.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ category: "STANDARD", risk: "LOW", status: "DRAFT", requesterId });
    expect(data.plannedStart).toBeInstanceOf(Date);
    expect(data.plannedEnd).toBeNull();
    expect(db.changeApproval.createMany).not.toHaveBeenCalled();
  });

  it("update is allowlisted, converts dates, and bumps the version", async () => {
    const { c, db } = setupCrud();
    await c.update("ch1", { title: "t", plannedStart: "2026-02-01T00:00:00Z", evil: "x" } as any);
    const arg = db.changeRequest.update.mock.calls[0][0];
    expect(arg.where).toEqual({ id: "ch1", version: 3 });
    expect(arg.data.title).toBe("t");
    expect(arg.data.plannedStart).toBeInstanceOf(Date);
    expect(arg.data.evil).toBeUndefined();
    expect(arg.data.version).toEqual({ increment: 1 });
    // Every allowlisted field is copied, and both date fields are converted.
    await c.update("ch1", { title: "t2", description: "d", category: "NORMAL", risk: "HIGH", justification: "j", implementationPlan: "ip", rollbackPlan: "rp", status: "SCHEDULED", plannedStart: "2026-02-01T00:00:00Z", plannedEnd: "2026-02-02T00:00:00Z" } as any);
    expect(db.changeRequest.update.mock.calls[1][0].data).toMatchObject({ title: "t2", description: "d", category: "NORMAL", risk: "HIGH", justification: "j", implementationPlan: "ip", rollbackPlan: "rp", status: "SCHEDULED", plannedStart: expect.any(Date), plannedEnd: expect.any(Date) });
  });

  it("update 404s on a missing change and maps a lost race to 409", async () => {
    const missing = setupCrud({ findUnique: jest.fn(async () => null) });
    await expect(missing.c.update("nope", { title: "t" } as any)).rejects.toThrow("Not Found");
    const raced = setupCrud({ update: jest.fn(async () => { throw { code: "P2025" }; }) });
    await expect(raced.c.update("ch1", { title: "t" } as any)).rejects.toThrow("modified concurrently");
  });

  it("removes a change", async () => {
    const { c, db } = setupCrud();
    await expect(c.remove("ch1")).resolves.toEqual({ success: true });
    expect(db.changeRequest.delete).toHaveBeenCalledWith({ where: { id: "ch1" } });
  });
});
