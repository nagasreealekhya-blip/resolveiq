// Automated backup → restore → verification against a scratch database.
//   node scripts/restore-verify.mjs
// Uses DATABASE_URL from env/.env. Refuses to touch anything but a scratch DB whose
// name starts with "resolveiq_restore", compares row counts of key tables, then drops it.
// Never prints credentials.
import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";

function loadEnv() {
  for (const p of [".env", "apps/api/.env"]) {
    try { for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) { const m = line.match(/^([^#=]+)=(.*)$/); if (m && !process.env[m[1].trim()]) process.env[m[1].trim()] = m[2].trim().replace(/^"|"$/g, ""); } } catch {}
  }
}
loadEnv();
const url = process.env.DATABASE_URL;
if (!url) { console.error("DATABASE_URL not set"); process.exit(1); }
const u = new URL(url);
const source = u.pathname.replace("/", "");
const BIN = process.env.PG_BIN || "C:\\Program Files\\PostgreSQL\\16\\bin";
const exe = (name) => path.join(BIN, process.platform === "win32" ? `${name}.exe` : name);
const env = { ...process.env, PGPASSWORD: decodeURIComponent(u.password || "") };
const host = u.hostname, port = u.port || "5432", user = decodeURIComponent(u.username);

const scratch = `resolveiq_restore_verify_${Date.now()}`;
if (!/^resolveiq_restore/.test(scratch)) { console.error("refusing non-scratch database"); process.exit(1); }
const dump = path.join(os.tmpdir(), `${scratch}.dump`);
const TABLES = ["User", "Team", "Incident", "IncidentHistory", "IncidentComment", "KnowledgeArticle", "SLAEvent", "ServiceRequest", "ChangeRequest", "Asset", "Risk", "WorkflowRule", "WorkflowRun", "AIPrediction", "AuditLog"];
const conn = ["-h", host, "-p", port, "-U", user];
const psql = (db, sql) => execFileSync(exe("psql"), [...conn, "-d", db, "-t", "-A", "-c", sql], { env, encoding: "utf8" }).trim();
let ok = false;
try {
  execFileSync(exe("pg_dump"), [...conn, "-Fc", "-f", dump, source], { env, stdio: "inherit" });
  console.log(`dump written: ${fs.statSync(dump).size} bytes from "${source}"`);
  execFileSync(exe("dropdb"), [...conn, "--if-exists", scratch], { env });
  execFileSync(exe("createdb"), [...conn, scratch], { env });
  execFileSync(exe("pg_restore"), [...conn, "-d", scratch, "--no-owner", "--no-privileges", dump], { env, stdio: "inherit" });

  let mismatches = 0;
  for (const t of TABLES) {
    const a = psql(source, `SELECT count(*) FROM "${t}"`);
    const b = psql(scratch, `SELECT count(*) FROM "${t}"`);
    const same = a === b;
    if (!same) mismatches++;
    console.log(`${same ? "PASS" : "FAIL"} ${t.padEnd(18)} source=${a.padStart(6)} restored=${b.padStart(6)}`);
  }
  ok = mismatches === 0;
  console.log(ok ? "\nRESTORE VERIFY PASS" : `\nRESTORE VERIFY FAILED (${mismatches} table(s))`);
} catch (e) {
  console.error("restore verify error:", e.message);
} finally {
  try { execFileSync(exe("dropdb"), [...conn, "--if-exists", scratch], { env }); } catch {}
  try { fs.rmSync(dump, { force: true }); } catch {}
}
process.exit(ok ? 0 : 1);
