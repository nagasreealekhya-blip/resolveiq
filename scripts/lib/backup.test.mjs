import test from "node:test";
import assert from "node:assert/strict";
import path from "path";
import { backupFileName, expiredBackups, pgTool, tolerableRestoreNoise } from "./backup.mjs";

test("backupFileName creates a canonical timestamped dump name", () => {
  assert.equal(backupFileName("resolveiq", new Date("2026-12-23T10:20:30.456Z")), "resolveiq-resolveiq-2026-12-23T10-20-30-456Z.dump");
});

test("pgTool uses PG_BIN on any platform and appends .exe only on Windows", () => {
  assert.equal(pgTool("pg_dump", { bin: "/usr/bin", platform: "linux" }), path.join("/usr/bin", "pg_dump"));
  assert.equal(pgTool("pg_dump", { bin: "C:\\pg", platform: "win32" }), path.join("C:\\pg", "pg_dump.exe"));
  assert.equal(pgTool("pg_dump", { env: { PG_BIN: "/opt/pg" }, platform: "linux" }), path.join("/opt/pg", "pg_dump"));
});

test("pgTool resolves from PATH on POSIX when no PG_BIN is set", () => {
  assert.equal(pgTool("psql", { env: {}, platform: "linux" }), "psql");
});

test("expiredBackups keeps the newest N and only removes matching backup files", () => {
  const files = [
    "resolveiq-app-2026-12-01T00-00-00-000Z.dump",
    "resolveiq-app-2026-12-03T00-00-00-000Z.dump",
    "resolveiq-app-2026-12-02T00-00-00-000Z.dump",
    "notes.txt",
    "resolveiq-app-latest.dump",
  ];
  assert.deepEqual(expiredBackups(files, 2), ["resolveiq-app-2026-12-01T00-00-00-000Z.dump"]);
  assert.deepEqual(expiredBackups(files, 3), []);
  assert.deepEqual(expiredBackups(files, 0), [
    "resolveiq-app-2026-12-01T00-00-00-000Z.dump",
    "resolveiq-app-2026-12-02T00-00-00-000Z.dump",
    "resolveiq-app-2026-12-03T00-00-00-000Z.dump",
  ]);
});

test("expiredBackups rejects invalid retention counts", () => {
  assert.throws(() => expiredBackups([], -1), /non-negative integer/);
  assert.throws(() => expiredBackups([], 1.5), /non-negative integer/);
  assert.throws(() => expiredBackups([], "abc"), /non-negative integer/);
});

// The exact stderr shape observed in CI (pg_dump >= 17 client, PG16 server):
test("tolerableRestoreNoise accepts the transaction_timeout version-mismatch noise", () => {
  const stderr = [
    'pg_restore: error: could not execute query: ERROR:  unrecognized configuration parameter "transaction_timeout"',
    "Command was: SET transaction_timeout = 0;",
    "pg_restore: warning: errors ignored on restore: 1",
  ].join("\n");
  assert.equal(tolerableRestoreNoise(stderr), true);
});

test("tolerableRestoreNoise rejects any stderr containing a different error", () => {
  const stderr = [
    'pg_restore: error: could not execute query: ERROR:  unrecognized configuration parameter "transaction_timeout"',
    "Command was: SET transaction_timeout = 0;",
    'pg_restore: error: could not execute query: ERROR:  relation "public.Incident" does not exist',
    "pg_restore: warning: errors ignored on restore: 2",
  ].join("\n");
  assert.equal(tolerableRestoreNoise(stderr), false);
});

test("tolerableRestoreNoise rejects empty, missing, or error-free stderr", () => {
  assert.equal(tolerableRestoreNoise(""), false);
  assert.equal(tolerableRestoreNoise(undefined), false);
  assert.equal(tolerableRestoreNoise(null), false);
  // A non-zero exit with only warnings/notes has no identifiable cause: not tolerated.
  assert.equal(tolerableRestoreNoise("pg_restore: warning: errors ignored on restore: 1\n"), false);
});

test("tolerableRestoreNoise tolerates repeated GUC noise but not mixed classes", () => {
  const repeated = [
    'pg_restore: error: could not execute query: ERROR:  unrecognized configuration parameter "transaction_timeout"',
    'pg_restore: error: could not execute query: ERROR:  unrecognized configuration parameter "idle_session_timeout"',
  ].join("\n");
  assert.equal(tolerableRestoreNoise(repeated), true);
  const mixed = repeated + '\npg_restore: error: could not open file: No such file or directory';
  assert.equal(tolerableRestoreNoise(mixed), false);
});
