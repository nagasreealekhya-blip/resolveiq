import { ForbiddenException } from "@nestjs/common";
import { ServiceRequestsService } from "./service-requests.service";

function setup(over: any = {}) {
  const db: any = {
    serviceRequest: {
      findMany: jest.fn(async () => []), count: jest.fn(async () => 0),
      findUnique: jest.fn(async () => ({ id: "sr1", requesterId: "emp1", assigneeId: null, approverId: "mgr1", status: "OPEN", version: 1, title: "Laptop" })),
      update: jest.fn(async ({ data }: any) => ({ id: "sr1", ...data })),
      ...(over.sr || {}),
    },
    serviceRequestApproval: { updateMany: jest.fn(async () => ({ count: 1 })) },
    $transaction: jest.fn(async (fn: any) => fn({
      serviceRequestApproval: { updateMany: jest.fn(async () => ({ count: 1 })) },
      serviceRequest: { findUnique: jest.fn(async () => ({ id: "sr1", version: 1 })), update: jest.fn(async () => ({})) },
    })),
  };
  const audit = { log: jest.fn(async () => {}) };
  const notify = { create: jest.fn(async () => {}) };
  return { s: new ServiceRequestsService(db, audit as any, notify as any), db, audit, notify };
}
const employee: any = { sub: "emp1", roles: ["EMPLOYEE"], permissions: [] };
const manager: any = { sub: "mgr1", roles: ["MANAGER"], permissions: [] };
const otherManager: any = { sub: "mgr2", roles: ["MANAGER"], permissions: [] };

describe("ServiceRequestsService flows", () => {
  it("scopes the list to the requester for non-staff and not for managers", async () => {
    const { s, db } = setup();
    await s.list({}, employee);
    expect(db.serviceRequest.findMany.mock.calls[0][0].where).toEqual({ requesterId: "emp1" });
    await s.list({}, manager);
    expect(db.serviceRequest.findMany.mock.calls[1][0].where).toEqual({});
  });
  it("never lets generic PATCH set an approval-decision status", async () => {
    const { s, db } = setup();
    await expect(s.update("sr1", { status: "APPROVED" } as any, manager)).rejects.toBeInstanceOf(ForbiddenException);
    expect(db.serviceRequest.update).not.toHaveBeenCalled();
  });
  it("lets a requester edit only while the request is open", async () => {
    const { s } = setup({ sr: { findUnique: jest.fn(async () => ({ id: "sr1", requesterId: "emp1", assigneeId: null, approverId: "mgr1", status: "RESOLVED", version: 1 })) } });
    await expect(s.update("sr1", { title: "x" } as any, employee)).rejects.toThrow("Requester can only edit");
  });
  it("rejects an approval by a manager who is not the designated approver", async () => {
    const { s, notify } = setup();
    await expect(s.approve("sr1", { action: "approve" } as any, otherManager, {})).rejects.toThrow("Only the designated approver");
    expect(notify.create).not.toHaveBeenCalled();
  });
});
