// PostgreSQL backup via pg_dump (custom format). Usage:
//   node scripts/backup-db.mjs [outputDir]   (defaults: ./backups, DATABASE_URL from env/.env)
// Optional rotation: set BACKUP_KEEP=<n> to keep only the newest n matching dumps in outputDir.
// Uses PGPASSWORD parsed from DATABASE_URL; never prints credentials. Restore: pg_restore -d <db> <file>
import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";
import { backupFileName, expiredBackups, pgTool } from "./lib/backup.mjs";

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
const dbName = u.pathname.replace("/", "");
const out = path.join(outDir, backupFileName(dbName));
const pgDump = pgTool("pg_dump");
const env = { ...process.env, PGPASSWORD: decodeURIComponent(u.password || "") };
execFileSync(pgDump, ["-h", u.hostname, "-p", u.port || "5432", "-U", decodeURIComponent(u.username), "-Fc", "-f", out, dbName], { env, stdio: "inherit" });
const size = fs.statSync(out).size;
console.log(`backup written: ${out} (${size} bytes)`);
if (size < 1000) { console.error("backup suspiciously small"); process.exit(1); }

if (process.env.BACKUP_KEEP !== undefined && process.env.BACKUP_KEEP !== "") {
  const keep = Number(process.env.BACKUP_KEEP);
  const expired = expiredBackups(fs.readdirSync(outDir), keep);
  for (const name of expired) {
    fs.rmSync(path.join(outDir, name), { force: true });
    console.log(`backup pruned: ${name}`);
  }
  console.log(`backup retention: kept newest ${keep}, removed ${expired.length}`);
}
console.log("BACKUP PASS");
