import { RetentionService, RETENTION_DAYS } from "./retention.service";

/** Retention sweep contract (10/10 Phase 3, policy in docs/retention.md). */

const NOW = new Date("2026-12-18T00:00:00.000Z");
const ago = (days: number) => new Date(NOW.getTime() - days * 864e5).getTime();

function model(idsPerRound: string[][] = [["x1"]]) {
  return {
    findMany: jest.fn()
      .mockImplementation(async () => (idsPerRound.shift() ?? []).map(id => ({ id }))),
    deleteMany: jest.fn(async () => ({ count: 1 })),
  };
}

function setup(overrides: any = {}) {
  const db: any = {
    refreshToken: model(), passwordResetToken: model(), loginHistory: model(), notification: model(),
    aIConversation: model(), aIPrediction: model(), sLAEvent: model(), incidentHistory: model(),
    idempotencyKey: { deleteMany: jest.fn(async () => ({ count: 3 })) },
    // NOTE: no auditLog on the mock at all — the service must never touch it.
    ...overrides,
  };
  return { svc: new RetentionService(db), db };
}

describe("RetentionService.runOnce", () => {
  it("sweeps every aged table once and reports counts", async () => {
    const { svc } = setup();
    const out = await svc.runOnce(NOW);
    expect(out).toEqual({
      refreshToken: 1, passwordResetToken: 1, loginHistory: 1, notification: 1,
      aiConversation: 1, aiPrediction: 1, slaEvent: 1, incidentHistory: 1, idempotencyKey: 3,
    });
  });
  it("uses the documented per-table thresholds", async () => {
    const { svc, db } = setup();
    await svc.runOnce(NOW);
    const ltOf = (m: any, path: string[]) => path.reduce((o, k) => o[k], db[m].findMany.mock.calls[0][0].where).lt.getTime();
    expect(ltOf("refreshToken", ["expiresAt"])).toBe(ago(RETENTION_DAYS.refreshToken));
    expect(ltOf("passwordResetToken", ["expiresAt"])).toBe(ago(RETENTION_DAYS.passwordResetToken));
    expect(ltOf("loginHistory", ["createdAt"])).toBe(ago(RETENTION_DAYS.loginHistory));
    expect(ltOf("notification", ["readAt"])).toBe(ago(RETENTION_DAYS.notificationRead));
    expect(ltOf("aIConversation", ["createdAt"])).toBe(ago(RETENTION_DAYS.aiConversation));
    expect(ltOf("sLAEvent", ["createdAt"])).toBe(ago(RETENTION_DAYS.slaEvent));
    expect(ltOf("incidentHistory", ["incident", "deletedAt"])).toBe(ago(RETENTION_DAYS.incidentHistoryAfterSoftDelete));
  });
  it("only deletes unaccepted AI predictions (accepted stay as decision record)", async () => {
    const { svc, db } = setup();
    await svc.runOnce(NOW);
    expect(db.aIPrediction.findMany.mock.calls[0][0].where.status).toEqual({ not: "ACCEPTED" });
  });
  it("chunks large backlogs in bounded rounds", async () => {
    const big = Array.from({ length: 1000 }, (_, i) => `id${i}`);
    const { svc, db } = setup({ refreshToken: model([big, ["last"], []]) });
    const out = await svc.runOnce(NOW);
    expect(out.refreshToken).toBe(1001);
    expect(db.refreshToken.deleteMany).toHaveBeenCalledTimes(2);
    expect(db.refreshToken.deleteMany.mock.calls[0][0].where.id.in).toHaveLength(1000);
  });
  it("empty tables produce an empty report and no deletes beyond idempotency sweep", async () => {
    const empty = () => model([[]]);
    const { svc, db } = setup({
      refreshToken: empty(), passwordResetToken: empty(), loginHistory: empty(), notification: empty(),
      aIConversation: empty(), aIPrediction: empty(), sLAEvent: empty(), incidentHistory: empty(),
      idempotencyKey: { deleteMany: jest.fn(async () => ({ count: 0 })) },
    });
    await expect(svc.runOnce(NOW)).resolves.toEqual({});
    expect(db.refreshToken.deleteMany).not.toHaveBeenCalled();
  });
});
