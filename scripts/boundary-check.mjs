#!/usr/bin/env node
/**
 * Cross-zone dependency boundaries for the non-API packages.
 *
 *   node scripts/boundary-check.mjs
 *
 * The API has architecture.spec.ts for its internal layering; this covers the
 * other direction: the web app must not reach into API source, and the shared
 * contracts package must not depend on any app. Exits non-zero on a violation,
 * so CI fails instead of the rule living only in a document.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { buildImportGraph, checkModuleBoundaries, findCycles } from "./lib/import-graph.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE_EXT = /\.(ts|tsx|js|mjs|cjs)$/;
const SKIP = new Set(["node_modules", ".next", ".next-e2e", ".next-check", "dist", ".git", "coverage", "test-results", "playwright-report"]);

/** Each zone: where it lives, which specifiers it may not use, and which roots it may not resolve into. */
const ZONES = [
  { name: "web", dir: "apps/web", forbidSpecifier: [/^@apps\/api(\/|$)/], forbidRoots: ["apps/api"], why: "the web app must not import API source" },
  { name: "shared", dir: "packages/shared", forbidSpecifier: [/^@apps\//], forbidRoots: ["apps"], why: "shared contracts must not depend on an application" },
  { name: "e2e", dir: "tests/e2e", forbidSpecifier: [/^@apps\/api(\/|$)/], forbidRoots: ["apps/api"], why: "E2E tests must exercise HTTP, not API internals" },
];

function walk(dir) {
  return readdirSync(dir).flatMap(name => {
    if (SKIP.has(name)) return [];
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const IMPORTS = /(?:from\s*|(?:import|require)\s*\(\s*|import\s*)["']([^"']+)["']/g;
const inside = (child, parent) => {
  const rel = relative(resolve(ROOT, parent), child);
  return !!rel && !rel.startsWith("..") && !rel.startsWith(sep) && rel !== "";
};

let violations = 0;
let scanned = 0;
for (const zone of ZONES) {
  const base = resolve(ROOT, zone.dir);
  for (const file of walk(base).filter(f => SOURCE_EXT.test(f))) {
    scanned++;
    const text = readFileSync(file, "utf8");
    const lines = text.split(/\r?\n/);
    lines.forEach((line, i) => {
      for (const m of line.matchAll(IMPORTS)) {
        const spec = m[1];
        const badSpecifier = zone.forbidSpecifier.some(re => re.test(spec));
        const badRoot = spec.startsWith(".") && zone.forbidRoots.some(root => inside(resolve(dirname(file), spec), root));
        if (!badSpecifier && !badRoot) continue;
        violations++;
        console.log(`FAIL ${relative(ROOT, file).replace(/\\/g, "/")}:${i + 1} imports "${spec}" (${zone.why})`);
      }
    });
  }
}

// Frontend import graph: no import cycles, and feature modules under
// apps/web/modules are imported only through their public index entry.
const webBase = resolve(ROOT, "apps/web");
const webFiles = walk(webBase).filter(f => SOURCE_EXT.test(f)).map(f => resolve(f));
const webGraph = buildImportGraph(webFiles, f => readFileSync(f, "utf8"));
const rel = f => relative(ROOT, f).replace(/\\/g, "/");
for (const cycle of findCycles(webGraph)) {
  violations++;
  console.log(`FAIL web import cycle: ${[...cycle, cycle[0]].map(rel).join(" -> ")}`);
}
const moduleViolations = checkModuleBoundaries({ modulesDir: resolve(webBase, "modules"), graph: webGraph });
for (const v of moduleViolations) {
  violations++;
  console.log(`FAIL ${rel(v.from)} imports ${rel(v.target)} (${v.reason})`);
}

if (violations) {
  console.log(`\nBOUNDARY CHECK FAILED: ${violations} violation(s) in ${scanned} files`);
  process.exit(1);
}
console.log(`BOUNDARY CHECK PASS (${scanned} files across ${ZONES.map(z => z.dir).join(", ")}; web graph ${webFiles.length} files, 0 cycles, 0 module-boundary violations)`);
