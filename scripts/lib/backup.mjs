import path from "path";

/** Default PostgreSQL bin directory: only Windows needs an explicit path; POSIX resolves from PATH. */
export const DEFAULT_WINDOWS_PG_BIN = "C:\\Program Files\\PostgreSQL\\16\\bin";

/** Filename shape produced by scripts/backup-db.mjs. */
export function backupFileName(database, date = new Date()) {
  const stamp = date.toISOString().replace(/[:.]/g, "-");
  return `resolveiq-${database}-${stamp}.dump`;
}

/** Resolve a PostgreSQL tool path, preferring PG_BIN and falling back to the platform default. */
export function pgTool(name, { bin, platform = process.platform, env = process.env } = {}) {
  const dir = bin ?? env.PG_BIN ?? (platform === "win32" ? DEFAULT_WINDOWS_PG_BIN : "");
  const exe = platform === "win32" ? `${name}.exe` : name;
  return dir ? path.join(dir, exe) : exe;
}

/**
 * True when a non-zero pg_restore exit is explained ONLY by the known
 * client/server version-mismatch noise: pg_dump >= 17 emits
 * `SET transaction_timeout = 0;` (a PG17 GUC) which older servers (e.g. the
 * project's PG16) reject with "unrecognized configuration parameter". The
 * statement is session configuration - it cannot affect restored data - and
 * pg_restore continues past it ("errors ignored on restore") but still exits 1.
 * Tolerating exactly this class keeps restore verification working across
 * version pairs; ANY other pg_restore error line still fails the restore.
 */
export function tolerableRestoreNoise(stderr) {
  const errors = String(stderr ?? "").split(/\r?\n/).filter((l) => /^pg_restore: error:/.test(l));
  return errors.length > 0 && errors.every((l) => /unrecognized configuration parameter/i.test(l));
}

/**
 * Which matching backup files should be deleted to retain only the newest `keep`.
 * Only files produced by this tool are considered; unrelated files in the directory are untouched.
 * The timestamp suffix sorts lexically because it is a canonical UTC ISO timestamp.
 */
export function expiredBackups(fileNames, keep) {
  const n = Number(keep);
  if (!Number.isInteger(n) || n < 0) throw new Error("keep must be a non-negative integer");
  const backups = fileNames
    .filter((f) => /^resolveiq-.+-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.dump$/.test(f))
    .sort();
  return backups.slice(0, Math.max(0, backups.length - n));
}
