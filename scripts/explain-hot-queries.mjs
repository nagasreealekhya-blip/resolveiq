// EXPLAIN (ANALYZE, BUFFERS) for ResolveIQ hot queries against a perf dataset
// (10/10 Phase 3). Usage:
//   DATABASE_URL=postgresql://.../resolveiq_perf node scripts/explain-hot-queries.mjs
// Prints, per query: execution time, planning time, and the top scan/aggregate
// lines — enough to justify index/aggregation changes from actual plans.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { PrismaClient } from "@prisma/client";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
if (!process.env.DATABASE_URL) {
  for (const line of fs.readFileSync(path.join(root, ".env"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (m && process.env[m[1].trim()] === undefined) process.env[m[1].trim()] = m[2].trim().replace(/^"|"$/g, "");
  }
}
const dbName = new URL(process.env.DATABASE_URL).pathname.replace("/", "");
const db = new PrismaClient();
const now = new Date(); const from30 = new Date(now.getTime() - 30 * 864e5); const from365 = new Date(now.getTime() - 365 * 864e5);
const iso = (d) => d.toISOString();

const QUERIES = [
  ["overview base count (30d)", `SELECT count(*) FROM "Incident" WHERE "deletedAt" IS NULL AND "createdAt" >= '${iso(from30)}' AND "createdAt" <= '${iso(now)}'`],
  ["overview OLD all-rows fetch (30d)", `SELECT "createdAt","resolvedAt","respondedAt","resolutionDueAt","status","priority","categoryId","assigneeId" FROM "Incident" WHERE "deletedAt" IS NULL AND "createdAt" >= '${iso(from30)}' AND "createdAt" <= '${iso(now)}'`],
  ["overview OLD all-rows fetch (365d)", `SELECT "createdAt","resolvedAt","respondedAt","resolutionDueAt","status","priority","categoryId","assigneeId" FROM "Incident" WHERE "deletedAt" IS NULL AND "createdAt" >= '${iso(from365)}' AND "createdAt" <= '${iso(now)}'`],
  ["overview NEW aggregates (30d)", `SELECT count(*) FILTER (WHERE "resolvedAt" IS NOT NULL) AS resolved_n, avg(EXTRACT(EPOCH FROM ("respondedAt" - "createdAt"))/60) FILTER (WHERE "resolvedAt" IS NOT NULL AND "respondedAt" IS NOT NULL) AS avg_resp_min, avg(EXTRACT(EPOCH FROM ("resolvedAt" - "createdAt"))/60) FILTER (WHERE "resolvedAt" IS NOT NULL) AS avg_res_min, count(*) FILTER (WHERE "resolvedAt" IS NOT NULL AND "resolutionDueAt" IS NOT NULL AND "resolvedAt" <= "resolutionDueAt") AS within_n, count(*) FILTER (WHERE "resolvedAt" IS NOT NULL AND "resolutionDueAt" IS NOT NULL) AS with_due_n, count(*) FILTER (WHERE "resolvedAt" IS NULL AND "resolutionDueAt" < now()) AS overdue_n FROM "Incident" WHERE "deletedAt" IS NULL AND "createdAt" >= '${iso(from30)}' AND "createdAt" <= '${iso(now)}'`],
  ["overview NEW daily trend (30d)", `SELECT date_trunc('day', "createdAt") AS day, count(*) FROM "Incident" WHERE "deletedAt" IS NULL AND "createdAt" >= '${iso(from30)}' AND "createdAt" <= '${iso(now)}' GROUP BY 1 ORDER BY 1`],
  ["scorecards OLD per-agent fetch (one agent, 30d)", `SELECT "status","createdAt","resolvedAt","respondedAt","resolutionDueAt","reopenedCount" FROM "Incident" WHERE "assigneeId" = (SELECT "id" FROM "User" WHERE email='agent0@perf.local') AND "createdAt" >= '${iso(from30)}' AND "createdAt" <= '${iso(now)}' AND "deletedAt" IS NULL`],
  ["scorecards NEW group-by-agent aggregate (30d)", `SELECT "assigneeId", count(*) AS total, count(*) FILTER (WHERE "resolvedAt" IS NOT NULL) AS resolved_n, avg(EXTRACT(EPOCH FROM ("respondedAt" - "createdAt"))/60) FILTER (WHERE "resolvedAt" IS NOT NULL AND "respondedAt" IS NOT NULL) AS avg_resp_min, avg(EXTRACT(EPOCH FROM ("resolvedAt" - "createdAt"))/60) FILTER (WHERE "resolvedAt" IS NOT NULL) AS avg_res_min, count(*) FILTER (WHERE "resolvedAt" IS NOT NULL AND "resolutionDueAt" IS NOT NULL AND "resolvedAt" <= "resolutionDueAt") AS within_n, count(*) FILTER (WHERE "resolvedAt" IS NOT NULL AND "resolutionDueAt" IS NOT NULL) AS with_due_n, sum("reopenedCount") AS reopened_sum, count(*) FILTER (WHERE NOT ("status" IN ('RESOLVED','CLOSED'))) AS workload FROM "Incident" WHERE "deletedAt" IS NULL AND "createdAt" >= '${iso(from30)}' AND "createdAt" <= '${iso(now)}' AND "assigneeId" IS NOT NULL GROUP BY "assigneeId"`],
  ["incident list newest-first (page 1)", `SELECT * FROM "Incident" WHERE "deletedAt" IS NULL ORDER BY "createdAt" DESC LIMIT 20 OFFSET 0`],
  ["incident list status+team filter", `SELECT * FROM "Incident" WHERE "deletedAt" IS NULL AND "status"='IN_PROGRESS' AND "teamId" = (SELECT "id" FROM "Team" WHERE name='perf-team-0') ORDER BY "createdAt" DESC LIMIT 20`],
  ["workload open-by-agent groupBy", `SELECT "assigneeId", count(*) FROM "Incident" WHERE "deletedAt" IS NULL AND NOT ("status" IN ('RESOLVED','CLOSED')) AND "assigneeId" IS NOT NULL GROUP BY "assigneeId"`],
  ["sla breaches list", `SELECT * FROM "SLAEvent" WHERE "type" IN ('RESPONSE_BREACH','RESOLUTION_BREACH') ORDER BY "createdAt" DESC LIMIT 20`],
];

try {
  const total = await db.incident.count();
  console.log(`# EXPLAIN on ${dbName}: incidents=${total} at ${now.toISOString()}`);
  for (const [name, sql] of QUERIES) {
    const rows = await db.$queryRawUnsafe(`EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) ${sql}`);
    const plan = rows.map(r => Object.values(r)[0]).join("\n");
    const exec = plan.match(/Execution Time: ([\d.]+) ms/)?.[1];
    const planning = plan.match(/Planning Time: ([\d.]+) ms/)?.[1];
    const top = plan.split("\n").filter(l => /Seq Scan|Index Scan|Index Only Scan|Bitmap Heap|Sort|Aggregate|GroupAggregate|HashAggregate|Limit/.test(l)).slice(0, 3).map(l => l.trim());
    console.log(`\n## ${name}\n   execution=${exec}ms planning=${planning}ms`);
    for (const l of top) console.log(`   ${l}`);
  }
} finally { await db.$disconnect(); }
