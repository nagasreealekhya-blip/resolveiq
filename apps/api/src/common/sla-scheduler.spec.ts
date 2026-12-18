import { SlaScheduler } from "./common.module";
import { metrics } from "./metrics";

/**
 * SLA breach sweep: one transaction guarded by a Postgres advisory lock (only one
 * API instance runs a tick), event + notifications atomic, metrics after commit.
 */
describe("SlaScheduler.tick", () => {
  const overdue = { id: "i1", title: "VPN down", slaPolicyId: "p1", resolutionDueAt: new Date(), assigneeId: "a1" };
  function setup(over: any = {}) {
    const tx: any = {
      $queryRaw: jest.fn(async () => [{ locked: true }]),
      incident: { findMany: jest.fn(async () => [overdue]) },
      sLAEvent: { findFirst: jest.fn(async () => null), create: jest.fn(async () => ({})) },
      ...(over.tx || {}),
    };
    const db: any = {
      $transaction: jest.fn(async (fn: any) => fn(tx)),
      ...(over.db || {}),
    };
    const notify = { create: jest.fn(async () => ({})) };
    return { s: new SlaScheduler(db, notify as any), db, tx, notify };
  }
  beforeEach(() => metrics.reset());

  it("runs under an advisory lock and records the breach + notification in one transaction", async () => {
    const { s, db, tx, notify } = setup();
    await s.tick();
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.$queryRaw).toHaveBeenCalled();
    expect(tx.sLAEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ incidentId: "i1", type: "RESOLUTION_BREACH" }) }));
    expect(notify.create).toHaveBeenCalledWith("a1", "SLA_BREACH", expect.stringContaining("SLA breached"), "Resolution deadline passed", "/incidents/i1", undefined, tx);
    expect(metrics.value("sla_breaches_total", { type: "RESOLUTION" })).toBe(1);
  });

  it("does nothing when another instance holds the lock", async () => {
    const { s, tx } = setup({ tx: { $queryRaw: jest.fn(async () => [{ locked: false }]) } });
    await s.tick();
    expect(tx.incident.findMany).not.toHaveBeenCalled();
    expect(tx.sLAEvent.create).not.toHaveBeenCalled();
    expect(metrics.value("sla_breaches_total", { type: "RESOLUTION" })).toBeUndefined();
  });

  it("does not count a breach when the transaction fails (and does not throw)", async () => {
    const { s } = setup({ db: { $transaction: jest.fn(async () => { throw new Error("db down"); }) } });
    await expect(s.tick()).resolves.toBeUndefined();
    expect(metrics.value("sla_breaches_total", { type: "RESOLUTION" })).toBeUndefined();
  });

  it("skips incidents that already have a breach event", async () => {
    const { s, tx } = setup({ tx: { sLAEvent: { findFirst: jest.fn(async () => ({ id: "e1" })), create: jest.fn() } } });
    await s.tick();
    expect(tx.sLAEvent.create).not.toHaveBeenCalled();
  });
});
