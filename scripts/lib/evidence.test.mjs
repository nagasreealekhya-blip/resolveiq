import test from "node:test";
import assert from "node:assert/strict";
import {
  EVIDENCE_SCHEMA, buildEvidence, diffEvidenceSections, openapiStats, parseTapSummary,
  renderEvidenceMarkdown, summarizeCoverage, summarizeJest,
} from "./evidence.mjs";

test("openapiStats counts paths, operations, request bodies, 2xx responses and schemas", () => {
  const stats = openapiStats({
    paths: {
      "/a": {
        get: { responses: { "200": {} } },
        post: { requestBody: { content: { "application/json": {} } }, responses: { "201": {} } },
        parameters: [],
      },
      "/b": { delete: { responses: { "204": {} } }, head: { responses: { default: {} } } },
    },
    components: { schemas: { A: {}, B: {} } },
  });
  assert.deepEqual(stats, {
    paths: 2,
    operations: 4,
    requestBodies: 1,
    successResponses: 3,
    componentSchemas: 2,
  });
});

test("summarizeJest and summarizeCoverage extract stable metric shapes", () => {
  assert.deepEqual(summarizeJest({
    numTotalTestSuites: 67, numPassedTestSuites: 66, numPendingTestSuites: 1, numFailedTestSuites: 0,
    numTotalTests: 619, numPassedTests: 612, numPendingTests: 7, numFailedTests: 0, numTodoTests: 0,
  }), {
    suitesTotal: 67, suitesPassed: 66, suitesSkipped: 1, suitesFailed: 0,
    testsTotal: 619, passed: 612, skipped: 7, failed: 0, todo: 0,
  });
  const cov = summarizeCoverage({
    total: {
      statements: { pct: 91.874 }, branches: { pct: 78.781 }, functions: { pct: 86.071 }, lines: { pct: 94.581 },
    },
  });
  assert.deepEqual(cov, { statements: 91.87, branches: 78.78, functions: 86.07, lines: 94.58 });
  assert.deepEqual(summarizeCoverage({}), { statements: 0, branches: 0, functions: 0, lines: 0 });
});

test("parseTapSummary reads the last aggregate TAP summary", () => {
  const tap = `# tests 2\n# pass 1\n# fail 1\n# skipped 0\n# tests 60\n# suites 0\n# pass 60\n# fail 0\n# cancelled 0\n# skipped 0\n`;
  assert.deepEqual(parseTapSummary(tap), { tests: 60, passed: 60, failed: 0, skipped: 0, cancelled: 0 });
  assert.deepEqual(parseTapSummary(""), { tests: 0, passed: 0, failed: 0, skipped: 0, cancelled: 0 });
});

test("buildEvidence + renderEvidenceMarkdown are deterministic and expose all sections", () => {
  const metrics = {
    openapi: { paths: 104, operations: 148, requestBodies: 61, successResponses: 148, componentSchemas: 158 },
    apiTests: { suitesTotal: 67, suitesPassed: 66, suitesSkipped: 1, suitesFailed: 0, testsTotal: 619, passed: 612, skipped: 7, failed: 0, todo: 0 },
    coverage: { statements: 91.87, branches: 78.78, functions: 86.07, lines: 94.58 },
    scriptTests: { files: 9, tests: 66, passed: 66, failed: 0, skipped: 0 },
    docs: { files: 62, checked: 43, broken: [] },
    shared: { exports: 14, withAtLeastTwoConsumers: 14 },
    web: { files: 73, cycles: 0, moduleViolations: 0, modules: 2 },
    sbom: { components: 1006 },
  };
  const a = buildEvidence(metrics);
  const b = buildEvidence(metrics);
  assert.equal(a.schema, EVIDENCE_SCHEMA);
  assert.deepEqual(a, b);
  const md = renderEvidenceMarkdown(a);
  assert.equal(md, renderEvidenceMarkdown(b));
  assert.match(md, /\| API tests \| Tests \(total \/ passed \/ skipped \/ failed\) \| 619 \/ 612 \/ 7 \/ 0 \|/);
  assert.match(md, /\| Coverage \| Statements \/ branches \/ functions \/ lines \(%\) \| 91\.87 \/ 78\.78 \/ 86\.07 \/ 94\.58 \|/);
  assert.match(md, /\[Verification register\]\(VERIFICATION_REGISTER\.md\)/);
  assert.deepEqual(a.docs, { markdownFiles: 62, relativeLinks: 43, brokenLinks: 0 });
});

test("diffEvidenceSections reports changed and missing top-level sections", () => {
  const base = { schema: "x", openapi: { paths: 1 }, docs: { checked: 2 } };
  assert.deepEqual(diffEvidenceSections(base, { ...base }), []);
  assert.deepEqual(diffEvidenceSections(base, { ...base, openapi: { paths: 2 }, extra: true }), ["extra", "openapi"]);
});

test("diffEvidenceSections treats apiTests coverage as environment-tolerant but counts as strict", () => {
  const counts = { suitesTotal: 69, suitesPassed: 68, suitesSkipped: 1, suitesFailed: 0, testsTotal: 676, passed: 666, skipped: 10, failed: 0, todo: 0 };
  const cov = { statements: 91.61, branches: 78.27, functions: 85.45, lines: 94.46 };
  const committed = { apiTests: { ...counts, coverage: cov } };
  // The measured OS noise (Linux 78.74 vs Windows 78.27 branches, run 51921393455) passes.
  assert.deepEqual(diffEvidenceSections(committed, { apiTests: { ...counts, coverage: { ...cov, branches: 78.74 } } }), []);
  // Real count drift still fails even when coverage is identical.
  assert.deepEqual(diffEvidenceSections(committed, { apiTests: { ...counts, testsTotal: 677, coverage: cov } }), ["apiTests"]);
  // Material coverage drift (> 1pp) fails.
  assert.deepEqual(diffEvidenceSections(committed, { apiTests: { ...counts, coverage: { ...cov, lines: 90.0 } } }), ["apiTests"]);
  // A missing coverage object on one side is drift, not a pass.
  assert.deepEqual(diffEvidenceSections(committed, { apiTests: { ...counts } }), ["apiTests"]);
  // Other sections remain strictly compared.
  assert.deepEqual(diffEvidenceSections({ ...committed, openapi: { paths: 104 } }, { ...committed, openapi: { paths: 105 } }), ["openapi"]);
});
