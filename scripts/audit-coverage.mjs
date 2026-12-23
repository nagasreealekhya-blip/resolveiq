// Static audit-coverage matrix for every documented mutation operation.
// Usage:
//   node scripts/audit-coverage.mjs [--write|--check]
// --write regenerates docs/audit/AUDIT_COVERAGE.md; --check (default) fails on
// any unclassified/missing operation or drift in the generated matrix.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  evaluateAuditCoverage, listMutationOperations, renderAuditMatrix,
} from "./lib/audit-coverage.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MATRIX = path.join(ROOT, "docs", "audit", "AUDIT_COVERAGE.md");

/**
 * Every non-GET OpenAPI operation is either mapped to audit action token(s)
 * that must exist as string literals in production API source, or exempted
 * with a concrete non-sensitive/self-service reason.
 */
const MANIFEST = {
  "POST /auth/register": { actions: ["USER_REGISTERED"] },
  "POST /auth/login": { actions: ["LOGIN", "LOGIN_FAILED", "MFA_CHALLENGE_ISSUED"] },
  "POST /auth/refresh": { exempt: "routine session-token rotation; reuse revokes sessions and logs REFRESH_TOKEN_REUSE_DETECTED" },
  "POST /auth/mfa/verify": { actions: ["MFA_LOGIN", "MFA_RECOVERY_LOGIN"] },
  "POST /auth/logout": { actions: ["LOGOUT"] },
  "POST /auth/forgot-password": { actions: ["PASSWORD_RESET_REQUESTED"] },
  "POST /auth/reset-password": { actions: ["PASSWORD_RESET"] },
  "PATCH /auth/me/profile": { actions: ["PROFILE_UPDATED"] },
  "POST /auth/change-password": { actions: ["PASSWORD_CHANGED"] },
  "POST /auth/sessions/revoke-all": { actions: ["SESSIONS_REVOKED"] },
  "POST /auth/mfa/enroll": { exempt: "pending TOTP secret is not active security state; activation is audited as MFA_ENABLED" },
  "POST /auth/mfa/activate": { actions: ["MFA_ENABLED"] },
  "POST /auth/mfa/disable": { actions: ["MFA_DISABLED"] },
  "POST /auth/mfa/recovery-codes/regenerate": { actions: ["RECOVERY_CODES_REGENERATED"] },
  "POST /auth/step-up": { actions: ["STEP_UP_GRANTED"] },

  "POST /users": { actions: ["USER_CREATED"] },
  "PATCH /users/{id}": { actions: ["USER_UPDATED"] },
  "DELETE /users/{id}": { actions: ["USER_DEACTIVATED"] },
  "POST /users/{id}/mfa/reset": { actions: ["MFA_RESET_BY_ADMIN"] },

  "POST /roles": { actions: ["ROLE_CREATED"] },
  "PATCH /roles/{id}/permissions": { actions: ["ROLE_PERMISSIONS_CHANGED"] },
  "DELETE /roles/{id}": { actions: ["ROLE_DELETED"] },
  "POST /permissions": { actions: ["PERMISSION_CREATED"] },

  "POST /teams": { actions: ["TEAM_CREATED"] },
  "PATCH /teams/{id}": { actions: ["TEAM_UPDATED"] },
  "DELETE /teams/{id}": { actions: ["TEAM_DELETED"] },
  "POST /teams/{id}/members": { actions: ["TEAM_MEMBER_ADDED"] },
  "DELETE /teams/{id}/members/{userId}": { actions: ["TEAM_MEMBER_REMOVED"] },

  "POST /incidents": { actions: ["INCIDENT_CREATED"] },
  "PATCH /incidents/{id}": { actions: ["INCIDENT_UPDATED"] },
  "DELETE /incidents/{id}": { actions: ["INCIDENT_DELETED"] },
  "PATCH /incidents/{id}/assign": { actions: ["INCIDENT_ASSIGNED"] },
  "PATCH /incidents/{id}/status": { actions: ["INCIDENT_STATUS_CHANGED"] },
  "POST /incidents/{id}/escalate": { actions: ["INCIDENT_ESCALATED"] },
  "POST /incidents/{id}/comments": { actions: ["INCIDENT_COMMENT_ADDED", "INCIDENT_INTERNAL_NOTE_ADDED"] },
  "POST /incidents/{id}/attachments": { actions: ["INCIDENT_ATTACHMENT_UPLOADED"] },

  "POST /categories": { actions: ["CATEGORY_CREATED"] },
  "PATCH /categories/{id}": { actions: ["CATEGORY_UPDATED"] },
  "DELETE /categories/{id}": { actions: ["CATEGORY_DELETED"] },
  "POST /priorities": { actions: ["PRIORITY_CREATED"] },
  "PATCH /priorities/{id}": { actions: ["PRIORITY_UPDATED"] },
  "DELETE /priorities/{id}": { actions: ["PRIORITY_DELETED"] },

  "POST /workflows": { actions: ["WORKFLOW_CREATED"] },
  "PATCH /workflows/{id}": { actions: ["WORKFLOW_UPDATED"] },
  "DELETE /workflows/{id}": { actions: ["WORKFLOW_DELETED"] },

  "POST /service-requests": { actions: ["SERVICE_REQUEST_CREATED"] },
  "PATCH /service-requests/{id}": { actions: ["SERVICE_REQUEST_UPDATED"] },
  "DELETE /service-requests/{id}": { actions: ["SERVICE_REQUEST_DELETED"] },
  "POST /service-requests/{id}/approve": { actions: ["SERVICE_REQUEST_APPROVED", "SERVICE_REQUEST_REJECTED"] },

  "POST /sla/policies": { actions: ["SLA_POLICY_CREATED"] },
  "PATCH /sla/policies/{id}": { actions: ["SLA_POLICY_UPDATED"] },
  "DELETE /sla/policies/{id}": { actions: ["SLA_POLICY_DELETED"] },
  "POST /sla/holidays": { actions: ["HOLIDAY_CREATED"] },
  "PATCH /sla/holidays/{id}": { actions: ["HOLIDAY_UPDATED"] },
  "DELETE /sla/holidays/{id}": { actions: ["HOLIDAY_DELETED"] },
  "POST /sla/recalculate/{incidentId}": { actions: ["SLA_RECALCULATED"] },

  "POST /knowledge-base": { actions: ["KB_CREATED"] },
  "POST /knowledge-base/categories": { actions: ["KB_CATEGORY_CREATED"] },
  "PATCH /knowledge-base/{id}": { actions: ["KB_UPDATED"] },
  "DELETE /knowledge-base/{id}": { actions: ["KB_ARCHIVED"] },
  "POST /knowledge-base/{id}/feedback": { exempt: "end-user helpful/unhelpful vote on published articles; not a privileged mutation" },

  "POST /service-catalog": { actions: ["CATALOG_ITEM_CREATED"] },
  "PATCH /service-catalog/{id}": { actions: ["CATALOG_ITEM_UPDATED"] },
  "DELETE /service-catalog/{id}": { actions: ["CATALOG_ITEM_RETIRED"] },

  "POST /ai/classify": { exempt: "AI compute call storing a prediction row; no business-state or privileged mutation" },
  "POST /ai/recommendations": { exempt: "AI compute call storing a recommendation row; no business-state or privileged mutation" },
  "POST /ai/summarize": { exempt: "read-only AI summarize call; no persisted mutation" },
  "POST /ai/chat": { exempt: "AI conversation storage owned by the caller; no business-state or privileged mutation" },
  "POST /ai/route": { exempt: "read-only AI routing suggestion; no persisted mutation" },
  "PATCH /ai/predictions/{id}/feedback": { actions: ["AI_PREDICTION_FEEDBACK"] },

  "POST /problems": { actions: ["PROBLEM_CREATED"] },
  "PATCH /problems/{id}": { actions: ["PROBLEM_UPDATED"] },
  "DELETE /problems/{id}": { actions: ["PROBLEM_DELETED"] },

  "POST /changes": { actions: ["CHANGE_CREATED"] },
  "PATCH /changes/{id}": { actions: ["CHANGE_UPDATED"] },
  "DELETE /changes/{id}": { actions: ["CHANGE_DELETED"] },
  "POST /changes/{id}/approve": { actions: ["CHANGE_APPROVED", "CHANGE_REJECTED"] },

  "PATCH /notifications/{id}/read": { exempt: "recipient-owned self-service notification state" },
  "PATCH /notifications/read-all": { exempt: "recipient-owned self-service notification state" },
  "PATCH /notifications/preferences": { exempt: "recipient-owned self-service preference" },
  "DELETE /notifications/{id}": { exempt: "recipient-owned self-service notification state" },

  "POST /service-scorecards/snapshot": { actions: ["SCORECARD_SNAPSHOT_CREATED"] },
  "POST /risks": { actions: ["RISK_CREATED"] },
  "PATCH /risks/{id}": { actions: ["RISK_UPDATED"] },
  "DELETE /risks/{id}": { actions: ["RISK_DELETED"] },
  "POST /assets": { actions: ["ASSET_CREATED"] },
  "PATCH /assets/{id}": { actions: ["ASSET_UPDATED"] },
  "DELETE /assets/{id}": { actions: ["ASSET_DELETED"] },
};

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (full.endsWith(".ts") && !/\.(spec|test)\.ts$/.test(full)) out.push(full);
  }
  return out;
}

const openapi = JSON.parse(readFileSync(path.join(ROOT, "docs", "openapi.json"), "utf8"));
const operations = listMutationOperations(openapi);
const sources = walk(path.join(ROOT, "apps", "api", "src")).map(f => readFileSync(f, "utf8")).join("\n");
const report = evaluateAuditCoverage(operations, MANIFEST, sources);
const markdown = renderAuditMatrix(report.rows, report.counts);

const mode = process.argv.includes("--write") ? "write" : "check";
if (mode === "write") {
  writeFileSync(MATRIX, markdown);
  console.log(`AUDIT MATRIX WRITTEN: docs/audit/AUDIT_COVERAGE.md (${report.counts.audited} audited, ${report.counts.exempt} exempt of ${report.counts.operations})`);
} else {
  let failed = false;
  if (report.counts.missing || report.counts.unclassified || report.stale.length) {
    failed = true;
    if (report.unclassified.length) console.error(`Unclassified operations:\n  ${report.unclassified.join("\n  ")}`);
    for (const row of report.rows.filter(r => r.status === "MISSING")) {
      console.error(`Missing audit evidence for ${row.key}: ${row.missingActions.join(", ")}`);
    }
    if (report.stale.length) console.error(`Stale manifest entries:\n  ${report.stale.join("\n  ")}`);
  }
  if (!existsSync(MATRIX) || readFileSync(MATRIX, "utf8") !== markdown) {
    failed = true;
    console.error("docs/audit/AUDIT_COVERAGE.md is missing or out of date; run node scripts/audit-coverage.mjs --write");
  }
  if (failed) {
    console.error("AUDIT COVERAGE CHECK FAIL");
    process.exit(1);
  }
  console.log(`AUDIT COVERAGE CHECK PASS: ${report.counts.audited} audited, ${report.counts.exempt} exempt, 0 missing, 0 unclassified of ${report.counts.operations} operations`);
}
