#!/usr/bin/env node
/**
 * Generate or drift-check the documentation evidence artifact.
 *
 *   node scripts/evidence.mjs --write --api-json <jest.json> --coverage <coverage-summary.json>
 *   node scripts/evidence.mjs --check --api-json <jest.json> --coverage <coverage-summary.json>
 *
 * The API artifacts come from the real test run:
 *   corepack pnpm --filter @apps/api test:coverage -- --json --outputFile=<jest.json> \
 *     --coverageReporters=json-summary --coverageReporters=text-summary
 *
 * Deterministic repository checks (OpenAPI, script tests, docs links, shared
 * contracts, web import graph, SBOM) are collected by this script itself; the
 * API test + coverage summary is taken from the supplied artifacts. No timestamp
 * or absolute path is written, so `--check` is a strict drift gate in CI.
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { listMarkdownFiles, scanMarkdownLinks } from "./lib/docs-links.mjs";
import { consumerReport, parseSharedExports } from "./lib/shared-consumers.mjs";
import { buildImportGraph, checkModuleBoundaries, findCycles } from "./lib/import-graph.mjs";
import {
  buildEvidence, diffEvidenceSections, openapiStats, parseTapSummary,
  renderEvidenceMarkdown, summarizeCoverage, summarizeJest,
} from "./lib/evidence.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EVIDENCE_MD = path.join(ROOT, "docs", "quality", "EVIDENCE.md");
const EVIDENCE_JSON = path.join(ROOT, "docs", "quality", "EVIDENCE.json");
const SOURCE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
const SKIP = new Set(["node_modules", ".next", ".next-e2e", ".next-check", "dist", ".git", "coverage", "test-results", "playwright-report"]);

const args = process.argv.slice(2);
const mode = args.includes("--write") ? "write" : args.includes("--check") ? "check" : null;
const argValue = name => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};

function usage(message) {
  if (message) console.error(message);
  console.error("Usage: node scripts/evidence.mjs --write|--check --api-json <jest.json> --coverage <coverage-summary.json>");
  process.exit(2);
}

if (!mode) usage();
const apiJsonPath = argValue("--api-json");
const coveragePath = argValue("--coverage");
if (!apiJsonPath || !coveragePath) {
  usage("Missing --api-json or --coverage. Produce them with:\n  corepack pnpm --filter @apps/api test:coverage -- --json --outputFile=<jest.json> --coverageReporters=json-summary --coverageReporters=text-summary");
}

function walk(dir) {
  return fs.readdirSync(dir).flatMap(name => {
    if (SKIP.has(name)) return [];
    const p = path.join(dir, name);
    return fs.statSync(p).isDirectory() ? walk(p) : [p];
  });
}

function collectDocs() {
  return scanMarkdownLinks(listMarkdownFiles(ROOT));
}

function collectSharedConsumers() {
  const exported = parseSharedExports(fs.readFileSync(path.join(ROOT, "packages", "shared", "index.ts"), "utf8"));
  const sources = dir => walk(path.join(ROOT, dir))
    .filter(file => SOURCE_EXT.test(file) && !/\.(spec|test)\.[cm]?[jt]sx?$/.test(file))
    .map(file => fs.readFileSync(file, "utf8"));
  const report = consumerReport(exported, { api: sources("apps/api/src"), web: sources("apps/web") });
  return {
    exports: exported.length,
    withAtLeastTwoConsumers: report.rows.filter(row => row.apps.length >= 2).length,
  };
}

function collectWeb() {
  const webBase = path.join(ROOT, "apps", "web");
  const files = walk(webBase).filter(f => SOURCE_EXT.test(f)).map(f => path.resolve(f));
  const graph = buildImportGraph(files, f => fs.readFileSync(f, "utf8"));
  const cycles = findCycles(graph).length;
  const violations = checkModuleBoundaries({ modulesDir: path.join(webBase, "modules"), graph }).length;
  const modulesDir = path.join(webBase, "modules");
  const modules = fs.existsSync(modulesDir)
    ? fs.readdirSync(modulesDir, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && ["index.ts", "index.tsx"].some(index => fs.existsSync(path.join(modulesDir, entry.name, index))))
      .length
    : 0;
  return { files: graph.size, cycles, moduleViolations: violations, modules };
}

function collectScriptTests() {
  const libDir = path.join(ROOT, "scripts", "lib");
  const files = fs.readdirSync(libDir).filter(name => name.endsWith(".test.mjs")).sort();
  if (!files.length) throw new Error("No script test files found in scripts/lib");
  const result = spawnSync(process.execPath, ["--test", "--test-reporter=tap", ...files.map(name => `scripts/lib/${name}`)], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  const tap = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
  const summary = parseTapSummary(tap);
  if (result.status !== 0 || summary.failed > 0 || summary.passed !== summary.tests) {
    throw new Error(`Script tests failed (exit ${result.status}, passed ${summary.passed}/${summary.tests}, failed ${summary.failed})\n${tap.slice(-4000)}`);
  }
  return { files: files.length, ...summary };
}

function readJson(file, label) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    throw new Error(`Could not read ${label} JSON at ${file}: ${e.message}`);
  }
}

const base = (() => {
  const openapi = openapiStats(readJson(path.join(ROOT, "docs", "openapi.json"), "OpenAPI"));
  const apiTests = summarizeJest(readJson(apiJsonPath, "Jest results"));
  if (apiTests.failed > 0 || apiTests.suitesFailed > 0) {
    throw new Error(`API test artifact records failures (tests failed ${apiTests.failed}, suites failed ${apiTests.suitesFailed}); refusing to generate evidence`);
  }
  const coverage = summarizeCoverage(readJson(coveragePath, "coverage summary"));
  const scriptTests = collectScriptTests();
  const shared = collectSharedConsumers();
  const web = collectWeb();
  const sbomDoc = readJson(path.join(ROOT, "docs", "quality", "sbom.cdx.json"), "SBOM");
  const sbom = { components: sbomDoc?.components?.length ?? 0 };
  const docs = collectDocs();
  if (docs.broken.length && mode === "check") {
    const lines = docs.broken.map(b => `  ${path.relative(ROOT, b.file)} -> ${b.target}`).join("\n");
    throw new Error(`Documentation has broken relative links; fix them before checking evidence:\n${lines}`);
  }
  return { openapi, apiTests, coverage, scriptTests, shared, web, sbom, docs };
})();

function readIfExists(file) {
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
}

function writeIfChanged(file, content) {
  if (readIfExists(file) === content) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return true;
}

if (mode === "write") {
  let evidence = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const docs = collectDocs();
    // While converging, links *to* the artifact being written are expected to be
    // temporarily missing (it does not exist yet on the first pass). Anything
    // else broken is a real defect and stops generation.
    const resolvesToEvidence = b => path.resolve(path.dirname(b.file), b.target.split("#")[0].split("?")[0]) === EVIDENCE_MD;
    const realBroken = docs.broken.filter(b => !resolvesToEvidence(b));
    if (realBroken.length) {
      const lines = realBroken.map(b => `  ${path.relative(ROOT, b.file)} -> ${b.target}`).join("\n");
      throw new Error(`Documentation has broken relative links; fix them before generating evidence:\n${lines}`);
    }
    const candidate = buildEvidence({ ...base, docs: { ...docs, broken: realBroken } });
    const markdown = renderEvidenceMarkdown(candidate);
    writeIfChanged(EVIDENCE_MD, markdown);
    const after = collectDocs();
    // Writing EVIDENCE.md adds a file (and possibly links) to the docs scan; iterate until the scan is stable and clean.
    if (after.files === docs.files && after.checked === docs.checked && after.broken.length === 0) {
      writeIfChanged(EVIDENCE_JSON, JSON.stringify(candidate, null, 2) + "\n");
      evidence = candidate;
      break;
    }
  }
  if (!evidence) throw new Error("Evidence generation did not converge");
  console.log(`EVIDENCE WRITTEN: docs/quality/EVIDENCE.md + EVIDENCE.json (API ${evidence.apiTests.passed}/${evidence.apiTests.testsTotal}, script ${evidence.scriptTests.passed}/${evidence.scriptTests.tests})`);
} else {
  const docs = collectDocs();
  const current = buildEvidence({ ...base, docs });
  const expectedJsonRaw = readIfExists(EVIDENCE_JSON);
  const expectedMd = readIfExists(EVIDENCE_MD);
  if (!expectedJsonRaw || !expectedMd) {
    console.error("EVIDENCE CHECK FAIL: generated artifacts are missing; run node scripts/evidence.mjs --write ...");
    process.exit(1);
  }
  let expected;
  try {
    expected = JSON.parse(expectedJsonRaw);
  } catch (e) {
    console.error(`EVIDENCE CHECK FAIL: docs/quality/EVIDENCE.json is not valid JSON (${e.message})`);
    process.exit(1);
  }
  const changed = diffEvidenceSections(expected, current);
  // The Markdown coverage figures are an environment-dependent snapshot (Windows dev
  // host vs Linux runners measure istanbul branch counters differently for the same
  // code - see COVERAGE_TOLERANCE_PP in lib/evidence.mjs). Normalize that single line
  // so strict Markdown comparison applies to everything else.
  const coverageLine = /^\| Coverage \| Statements.*$/m;
  const normalizeMd = (s) => String(s).replace(coverageLine, "| Coverage | (environment-dependent snapshot; compared with a ±1pp tolerance in EVIDENCE.json) |");
  const markdownDrift = normalizeMd(expectedMd) !== normalizeMd(renderEvidenceMarkdown(current));
  if (changed.length || markdownDrift) {
    if (changed.length) console.error(`EVIDENCE CHECK FAIL: sections differ: ${changed.join(", ")}`);
    if (markdownDrift) console.error("EVIDENCE CHECK FAIL: docs/quality/EVIDENCE.md differs from generated content");
    console.error("Regenerate both files with: node scripts/evidence.mjs --write --api-json <jest.json> --coverage <coverage-summary.json>");
    process.exit(1);
  }
  console.log(`EVIDENCE CHECK PASS: API ${current.apiTests.passed}/${current.apiTests.testsTotal}, coverage ${current.apiTests.coverage.lines}% lines, script ${current.scriptTests.passed}/${current.scriptTests.tests}, docs ${current.docs.relativeLinks} links/${current.docs.markdownFiles} files, OpenAPI ${current.openapi.operations} ops, SBOM ${current.sbom.components} components`);
}
