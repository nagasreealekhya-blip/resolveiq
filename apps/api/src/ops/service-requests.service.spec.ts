import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { ServiceRequestsService } from "./service-requests.service";

function setup(opts: { approver?: any; pending?: number } = {}) {
  const tx = {
    serviceRequestApproval: { updateMany: jest.fn(async () => ({ count: opts.pending ?? 1 })) },
    serviceRequest: { update: jest.fn(async ({ where, data }: any) => ({ id: where.id, ...data })), findUnique: jest.fn(async () => ({ id: "sr1", version: 2 })) },
  };
  const db: any = {
    user: { findFirst: jest.fn(async () => opts.approver ?? null) },
    $transaction: jest.fn(async (fn: any) => fn(tx)),
  };
  return { svc: new ServiceRequestsService(db, { log: jest.fn() } as any, { create: jest.fn() } as any), db, tx };
}

describe("ServiceRequestsService", () => {
  describe("assertValidApprover", () => {
    it("rejects the requester as approver", async () => {
      const { svc } = setup();
      await expect(svc.assertValidApprover("u1", "u1")).rejects.toThrow(BadRequestException);
    });
    it("rejects missing/inactive approvers", async () => {
      const { svc } = setup({ approver: null });
      await expect(svc.assertValidApprover("u2", "u1")).rejects.toThrow("approverId does not exist");
    });
    it("rejects approvers without MANAGER/SUPER_ADMIN", async () => {
      const { svc } = setup({ approver: { userRoles: [{ role: { name: "EMPLOYEE" } }] } });
      await expect(svc.assertValidApprover("u2", "u1")).rejects.toThrow("Approver must hold MANAGER or SUPER_ADMIN role");
    });
    it("accepts MANAGER and SUPER_ADMIN", async () => {
      for (const name of ["MANAGER", "SUPER_ADMIN"]) {
        const { svc } = setup({ approver: { userRoles: [{ role: { name } }] } });
        await expect(svc.assertValidApprover("u2", "u1")).resolves.toBeUndefined();
      }
    });
  });

  describe("recordDecision", () => {
    it("records the decision and flips the request status", async () => {
      const { svc, tx } = setup({ pending: 1 });
      await expect(svc.recordDecision("sr1", "APPROVED", "ok", "m1", false)).resolves.toMatchObject({ id: "sr1", status: "APPROVED" });
      expect(tx.serviceRequestApproval.updateMany).toHaveBeenCalledWith({ where: { serviceRequestId: "sr1", approverId: "m1", status: "PENDING" }, data: { status: "APPROVED", comment: "ok", decidedAt: expect.any(Date) } });
      // Optimistic concurrency: status flip is version-guarded and bumps the counter.
      expect(tx.serviceRequest.update.mock.calls[0][0].where).toEqual({ id: "sr1", version: 2 });
      expect(tx.serviceRequest.update.mock.calls[0][0].data.version).toEqual({ increment: 1 });
    });
    it("rejects a non-admin with no pending approval and does not update the request", async () => {
      const { svc, tx } = setup({ pending: 0 });
      await expect(svc.recordDecision("sr1", "APPROVED", undefined, "m1", false)).rejects.toThrow(ForbiddenException);
      expect(tx.serviceRequest.update).not.toHaveBeenCalled();
    });
    it("lets an admin decide without a pending row", async () => {
      const { svc, tx } = setup({ pending: 0 });
      await expect(svc.recordDecision("sr1", "REJECTED", "why", "admin", true)).resolves.toMatchObject({ status: "REJECTED" });
      expect(tx.serviceRequest.update).toHaveBeenCalledTimes(1);
    });
  });
});

const employee: any = { sub: "emp1", email: "e@x.local", roles: ["EMPLOYEE"], permissions: [] };
const manager: any = { sub: "m1", email: "m@x.local", roles: ["MANAGER"], permissions: ["requests:approve"] };
const otherManager: any = { sub: "m2", email: "m2@x.local", roles: ["MANAGER"], permissions: ["requests:approve"] };
const agent: any = { sub: "ag1", email: "ag@x.local", roles: ["AGENT"], permissions: ["requests:read"] };
const req: any = { ip: "1.2.3.4" };

function setupSr(over: any = {}) {
  const tx = {
    serviceRequestApproval: { updateMany: jest.fn(async () => ({ count: 1 })) },
    serviceRequest: {
      findUnique: jest.fn(async () => ({ id: "sr1", version: 2 })),
      update: jest.fn(async ({ where, data }: any) => ({ id: where.id, ...data })),
    },
  };
  const db: any = {
    user: { findFirst: jest.fn(async () => ({ id: "m1", userRoles: [{ role: { name: "MANAGER" } }] })) },
    serviceCatalogItem: { findFirst: jest.fn(async () => ({ id: "cat1", isActive: true, category: "Access", defaultPriority: "LOW", fulfillmentTeamId: "t1", requiresApproval: true })) },
    team: { findUnique: jest.fn(async () => ({ id: "t1", managerId: "m1" })) },
    teamMember: { findFirst: jest.fn(async () => ({ team: { id: "t2", managerId: "m9" } })) },
    serviceRequest: {
      create: jest.fn(async ({ data }: any) => ({ id: "sr1", ...data })),
      findUnique: jest.fn(async () => ({ id: "sr1", requesterId: "emp1", assigneeId: null, approverId: "m1", status: "OPEN", version: 1 })),
      findMany: jest.fn(async () => [{ id: "sr1" }]),
      count: jest.fn(async () => 1),
      update: jest.fn(async ({ where, data }: any) => ({ id: where.id, ...data })),
      delete: jest.fn(async () => ({})),
    },
    serviceRequestApproval: { create: jest.fn(async () => ({})) },
    $transaction: jest.fn(async (fn: any) => fn(tx)),
    ...over,
  };
  const audit = { log: jest.fn(async () => {}) };
  const notify = { create: jest.fn(async () => ({})) };
  return { svc: new ServiceRequestsService(db, audit as any, notify as any), db, tx, audit, notify };
}

describe("ServiceRequestsService create", () => {
  it("rejects an unknown/inactive catalog item", async () => {
    const { svc, db } = setupSr({ serviceCatalogItem: { findFirst: jest.fn(async () => null) } });
    await expect(svc.create({ title: "t", description: "d", catalogItemId: "cat1" } as any, employee, req)).rejects.toThrow("catalogItemId does not exist or is inactive");
    expect(db.serviceRequest.create).not.toHaveBeenCalled();
  });

  it("auto-routes approval to the fulfillment team manager and notifies them", async () => {
    const { svc, db, notify, audit } = setupSr();
    const out: any = await svc.create({ title: "t", description: "d", catalogItemId: "cat1" } as any, employee, req);
    const data = db.serviceRequest.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ approverId: "m1", status: "PENDING_APPROVAL", teamId: "t1", category: "Access", priority: "LOW", catalogItemId: "cat1" });
    expect(db.serviceRequestApproval.create).toHaveBeenCalledWith({ data: { serviceRequestId: "sr1", approverId: "m1" } });
    expect(notify.create).toHaveBeenCalledWith("m1", "SR_APPROVAL", expect.stringContaining("t"), expect.any(String), "/service-requests");
    expect((audit.log as jest.Mock).mock.calls[0][1]).toBe("SERVICE_REQUEST_CREATED");
    expect(out.id).toBe("sr1");
  });

  it("fails clearly when a catalog item requires approval but no team manager exists", async () => {
    const { svc } = setupSr({ team: { findUnique: jest.fn(async () => ({ id: "t1", managerId: null })) } });
    await expect(svc.create({ title: "t", description: "d", catalogItemId: "cat1" } as any, employee, req)).rejects.toThrow("no team manager is configured");
  });

  it("falls back to the requester's team manager when no fulfillment team is set", async () => {
    const { svc, db } = setupSr({ serviceCatalogItem: { findFirst: jest.fn(async () => ({ id: "cat1", isActive: true, requiresApproval: true })) } });
    await svc.create({ title: "t", description: "d", catalogItemId: "cat1" } as any, employee, req);
    expect(db.serviceRequest.create.mock.calls[0][0].data.approverId).toBe("m9");
  });

  it("creates an OPEN request without an approver", async () => {
    const { svc, db } = setupSr();
    await svc.create({ title: "t", description: "d" } as any, employee, req);
    expect(db.serviceRequest.create.mock.calls[0][0].data.status).toBe("OPEN");
    expect(db.serviceRequestApproval.create).not.toHaveBeenCalled();
  });

  it("validates an explicitly supplied approver", async () => {
    const { svc, db } = setupSr();
    await svc.create({ title: "t", description: "d", approverId: "m1" } as any, employee, req);
    expect(db.user.findFirst).toHaveBeenCalled();
    expect(db.serviceRequest.create.mock.calls[0][0].data.status).toBe("PENDING_APPROVAL");
  });
});

describe("ServiceRequestsService read/update", () => {
  it("scopes employees to their own requests and applies filters", async () => {
    const { svc, db } = setupSr();
    await svc.list({ status: "OPEN", category: "Access", search: "vpn" }, employee);
    const where = db.serviceRequest.findMany.mock.calls[0][0].where;
    expect(where.requesterId).toBe("emp1");
    expect(where.status).toBe("OPEN");
    expect(where.category).toBe("Access");
    expect(where.OR[0].title.contains).toBe("vpn");
  });

  it("does not scope agents or managers to their own requests", async () => {
    const { svc, db } = setupSr();
    await svc.list({}, agent);
    await svc.list({}, manager);
    expect(db.serviceRequest.findMany.mock.calls[0][0].where.requesterId).toBeUndefined();
    expect(db.serviceRequest.findMany.mock.calls[1][0].where.requesterId).toBeUndefined();
  });

  it("get: 404 missing, 403 unrelated employee, allowed approver", async () => {
    const missing = setupSr({ serviceRequest: { findUnique: jest.fn(async () => null) } });
    await expect(missing.svc.get("x", employee)).rejects.toThrow("Not Found");
    const { svc } = setupSr();
    await expect(svc.get("sr1", { ...employee, sub: "emp2" })).rejects.toThrow("Forbidden");
    await expect(svc.get("sr1", manager)).resolves.toMatchObject({ id: "sr1" });
  });

  it("a requester cannot edit after the request left OPEN/PENDING_APPROVAL", async () => {
    const { svc } = setupSr({ serviceRequest: { findUnique: jest.fn(async () => ({ id: "sr1", requesterId: "emp1", approverId: null, assigneeId: null, status: "FULFILLED", version: 1 })) } });
    await expect(svc.update("sr1", { title: "new" } as any, employee)).rejects.toThrow("Requester can only edit while OPEN/PENDING_APPROVAL");
  });

  it("generic PATCH cannot set approval-decision statuses", async () => {
    const { svc } = setupSr();
    await expect(svc.update("sr1", { status: "APPROVED" } as any, manager)).rejects.toThrow("Approval status can only change via POST /service-requests/:id/approve");
  });

  it("marks fulfilledAt when staff set FULFILLED, with a version guard", async () => {
    const { svc, db } = setupSr();
    await svc.update("sr1", { status: "FULFILLED" } as any, manager);
    const arg = db.serviceRequest.update.mock.calls[0][0];
    expect(arg.where).toEqual({ id: "sr1", version: 1 });
    expect(arg.data.fulfilledAt).toBeInstanceOf(Date);
    expect(arg.data.version).toEqual({ increment: 1 });
  });

  it("validates a changed approver and maps a lost race to 409", async () => {
    const { svc, db } = setupSr();
    await svc.update("sr1", { approverId: "m2" } as any, manager);
    expect(db.user.findFirst).toHaveBeenCalled();
    const raced = setupSr({ serviceRequest: { findUnique: jest.fn(async () => ({ id: "sr1", requesterId: "emp1", approverId: null, assigneeId: null, status: "OPEN", version: 1 })), update: jest.fn(async () => { throw { code: "P2025" }; }) } });
    await expect(raced.svc.update("sr1", { title: "t" } as any, manager)).rejects.toThrow("modified concurrently");
  });
});

describe("ServiceRequestsService approve/remove", () => {
  it("approve 404s on a missing request", async () => {
    const { svc } = setupSr({ serviceRequest: { findUnique: jest.fn(async () => null) } });
    await expect(svc.approve("x", { action: "approve" } as any, manager, req)).rejects.toThrow("Not Found");
  });

  it("rejects a non-designated manager and a non-manager when no approver is set", async () => {
    const { svc } = setupSr();
    await expect(svc.approve("sr1", { action: "approve" } as any, otherManager, req)).rejects.toThrow("Only the designated approver can decide this request");
    const noApprover = setupSr({ serviceRequest: { findUnique: jest.fn(async () => ({ id: "sr1", requesterId: "emp1", approverId: null, title: "t" })) } });
    await expect(noApprover.svc.approve("sr1", { action: "approve" } as any, employee, req)).rejects.toThrow("Only approver/manager");
  });

  it("approves, notifies the requester and audits", async () => {
    const { svc, notify, audit } = setupSr();
    const out: any = await svc.approve("sr1", { action: "approve", comment: "ok" } as any, manager, req);
    expect(out.status).toBe("APPROVED");
    expect(notify.create).toHaveBeenCalledWith("emp1", "SR_APPROVAL_DECISION", expect.stringContaining("approved"), "ok", "/service-requests");
    expect(audit.log.mock.calls[0].slice(0, 4)).toEqual(["m1", "SERVICE_REQUEST_APPROVED", "ServiceRequest", "sr1"]);
  });

  it("rejects with the REJECTED status and audit action", async () => {
    const { svc, audit } = setupSr();
    const out: any = await svc.approve("sr1", { action: "reject", comment: "no" } as any, manager, req);
    expect(out.status).toBe("REJECTED");
    expect((audit.log as jest.Mock).mock.calls[0][1]).toBe("SERVICE_REQUEST_REJECTED");
  });

  it("removes a request", async () => {
    const { svc, db } = setupSr();
    await expect(svc.remove("sr1")).resolves.toEqual({ success: true });
    expect(db.serviceRequest.delete).toHaveBeenCalledWith({ where: { id: "sr1" } });
  });
});
