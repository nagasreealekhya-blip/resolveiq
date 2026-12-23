#!/usr/bin/env node
/**
 * Repeatable E2E flake tracking.
 *
 *   node scripts/e2e-flake.mjs [runs=3] [project=chromium]
 *
 * Runs the Playwright suite N times with the JSON reporter and classifies every test:
 * stable-pass, stable-skip, flaky (passed in some runs, not others) or failed. A flaky
 * test is a real defect in the test or the product: fix it, do not re-run until green.
 * Requires the API + web servers to be running (see docs/testing.md).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const runs = Number(process.argv[2] || 3);
const project = process.argv[3] || "chromium";
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "resolveiq-flake-"));

function collect(report, out = []) {
  for (const suite of report.suites || []) walk(suite, out);
  return out;
}
function walk(suite, out) {
  for (const spec of suite.specs || []) {
    for (const test of spec.tests || []) {
      const last = test.results?.[test.results.length - 1];
      out.push({ id: `${spec.title} :: ${test.projectName}`, status: last?.status || test.status });
    }
  }
  for (const child of suite.suites || []) walk(child, out);
}

const perRun = [];
for (let i = 1; i <= runs; i++) {
  const json = path.join(outDir, `run-${i}.json`);
  const r = spawnSync(
    "corepack pnpm --filter @apps/web exec playwright test --config ../../playwright.config.ts " +
      `--project=${project} --reporter=json`,
    { shell: true, stdio: "pipe", env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: json } },
  );
  if (!fs.existsSync(json)) {
    console.error(`run ${i} produced no JSON report (exit ${r.status}); is the stack running?`);
    process.exit(2);
  }
  perRun.push(Object.fromEntries(collect(JSON.parse(fs.readFileSync(json, "utf8"))).map(t => [t.id, t.status])));
  console.log(`run ${i}/${runs} done`);
}

const ids = new Set(perRun.flatMap(run => Object.keys(run)));
const flaky = [], failed = [];
let stablePass = 0, stableSkip = 0;
for (const id of ids) {
  const states = perRun.map(run => run[id]).filter(Boolean);
  if (states.every(s => s === "passed")) stablePass++;
  else if (states.every(s => s === "skipped")) stableSkip++;
  else if (states.some(s => s === "passed")) flaky.push(`${id} [${states.join(", ")}]`);
  else failed.push(`${id} [${states.join(", ")}]`);
}
const active = stablePass + flaky.length + failed.length;
console.log(`\nruns=${runs} project=${project} tests=${ids.size} stable-pass=${stablePass} stable-skip=${stableSkip} flaky=${flaky.length} failed=${failed.length}`);
if (flaky.length) console.log(`FLAKY:\n${flaky.join("\n")}`);
if (failed.length) console.log(`FAILED:\n${failed.join("\n")}`);
console.log(`flake rate: ${active ? ((flaky.length / active) * 100).toFixed(1) : "0.0"}% of active tests across ${runs} run(s)`);
fs.rmSync(outDir, { recursive: true, force: true });
process.exitCode = flaky.length || failed.length ? 1 : 0;
