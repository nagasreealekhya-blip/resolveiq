#!/usr/bin/env node
/**
 * Shared-contract consumer check (extension-point proof).
 *
 *   node scripts/shared-consumers.mjs
 *
 * Every symbol exported by packages/shared/index.ts must be imported by at
 * least two workspace apps (apps/api and apps/web) in production source files
 * (specs are ignored). Unknown imports are reported too. Fails non-zero when
 * any export has fewer than two consumers, so a "shared" contract cannot
 * silently become single-app dead weight.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { consumerReport, parseSharedExports } from "./lib/shared-consumers.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE_EXT = /\.(ts|tsx|js|jsx)$/;
const SKIP = new Set(["node_modules", ".next", ".next-e2e", ".next-check", "dist", "coverage", "test-results"]);

function walk(dir) {
  return readdirSync(dir).flatMap(name => {
    if (SKIP.has(name)) return [];
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

function readAppSources(dir) {
  return walk(resolve(ROOT, dir))
    .filter(file => SOURCE_EXT.test(file) && !/\.(spec|test)\.[cm]?[jt]sx?$/.test(file))
    .map(file => readFileSync(file, "utf8"));
}

const sharedSource = readFileSync(resolve(ROOT, "packages/shared/index.ts"), "utf8");
const exported = parseSharedExports(sharedSource);
const apps = {
  api: readAppSources("apps/api/src"),
  web: readAppSources("apps/web"),
};
const report = consumerReport(exported, apps);

console.log(`shared exports: ${exported.length}`);
for (const row of report.rows) {
  console.log(`  ${row.name}: ${row.apps.length ? row.apps.join(", ") : "(none)"}`);
}
if (report.unknown.length) {
  console.log(`FAIL unknown @resolveiq/shared imports: ${report.unknown.join(", ")}`);
}
if (report.missing.length) {
  for (const row of report.missing) {
    console.log(`FAIL ${row.name} has ${row.apps.length} consumer app(s) (${row.apps.join(", ") || "none"}); need >= 2`);
  }
  console.log(`\nSHARED CONSUMERS FAILED: ${report.missing.length} export(s) with fewer than two app consumers`);
  process.exit(1);
}
if (!exported.length) {
  console.log("\nSHARED CONSUMERS FAILED: no exports found in packages/shared/index.ts");
  process.exit(1);
}
if (report.unknown.length) process.exit(1);
console.log(`SHARED CONSUMERS PASS (${exported.length} exports, each consumed by ${Object.keys(apps).join(" + ")})`);
