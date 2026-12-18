import "reflect-metadata";
import { PrismaClient } from "@prisma/client";
import { ConflictException } from "@nestjs/common";
import { versionWhere, conflictOrThrow } from "./helpers";

/**
 * Real-Postgres integration tests for the guarantees the unit tests only mock:
 * optimistic-concurrency version guards (exactly one writer wins), P2025→409
 * mapping, transactional rollback (no partial writes) and the idempotency-key
 * unique constraint under a genuine race.
 *
 * Opt-in only, so it never touches the dev database by accident:
 *   INTEGRATION_DATABASE_URL=postgresql://.../resolveiq_integration \
 *     corepack pnpm --filter @apps/api exec jest src/common/integration-db --runInBand
 * The scratch DB must already be migrated (`prisma migrate deploy`). In CI the
 * throwaway service database is allowed because GitHub sets CI=true.
 */
const url = process.env.INTEGRATION_DATABASE_URL;
const dbName = (() => {
  try { return decodeURIComponent(new URL(url as string).pathname.replace(/^\//, "")); } catch { return ""; }
})();
const allowed = /(^|_)integration($|_)/.test(dbName) || process.env.CI === "true";
const d = url && allowed ? describe : describe.skip;

d("Postgres integration: concurrency + rollback (real DB)", () => {
  // Constructed in beforeAll: a skipped describe still runs its callback to register tests,
  // but hooks are not executed, so no client is created without INTEGRATION_DATABASE_URL.
  let db: PrismaClient;
  const riskIds: string[] = [];
  const idemKeys: string[] = [];

  beforeAll(() => { db = new PrismaClient({ datasources: { db: { url: url as string } } }); });
  afterAll(async () => {
    if (riskIds.length) await db.risk.deleteMany({ where: { id: { in: riskIds } } });
    if (idemKeys.length) await db.idempotencyKey.deleteMany({ where: { key: { in: idemKeys } } });
    await db.$disconnect();
  });

  it("two concurrent updates at the same version: exactly one wins, the loser maps to 409", async () => {
    const row = await db.risk.create({ data: { title: "concurrency probe" } });
    riskIds.push(row.id);
    const attempt = () => db.risk.update({ where: { id: row.id, ...versionWhere(row) }, data: { title: "winner", version: { increment: 1 } } });

    const results = await Promise.allSettled([attempt(), attempt()]);
    const won = results.filter(r => r.status === "fulfilled");
    const lost = results.find(r => r.status === "rejected") as PromiseRejectedResult;

    expect(won).toHaveLength(1);
    expect((lost.reason as any).code).toBe("P2025"); // not a 500-able generic error
    expect(() => conflictOrThrow(lost.reason)).toThrow(ConflictException);
    const after = await db.risk.findUniqueOrThrow({ where: { id: row.id } });
    expect(after.version).toBe(row.version + 1);
  });

  it("a stale version can never silently overwrite a newer write", async () => {
    const row = await db.risk.create({ data: { title: "stale probe" } });
    riskIds.push(row.id);
    const fresh = await db.risk.update({ where: { id: row.id, ...versionWhere(row) }, data: { title: "first", version: { increment: 1 } } });
    await expect(db.risk.update({ where: { id: row.id, ...versionWhere(row) }, data: { title: "stale", version: { increment: 1 } } })).rejects.toMatchObject({ code: "P2025" });
    expect((await db.risk.findUniqueOrThrow({ where: { id: row.id } })).title).toBe(fresh.title);
  });

  it("a failed transaction leaves no partial writes", async () => {
    const title = `rollback probe ${Date.now()}`;
    const key = `rollback-${Date.now()}`;
    await expect(db.$transaction(async tx => {
      await tx.risk.create({ data: { title } });
      await tx.idempotencyKey.create({ data: { userId: "u", endpoint: "POST /probe", key, hash: "h", expiresAt: new Date(Date.now() + 60000) } });
      throw new Error("boom");
    })).rejects.toThrow("boom");
    expect(await db.risk.count({ where: { title } })).toBe(0);
    expect(await db.idempotencyKey.count({ where: { key } })).toBe(0);
  });

  it("concurrent idempotency reservations: one insert wins, the loser sees P2002", async () => {
    const key = `idem-${Date.now()}`;
    idemKeys.push(key);
    const data = { userId: "u1", endpoint: "POST /probe", key, hash: "h", expiresAt: new Date(Date.now() + 60000) };
    const results = await Promise.allSettled([db.idempotencyKey.create({ data }), db.idempotencyKey.create({ data })]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect((results.find(r => r.status === "rejected") as PromiseRejectedResult).reason).toMatchObject({ code: "P2002" });
  });
});
