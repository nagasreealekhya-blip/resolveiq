// API backward-compatibility gate. Compares the working docs/openapi.json against
// the same file at a git ref (default HEAD) and fails on breaking changes unless
// info.version moved to a new major. Deprecations are reported as warnings.
// Usage: node scripts/api-compat.mjs [--base <git-ref>] [--json] [--verbose]
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { diffContracts } from "./lib/api-compat.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const args = process.argv.slice(2);
let baseRef = "HEAD";
let json = false;
let verbose = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--base") baseRef = args[++i];
  else if (args[i].startsWith("--base=")) baseRef = args[i].slice("--base=".length);
  else if (args[i] === "--json") json = true;
  else if (args[i] === "--verbose") verbose = true;
  else {
    console.error(`api-compat: unknown argument ${args[i]}`);
    process.exit(2);
  }
}
if (!baseRef) {
  console.error("api-compat: --base requires a git ref");
  process.exit(2);
}

let baseText;
try {
  baseText = execFileSync("git", ["show", `${baseRef}:docs/openapi.json`], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
} catch {
  console.error(`api-compat: cannot read docs/openapi.json at git ref "${baseRef}"`);
  process.exit(2);
}

let baseDoc;
let curDoc;
try {
  baseDoc = JSON.parse(baseText);
  curDoc = JSON.parse(readFileSync(path.join(root, "docs", "openapi.json"), "utf8"));
} catch (error) {
  console.error(`api-compat: invalid OpenAPI JSON: ${error.message}`);
  process.exit(2);
}

const report = diffContracts(baseDoc, curDoc);
report.baseRef = baseRef;

if (json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`API COMPAT ${baseRef} -> working tree: ${report.operations.base} -> ${report.operations.current} operations`);
  console.log(`  compatible: ${report.compatible.length}, breaking: ${report.breaking.length}, warnings: ${report.warnings.length}`);
  if (verbose) {
    for (const change of report.compatible) console.log(`  OK   ${change.path}: ${change.message}`);
  } else {
    const buckets = new Map();
    for (const change of report.compatible) {
      const label = change.message.replace(/:.*$/, "");
      buckets.set(label, (buckets.get(label) || 0) + 1);
    }
    for (const [label, count] of [...buckets].sort((a, b) => b[1] - a[1])) console.log(`  ok   ${count} x ${label}`);
  }
  for (const warning of report.warnings) console.log(`  WARN ${warning.path}: ${warning.message}`);
  for (const change of report.breaking) console.log(`  BREAK ${change.path}: ${change.message}`);
  if (report.ok && report.breaking.length > 0) {
    console.log(`API COMPAT PASS (${report.breaking.length} breaking change(s) allowed by major version ${report.baseVersion} -> ${report.currentVersion})`);
  } else if (report.ok) {
    console.log("API COMPAT PASS");
  } else {
    console.log(`API COMPAT FAIL (${report.breaking.length} breaking change(s); breaking changes require a new major version)`);
  }
}

process.exitCode = report.ok ? 0 : 1;
