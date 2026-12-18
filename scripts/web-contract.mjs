// Consumer-driven contract check: every API path the web client calls must exist
// in the published OpenAPI document. The producer-side drift check (CI) proves the
// document matches the API; this proves the consumer only uses documented paths.
// Usage: node scripts/web-contract.mjs
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const doc = JSON.parse(fs.readFileSync(path.join(root, "docs/openapi.json"), "utf8"));
// The document includes the API's global /api/v1 prefix; the web client base URL ends with it,
// so compare against paths with the prefix removed.
const documented = Object.keys(doc.paths || {}).map(p => p.replace(/^\/api\/v1/, "") || "/");

function walk(dir) {
  return fs.readdirSync(dir).flatMap(name => {
    const p = path.join(dir, name);
    return fs.statSync(p).isDirectory() ? walk(p) : [p];
  });
}

// api("/x"), post(`/x`), patch('/x'), del("/x") — dynamic segments become wildcards.
const CALL = /\b(?:api|post|patch|del)\(\s*[`"']([^`"']+)[`"']/g;
const calls = new Map();
for (const file of walk(path.join(root, "apps/web")).filter(f => /\.(ts|tsx)$/.test(f))) {
  const text = fs.readFileSync(file, "utf8");
  for (const m of text.matchAll(CALL)) {
    const raw = m[1].split("?")[0].trim();
    if (!raw.startsWith("/")) continue;
    const rel = path.relative(root, file).replace(/\\/g, "/");
    if (!calls.has(raw)) calls.set(raw, new Set());
    calls.get(raw).add(rel);
  }
}

const toRegex = p => {
  const parts = p.split(/\$\{[^}]+\}/g).map(s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp("^" + parts.join("[^/]+") + "/?$");
};

const misses = [];
for (const [call, files] of [...calls].sort()) {
  if (!documented.some(p => toRegex(call).test(p))) misses.push({ call, files: [...files] });
}

console.log(`web contract: ${calls.size} distinct API paths used by the web client, ${documented.length} documented paths, ${misses.length} undocumented`);
for (const m of misses) console.log(`  MISS ${m.call}  (${m.files.join(", ")})`);
if (misses.length) process.exit(1);
console.log("WEB CONTRACT PASS");
