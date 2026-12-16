// PostgreSQL backup via pg_dump (custom format). Usage:
//   node scripts/backup-db.mjs [outputDir]   (defaults: ./backups, DATABASE_URL from env/.env)
// Uses PGPASSWORD parsed from DATABASE_URL; never prints credentials. Restore: pg_restore -d <db> <file>
import { execFileSync } from "child_process";
import fs from "fs";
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
const outDir = process.argv[2] || "backups";
fs.mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const out = path.join(outDir, `resolveiq-${u.pathname.replace("/", "")}-${stamp}.dump`);
const pgDump = process.env.PG_DUMP_BIN || "C:\\Program Files\\PostgreSQL\\16\\bin\\pg_dump.exe";
const env = { ...process.env, PGPASSWORD: decodeURIComponent(u.password || "") };
execFileSync(pgDump, ["-h", u.hostname, "-p", u.port || "5432", "-U", decodeURIComponent(u.username), "-Fc", "-f", out, u.pathname.replace("/", "")], { env, stdio: "inherit" });
const size = fs.statSync(out).size;
console.log(`backup written: ${out} (${size} bytes)`);
if (size < 1000) { console.error("backup suspiciously small"); process.exit(1); }
console.log("BACKUP PASS");
