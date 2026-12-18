import { ConflictException } from "@nestjs/common";
import { of, throwError, lastValueFrom } from "rxjs";
import { IdempotencyService, stableStringify } from "./idempotency.service";
import { IdempotencyInterceptor } from "./idempotency.interceptor";

/** Idempotency reservations + interceptor contract (10/10 Phase 2). */

function memDb(seed: any[] = []) {
  const rows = [...seed];
  let seq = 0;
  const keyOf = (w: any) => `${w.userId}|${w.endpoint}|${w.key}`;
  return {
    rows,
    idempotencyKey: {
      deleteMany: jest.fn(async () => ({ count: 0 })),
      findUnique: jest.fn(async ({ where }: any) => rows.find(r => keyOf(r) === keyOf(where.userId_endpoint_key)) ?? null),
      create: jest.fn(async ({ data }: any) => {
        if (rows.some(r => keyOf(r) === keyOf(data))) throw { code: "P2002" };
        const row = { id: `id${++seq}`, status: "PENDING", response: null, ...data };
        rows.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: any) => Object.assign(rows.find(r => r.id === where.id)!, data)),
      delete: jest.fn(async ({ where }: any) => { const i = rows.findIndex(r => r.id === where.id); if (i >= 0) rows.splice(i, 1); return {}; }),
    },
  };
}

describe("IdempotencyService", () => {
  it("first begin reserves PENDING; complete stores; same payload replays without a new reservation", async () => {
    const db: any = memDb();
    const svc = new IdempotencyService(db);
    const first: any = await svc.begin("u1", "POST /service-requests", "k1", "h1");
    expect(first.kind).toBe("proceed");
    await svc.complete(first.recordId, { id: "sr1", at: new Date(0) });
    const second: any = await svc.begin("u1", "POST /service-requests", "k1", "h1");
    expect(second.kind).toBe("replay");
    expect(second.response).toEqual({ id: "sr1", at: "1970-01-01T00:00:00.000Z" }); // JSON round-trip
    expect(db.rows).toHaveLength(1);
  });
  it("same key with a different payload is a 409; different endpoint/user is independent", async () => {
    const db: any = memDb([{ userId: "u1", endpoint: "POST /service-requests", key: "k1", hash: "h1", status: "COMPLETED", response: { id: "sr1" } }]);
    const svc = new IdempotencyService(db);
    await expect(svc.begin("u1", "POST /service-requests", "k1", "DIFFERENT")).rejects.toBeInstanceOf(ConflictException);
    await expect(svc.begin("u1", "POST /changes", "k1", "h1")).resolves.toMatchObject({ kind: "proceed" });
    await expect(svc.begin("u2", "POST /service-requests", "k1", "h1")).resolves.toMatchObject({ kind: "proceed" });
  });
  it("a PENDING reservation (original still in flight) is a 409", async () => {
    const db: any = memDb([{ userId: "u1", endpoint: "POST /x", key: "k", hash: "h", status: "PENDING", response: null }]);
    const svc = new IdempotencyService(db);
    await expect(svc.begin("u1", "POST /x", "k", "h")).rejects.toBeInstanceOf(ConflictException);
  });
  it("losing the create race (P2002) re-reads the winner and replays it", async () => {
    const winner = { userId: "u1", endpoint: "POST /x", key: "k", hash: "h", status: "COMPLETED", response: { id: "sr9" } };
    let finds = 0;
    const db: any = {
      idempotencyKey: {
        deleteMany: jest.fn(async () => ({})),
        findUnique: jest.fn(async () => (++finds === 1 ? null : winner)),
        create: jest.fn(async () => { throw { code: "P2002" }; }),
      },
    };
    const svc = new IdempotencyService(db);
    await expect(svc.begin("u1", "POST /x", "k", "h")).resolves.toEqual({ kind: "replay", response: { id: "sr9" } });
  });
  it("abandon releases the key for retry; begin sweeps expired rows first", async () => {
    const db: any = memDb([{ id: "id0", userId: "u1", endpoint: "POST /x", key: "k", hash: "h", status: "PENDING", response: null }]);
    const svc = new IdempotencyService(db);
    await svc.abandon("id0");
    expect(db.rows).toHaveLength(0);
    await svc.begin("u1", "POST /x", "k2", "h");
    expect(db.idempotencyKey.deleteMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ expiresAt: expect.objectContaining({ lt: expect.any(Date) }) }) }));
  });
  it("stableStringify ignores key order but detects payload changes", () => {
    expect(stableStringify({ b: 1, a: { d: 4, c: 3 } })).toBe(stableStringify({ a: { c: 3, d: 4 }, b: 1 }));
    expect(stableStringify({ a: 1 })).not.toBe(stableStringify({ a: 2 }));
    expect(stableStringify({ a: [1, 2] })).not.toBe(stableStringify({ a: [2, 1] }));
  });
});

describe("IdempotencyInterceptor", () => {
  const ctxFor = (reqOver: any = {}, marked = true) => ({
    getHandler: () => ({}), getClass: () => ({}),
    switchToHttp: () => ({ getRequest: () => ({ method: "POST", path: "/service-requests", route: { path: "/service-requests" }, params: {}, query: {}, body: { title: "t" }, headers: {}, user: { sub: "u1" }, ...reqOver }) }),
    marked,
  } as any);
  function setup(beginImpl: any) {
    const idem: any = { begin: jest.fn(beginImpl), complete: jest.fn(async () => {}), abandon: jest.fn(async () => {}) };
    const reflector: any = { getAllAndOverride: jest.fn(() => true) };
    return { ix: new IdempotencyInterceptor(reflector, idem), idem, reflector };
  }
  const keyed = { headers: { "idempotency-key": "abc" } };

  it("unmarked handlers and key-less requests pass straight through", async () => {
    const { ix, idem, reflector } = setup(async () => { throw new Error("must not be called"); });
    reflector.getAllAndOverride.mockReturnValue(false);
    const next: any = { handle: jest.fn(() => of({ ok: 1 })) };
    await expect(lastValueFrom(await ix.intercept(ctxFor(keyed), next))).resolves.toEqual({ ok: 1 });
    reflector.getAllAndOverride.mockReturnValue(true);
    await expect(lastValueFrom(await ix.intercept(ctxFor({}), next))).resolves.toEqual({ ok: 1 });
    expect(idem.begin).not.toHaveBeenCalled();
  });
  it("proceed path executes the handler once and stores its response", async () => {
    const { ix, idem } = setup(async () => ({ kind: "proceed", recordId: "r1" }));
    const next: any = { handle: jest.fn(() => of({ id: "sr1" })) };
    await expect(lastValueFrom(await ix.intercept(ctxFor(keyed), next))).resolves.toEqual({ id: "sr1" });
    expect(next.handle).toHaveBeenCalledTimes(1);
    expect(idem.complete).toHaveBeenCalledWith("r1", { id: "sr1" });
    expect(idem.abandon).not.toHaveBeenCalled();
  });
  it("replay path returns the stored response WITHOUT executing the handler", async () => {
    const { ix } = setup(async () => ({ kind: "replay", response: { id: "sr1" } }));
    const next: any = { handle: jest.fn(() => of({ id: "OTHER" })) };
    await expect(lastValueFrom(await ix.intercept(ctxFor(keyed), next))).resolves.toEqual({ id: "sr1" });
    expect(next.handle).not.toHaveBeenCalled();
  });
  it("handler failure abandons the reservation (same key may retry) and propagates", async () => {
    const { ix, idem } = setup(async () => ({ kind: "proceed", recordId: "r9" }));
    const next: any = { handle: jest.fn(() => throwError(() => new Error("boom"))) };
    await expect(lastValueFrom(await ix.intercept(ctxFor(keyed), next))).rejects.toThrow("boom");
    expect(idem.abandon).toHaveBeenCalledWith("r9");
    expect(idem.complete).not.toHaveBeenCalled();
  });
});
