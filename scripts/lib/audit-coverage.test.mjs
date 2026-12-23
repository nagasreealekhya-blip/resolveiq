import test from "node:test";
import assert from "node:assert/strict";
import {
  AUDIT_MATRIX_SCHEMA, evaluateAuditCoverage, listMutationOperations, normalizePath, renderAuditMatrix,
} from "./audit-coverage.mjs";

test("listMutationOperations includes only non-GET operations and normalizes the /api/v1 prefix", () => {
  const ops = listMutationOperations({
    paths: {
      "/api/v1/incidents": { get: {}, post: { operationId: "create" } },
      "/api/v1/incidents/{id}": { patch: { operationId: "update" }, delete: {} },
      "/api/v1/health": { get: {} },
    },
  });
  assert.deepEqual(ops.map(o => o.key), [
    "DELETE /incidents/{id}",
    "PATCH /incidents/{id}",
    "POST /incidents",
  ]);
  assert.equal(normalizePath("/api/v1"), "/");
  assert.equal(normalizePath("/other"), "/other");
});

test("evaluateAuditCoverage classifies audited, exempt, missing and unclassified operations", () => {
  const source = `await this.audit.log(u.sub, "INCIDENT_CREATED", "Incident", id);`;
  const ops = [
    { key: "POST /incidents", method: "POST", path: "/incidents", operationId: "c" },
    { key: "DELETE /incidents/{id}", method: "DELETE", path: "/incidents/{id}", operationId: "d" },
    { key: "PATCH /incidents/{id}", method: "PATCH", path: "/incidents/{id}", operationId: "u" },
    { key: "POST /other", method: "POST", path: "/other", operationId: "o" },
  ];
  const report = evaluateAuditCoverage(ops, {
    "POST /incidents": { actions: ["INCIDENT_CREATED"] },
    "DELETE /incidents/{id}": { actions: ["INCIDENT_DELETED"] },
    "PATCH /incidents/{id}": { exempt: "self-service preference" },
    "DELETE /removed": { exempt: "stale" },
  }, source);
  assert.deepEqual(report.counts, { operations: 4, audited: 1, exempt: 1, missing: 1, unclassified: 1 });
  assert.deepEqual(report.missing, ["DELETE /incidents/{id}"]);
  assert.deepEqual(report.unclassified, ["POST /other"]);
  assert.deepEqual(report.stale, ["DELETE /removed"]);
  assert.equal(report.rows.find(r => r.key === "POST /incidents").status, "AUDITED");
  assert.equal(report.rows.find(r => r.key === "DELETE /incidents/{id}").status, "MISSING");
  assert.equal(report.rows.find(r => r.key === "PATCH /incidents/{id}").status, "EXEMPT");
  assert.equal(report.rows.find(r => r.key === "POST /other").status, "UNCLASSIFIED");
});

test("an audited entry with no actions is treated as missing", () => {
  const report = evaluateAuditCoverage(
    [{ key: "POST /x", method: "POST", path: "/x", operationId: "x" }],
    { "POST /x": { actions: [] } },
    "",
  );
  assert.equal(report.counts.missing, 1);
  assert.equal(report.rows[0].status, "MISSING");
});

test("an action literal far from any audit write is not accepted as backed", () => {
  const report = evaluateAuditCoverage(
    [{ key: "POST /x", method: "POST", path: "/x", operationId: "x" }],
    { "POST /x": { actions: ["X_CREATED"] } },
    `const label = "X_CREATED";\n${"// padding\n".repeat(100)}`,
  );
  assert.equal(report.counts.missing, 1);
  assert.deepEqual(report.rows[0].missingActions, ["X_CREATED"]);
});

test("a transactional auditLog.create also backs an action literal", () => {
  const report = evaluateAuditCoverage(
    [{ key: "POST /x", method: "POST", path: "/x", operationId: "x" }],
    { "POST /x": { actions: ["X_UPDATED"] } },
    'await tx.auditLog.create({ data: { action: "X_UPDATED", resource: "X" } });',
  );
  assert.equal(report.counts.audited, 1);
});

test("renderAuditMatrix is deterministic and includes the schema and summary counts", () => {
  const report = evaluateAuditCoverage(
    [
      { key: "POST /x", method: "POST", path: "/x", operationId: "x" },
      { key: "POST /y", method: "POST", path: "/y", operationId: "y" },
    ],
    { "POST /x": { actions: ["X_CREATED"] }, "POST /y": { exempt: "a | b" } },
    'await this.audit.log(u.sub, "X_CREATED", "X", id);',
  );
  const md = renderAuditMatrix(report.rows, report.counts);
  assert.match(md, new RegExp(AUDIT_MATRIX_SCHEMA));
  assert.match(md, /\*\*1\*\* audited, \*\*1\*\* exempt, \*\*0\*\* missing, \*\*0\*\* unclassified across \*\*2\*\*/);
  assert.match(md, /\| `POST \/x` \| AUDITED \| `X_CREATED` \|/);
  assert.match(md, /\| `POST \/y` \| EXEMPT \| a \\\| b \|/);
  assert.equal(md, renderAuditMatrix(report.rows, report.counts));
});
