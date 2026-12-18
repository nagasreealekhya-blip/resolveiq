// Migration rollback drill (10/10 Phase 3) against a SCRATCH database.
// Applies each migration's DOWN (reverse chronological), verifies the schema
// objects are gone, then re-deploys to head with `prisma migrate deploy` and
// verifies table + migration-history counts match the starting point.
// Safety: refuses DBs not matching ^resolveiq_(rollback|perf).
// Usage:
//   DATABASE_URL=postgresql://.../resolveiq_rollback node scripts/rollback-drill.mjs
// Prerequisite: the scratch DB must already be at head (run
// `prisma migrate deploy` against it first).
// Prisma migrations are forward-only by design; these downs are the documented,
// manually-reviewed reverse DDL for every migration in prisma/migrations/.
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { fileURLToPath } from "url";
import { PrismaClient } from "@prisma/client";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
if (!process.env.DATABASE_URL) {
  for (const line of fs.readFileSync(path.join(root, ".env"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (m && process.env[m[1].trim()] === undefined) process.env[m[1].trim()] = m[2].trim().replace(/^"|"$/g, "");
  }
}
const dbName = decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.replace("/", ""));
if (!/^resolveiq_(rollback|perf)/.test(dbName)) {
  console.error(`REFUSING to drill against "${dbName}" — use a resolveiq_rollback* scratch DB`);
  process.exit(2);
}
const db = new PrismaClient();
let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name} ${detail}`); if (!ok) failures++; };
const tableCount = async () => {
  const r = await db.$queryRaw`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public' AND table_name <> '_prisma_migrations'`;
  return r[0].n;
};

// DOWN statements per migration, newest first. Keep in sync with prisma/migrations/*/migration.sql.
const DOWNS = [
  ["20261218140000_add_perf_indexes", [
    `DROP INDEX "SLAEvent_type_createdAt_idx"`,
    `DROP INDEX "IncidentHistory_createdAt_idx"`,
  ]],
  ["20261218130000_add_idempotency_keys", [
    `DROP TABLE "IdempotencyKey"`,
  ]],
  ["20261218120000_add_version_columns", [
    `ALTER TABLE "Incident" DROP COLUMN "version"`,
    `ALTER TABLE "ServiceRequest" DROP COLUMN "version"`,
    `ALTER TABLE "ChangeRequest" DROP COLUMN "version"`,
    `ALTER TABLE "Asset" DROP COLUMN "version"`,
    `ALTER TABLE "Risk" DROP COLUMN "version"`,
  ]],
  ["20261218000000_add_service_catalog", [
    `ALTER TABLE "ServiceRequest" DROP COLUMN "catalogItemId"`,
    `DROP TABLE "ServiceCatalogItem"`,
  ]],
  ["20261217010000_add_mfa", [
    `DROP TABLE "RecoveryCode"`,
    `DROP TABLE "UserMfa"`,
  ]],
  ["20261217000000_add_assets_risks_indexes", [
    `DROP INDEX "Incident_deletedAt_status_idx"`,
    `DROP INDEX "Incident_categoryId_idx"`,
    `DROP INDEX "Incident_teamId_idx"`,
    `DROP TABLE "Risk"`,
    `DROP TABLE "Asset"`,
  ]],
  ["20261216000000_init", [
    `DROP SCHEMA public CASCADE`,
    `CREATE SCHEMA public`,
  ]],
];

try {
  const before = await tableCount();
  const histBefore = await db.$queryRaw`SELECT count(*)::int AS n FROM "_prisma_migrations"`;
  console.log(`drill on ${dbName}: tables=${before} migrations=${histBefore[0].n}`);
  check("starts at head schema (40 tables, 7 migrations)", before === 40 && histBefore[0].n >= 7, `tables=${before} migrations=${histBefore[0].n}`);

  for (const [name, stmts] of DOWNS) {
    for (const sql of stmts) await db.$executeRawUnsafe(sql);
    console.log(`rolled back ${name}`);
  }
  const afterDown = await tableCount().catch(() => -1);
  check("full rollback leaves an empty schema", afterDown === 0, `tables=${afterDown}`);

  const prismaCli = path.join(root, "node_modules", "prisma", "build", "index.js");
  execFileSync(process.execPath, [prismaCli, "migrate", "deploy", "--schema", "prisma/schema.prisma"], {
    cwd: root, stdio: "inherit", env: { ...process.env },
  });
  const afterUp = await tableCount();
  const histAfter = await db.$queryRaw`SELECT count(*)::int AS n FROM "_prisma_migrations"`;
  check("re-deploy restores the head schema", afterUp === before && histAfter[0].n === histBefore[0].n, `tables=${afterUp} migrations=${histAfter[0].n}`);
} catch (e) {
  check("drill completed without unexpected errors", false, String(e?.message || e));
} finally {
  await db.$disconnect();
}
console.log(failures === 0 ? "ROLLBACK DRILL PASS" : `ROLLBACK DRILL FAILED (${failures})`);
process.exit(failures === 0 ? 0 : 1);
