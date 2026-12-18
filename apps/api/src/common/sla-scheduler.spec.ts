import { SlaScheduler } from "./common.module";
import { metrics } from "./metrics";

/** SLA breach recording: the event and its notifications are one transaction. */
describe("SlaScheduler.tick", () => {
  const overdue = { id: "i1", title: "VPN down", slaPolicyId: "p1", resolutionDueAt: new Date(), assigneeId: "a1" };
  function setup(over: any = {}) {
    const tx = { sLAEvent: { create: jest.fn(async () => ({})) } };
    const db: any = {
      incident: { findMany: jest.fn(async () => [overdue]) },
      sLAEvent: { findFirst: jest.fn(async () => null) },
      $transaction: jest.fn(async (fn: any) => fn(tx)),
      ...over,
    };
    const notify = { create: jest.fn(async () => ({})) };
    return { s: new SlaScheduler(db, notify as any), db, tx, notify };
  }
  beforeEach(() => metrics.reset());

  it("records the breach and notifies the assignee inside one transaction", async () => {
    const { s, db, tx, notify } = setup();
    await s.tick();
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.sLAEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ incidentId: "i1", type: "RESOLUTION_BREACH" }) }));
    expect(notify.create).toHaveBeenCalledWith("a1", "SLA_BREACH", expect.stringContaining("SLA breached"), "Resolution deadline passed", "/incidents/i1", undefined, tx);
    expect(metrics.value("sla_breaches_total", { type: "RESOLUTION" })).toBe(1);
  });

  it("does not count a breach when the transaction fails (and does not throw)", async () => {
    const { s } = setup({ $transaction: jest.fn(async () => { throw new Error("db down"); }) });
    await expect(s.tick()).resolves.toBeUndefined();
    expect(metrics.value("sla_breaches_total", { type: "RESOLUTION" })).toBeUndefined();
  });

  it("skips incidents that already have a breach event", async () => {
    const { s, db } = setup({ sLAEvent: { findFirst: jest.fn(async () => ({ id: "e1" })) } });
    await s.tick();
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
