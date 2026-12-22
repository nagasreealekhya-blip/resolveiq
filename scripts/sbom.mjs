// Generate a CycloneDX 1.5 SBOM from the committed pnpm lockfile (no network,
// no external tooling). CI uploads the generated file as an artifact; the
// committed copy lives at docs/quality/sbom.cdx.json.
// Usage: node scripts/sbom.mjs [--out <file>] [--timestamp <iso>]
//        node scripts/sbom.mjs --check   (drift check against the committed artifact)
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSbom, sbomDrift } from "./lib/sbom.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const committedPath = path.join(root, "docs", "quality", "sbom.cdx.json");
let out = committedPath;
let timestamp;
let check = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--out") out = path.resolve(args[++i] || "");
  else if (args[i] === "--timestamp") timestamp = args[++i];
  else if (args[i] === "--check") check = true;
  else { console.error(`sbom: unknown argument ${args[i]}`); process.exit(2); }
}
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const lockText = readFileSync(path.join(root, "pnpm-lock.yaml"), "utf8");
const sbom = buildSbom({
  lockText,
  rootName: pkg.name,
  rootVersion: pkg.version,
  timestamp: timestamp || process.env.SOURCE_DATE_EPOCH && new Date(Number(process.env.SOURCE_DATE_EPOCH) * 1000).toISOString() || new Date().toISOString(),
});
if (check) {
  if (!existsSync(committedPath)) {
    console.error(`SBOM CHECK FAIL: missing committed artifact ${path.relative(root, committedPath)}`);
    process.exit(1);
  }
  const committed = JSON.parse(readFileSync(committedPath, "utf8"));
  const result = sbomDrift(sbom, committed);
  if (!result.ok) {
    console.error(`SBOM CHECK FAIL: ${path.relative(root, committedPath)} is stale`);
    for (const d of result.differences) console.error(`  - ${d}`);
    console.error("Regenerate with: node scripts/sbom.mjs");
    process.exit(1);
  }
  console.log(`SBOM CHECK PASS: ${path.relative(root, committedPath)} matches the lockfile (${sbom.components.length} components, timestamp ignored)`);
} else {
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(sbom, null, 2) + "\n");
  console.log(`SBOM written: ${path.relative(root, out)} (${sbom.components.length} components, CycloneDX ${sbom.specVersion})`);
}
