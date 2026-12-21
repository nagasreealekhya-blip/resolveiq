// Prisma connection-pool behaviour against a real Postgres. Proves two things the
// load ladder cannot: a saturated pool produces P2024 (which the API now maps to a
// retryable 503), and a right-sized pool absorbs the same burst with no errors.
//
// Usage (scratch database only):
//   DATABASE_URL=postgresql://.../resolveiq_integration node scripts/pool-check.mjs
import { PrismaClient } from "@prisma/client";

const url = process.env.DATABASE_URL;
if (!url) { console.error("DATABASE_URL is required"); process.exit(2); }
const dbName = (() => { try { return decodeURIComponent(new URL(url).pathname.replace(/^\//, "")); } catch { return ""; } })();
if (!/(^|_)(integration|perf|rollback)($|_)/.test(dbName) && process.env.CI !== "true") {
  console.error(`refusing to probe non-scratch database "${dbName}" (name must contain integration/perf/rollback or CI=true)`);
  process.exit(2);
}

const withPool = (limit, timeoutSec) =>
  url.replace(/[?&](connection_limit|pool_timeout)=[^&]*/g, "").replace(/([?&])$/, "") + `${url.includes("?") ? "&" : "?"}connection_limit=${limit}&pool_timeout=${timeoutSec}`;

const BURST = 5;
const QUERY_MS = 400;

async function burst(limit, timeoutSec) {
  const db = new PrismaClient({ datasources: { db: { url: withPool(limit, timeoutSec) } } });
  const t0 = Date.now();
  const results = await Promise.allSettled(
    Array.from({ length: BURST }, () => db.$queryRawUnsafe(`SELECT pg_sleep(${QUERY_MS / 1000})::text AS slept`)),
  );
  await db.$disconnect();
  const errors = results.filter(r => r.status === "rejected").map(r => r.reason);
  return {
    limit, timeoutSec, elapsedMs: Date.now() - t0,
    ok: results.length - errors.length,
    poolTimeouts: errors.filter(e => e?.code === "P2024").length,
    otherErrors: errors.filter(e => e?.code !== "P2024").map(e => `${e?.code ?? ""} ${e?.message ?? e}`),
  };
}

const constrained = await burst(1, 1);
const sized = await burst(BURST, 5);

console.log(`pool=1 timeout=1s  burst=${BURST}x${QUERY_MS}ms -> ok ${constrained.ok}, P2024 ${constrained.poolTimeouts}, other ${constrained.otherErrors.length} (${constrained.elapsedMs} ms)`);
console.log(`pool=${BURST} timeout=5s burst=${BURST}x${QUERY_MS}ms -> ok ${sized.ok}, P2024 ${sized.poolTimeouts}, other ${sized.otherErrors.length} (${sized.elapsedMs} ms)`);
if (constrained.otherErrors.length || sized.otherErrors.length) console.log([...constrained.otherErrors, ...sized.otherErrors].slice(0, 3).join("\n"));

const provesKnob = constrained.poolTimeouts > 0 && sized.poolTimeouts === 0 && sized.ok === BURST;
console.log(provesKnob ? "POOL CHECK PASS" : "POOL CHECK FAIL");
process.exitCode = provesKnob ? 0 : 1;
