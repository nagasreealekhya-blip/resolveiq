// Optimistic-concurrency probe against the real database (10/10 Phase 2).
// Proves the version guard semantics the services rely on:
//   1. guarded update with the current version succeeds and increments;
//   2. replaying the same (now stale) version loses with Prisma P2025,
//      which the API maps to HTTP 409 via conflictOrThrow().
// Creates one throwaway incident and deletes it afterwards. Exits non-zero on failure.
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
const db = new PrismaClient();
let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name} ${detail}`); if (!ok) failures++; };

let inc = null;
try {
  const reporter = await db.user.findFirst({ select: { id: true } });
  if (!reporter) throw new Error("no user in DB — run the seed first");
  inc = await db.incident.create({ data: { title: "version-probe (throwaway)", description: "probe", reporterId: reporter.id } });
  check("new incident starts at version 1", inc.version === 1, `version=${inc.version}`);

  const won = await db.incident.update({ where: { id: inc.id, version: inc.version }, data: { version: { increment: 1 } } });
  check("guarded update with current version succeeds and increments", won.version === 2, `version=${won.version}`);

  let staleCode = "";
  try {
    await db.incident.update({ where: { id: inc.id, version: inc.version }, data: { version: { increment: 1 } } });
  } catch (e) { staleCode = e?.code || ""; }
  check("stale replay loses the race (P2025 -> API 409)", staleCode === "P2025", `code=${staleCode || "none"}`);

  const after = await db.incident.findUnique({ where: { id: inc.id }, select: { version: true } });
  check("losing update did not change the row", after?.version === 2, `version=${after?.version}`);
} catch (e) {
  check("probe completed without unexpected errors", false, String(e?.message || e));
} finally {
  if (inc) await db.incident.delete({ where: { id: inc.id } }).catch(() => {});
  await db.$disconnect();
}
console.log(failures === 0 ? "VERSION PROBE PASS" : `VERSION PROBE FAILED (${failures})`);
process.exit(failures === 0 ? 0 : 1);
