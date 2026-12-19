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
