// Repeatable secret scan (CI gate). Scans Git-tracked files plus untracked files
// that are not gitignored (so new files are checked before they are committed),
// while ignored files such as a local .env stay out of scope. Looks for
// high-confidence token shapes: private keys, AWS/GitHub/Slack/Google/Stripe/
// OpenAI/npm credentials. Binary and oversized files are skipped and counted.
// Usage: node scripts/secret-scan.mjs [--history] [--json]
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { scanPatch, scanText } from "./lib/secret-scan.mjs";

const MAX_BYTES = 2 * 1024 * 1024;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const json = process.argv.includes("--json");
const historyMode = process.argv.includes("--history");

if (historyMode) {
  const log = execFileSync(
    "git",
    ["log", "--all", "--no-merges", "--format=commit %H", "-p", "--unified=0", "--no-color", "--no-ext-diff"],
    { cwd: root, encoding: "utf8", maxBuffer: 512 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] },
  );
  const findings = scanPatch(log).map(f => ({ ...f, file: f.file }));
  const commits = (log.match(/^commit [0-9a-f]{40}$/gm) || []).length;
  const summary = { mode: "history", commits, bytes: log.length, findings };
  if (json) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    for (const f of findings) console.log(`FINDING ${f.commit.slice(0, 12)} ${f.file}:${f.line}:${f.column} [${f.rule}] ${f.description} ${f.preview}`);
    console.log(`secret scan (history): ${commits} commits / ${log.length} patch bytes scanned, ${findings.length} finding(s)`);
    console.log(findings.length ? "SECRET HISTORY SCAN FAIL" : "SECRET HISTORY SCAN PASS");
  }
  process.exitCode = findings.length ? 1 : 0;
} else {
  await scanWorkingTree();
}

async function scanWorkingTree() {
  const listed = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  })
    .split("\0")
    .filter(Boolean);
  const candidates = [...new Set(listed)].sort();

  let scanned = 0;
  let binary = 0;
  let oversized = 0;
  let bytes = 0;
  const findings = [];

  for (const rel of candidates) {
    const full = path.join(root, rel);
    let info;
    try {
      info = statSync(full);
    } catch {
      continue; // deleted in the working tree but still in the index
    }
    if (!info.isFile()) continue;
    if (info.size > MAX_BYTES) {
      oversized++;
      continue;
    }
    const buffer = readFileSync(full);
    if (buffer.subarray(0, 8000).includes(0)) {
      binary++;
      continue;
    }
    scanned++;
    bytes += buffer.length;
    for (const finding of scanText(buffer.toString("utf8"))) {
      findings.push({ file: rel, ...finding });
    }
  }

  const summary = { candidates: candidates.length, scanned, binarySkipped: binary, oversizedSkipped: oversized, bytes, findings };

  if (json) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    for (const finding of findings) {
      console.log(`FINDING ${finding.file}:${finding.line}:${finding.column} [${finding.rule}] ${finding.description} ${finding.preview}`);
    }
    console.log(
      `secret scan: ${scanned} text files scanned (${bytes} bytes) from ${candidates.length} tracked/non-ignored candidates, ${binary} binary skipped, ${oversized} >2MB skipped, ${findings.length} finding(s)`,
    );
    console.log(findings.length ? "SECRET SCAN FAIL" : "SECRET SCAN PASS");
  }

  process.exitCode = findings.length ? 1 : 0;
}
