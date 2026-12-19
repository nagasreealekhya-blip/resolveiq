import { AuditLogService } from "./audit-log.service";

function setup() {
  const db: any = { auditLog: {
    findMany: jest.fn(async () => []), count: jest.fn(async () => 0),
  } };
  return { s: new AuditLogService(db), db };
}

describe("AuditLogService", () => {
  it("applies case-insensitive action and actor filters, newest first", async () => {
    const { s, db } = setup();
    await s.list({ action: "login", actorId: "u1", page: "2", limit: "5" });
    expect(db.auditLog.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { action: { contains: "login", mode: "insensitive" }, actorId: "u1" },
      skip: 5, take: 5, orderBy: { createdAt: "desc" },
    }));
  });
  it("returns an unfiltered page when no filters are given", async () => {
    const { s, db } = setup();
    const out: any = await s.list({});
    expect(db.auditLog.findMany.mock.calls[0][0].where).toEqual({});
    expect(out.meta.total).toBe(0);
  });
});
