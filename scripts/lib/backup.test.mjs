import test from "node:test";
import assert from "node:assert/strict";
import path from "path";
import { backupFileName, expiredBackups, pgTool } from "./backup.mjs";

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
