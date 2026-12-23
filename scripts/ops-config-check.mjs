// Validate edge/SLO/Alertmanager operational configs statically.
// Usage: node scripts/ops-config-check.mjs
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkAlertmanager, checkAlerts, checkDeployProvenance, checkEdge, checkPgbouncer, checkSloRules } from "./lib/ops-config.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = rel => readFileSync(path.join(root, rel), "utf8");

const edge = checkEdge(read("ops/edge/nginx.conf"));
const alertRules = checkAlerts(read("ops/prometheus/alerts.yml"));
const slo = checkSloRules(read("ops/prometheus/slo-rules.yml"));
const am = checkAlertmanager(read("ops/alertmanager/alertmanager.yml"));
const provenance = checkDeployProvenance(read(".github/workflows/deploy.yml"));
const pgbouncer = checkPgbouncer(read("ops/pgbouncer/pgbouncer.ini"));

const results = [
  ["edge:ops/edge/nginx.conf", edge.errors, edge.summary],
  ["alerts:ops/prometheus/alerts.yml", alertRules.errors, `${alertRules.alerts.length} alerts`],
  ["slo:ops/prometheus/slo-rules.yml", slo.errors, `${slo.recording.length} recording rules, ${slo.alerts.length} alerts`],
  ["alertmanager:ops/alertmanager/alertmanager.yml", am.errors, `receiver=${am.receiver} webhook=${am.webhookUrl}`],
  ["provenance:.github/workflows/deploy.yml", provenance.errors, `${provenance.builds} signed builds`],
  ["pgbouncer:ops/pgbouncer/pgbouncer.ini", pgbouncer.errors, `pool_mode=${pgbouncer.poolMode} pool=${pgbouncer.defaultPoolSize} clients=${pgbouncer.maxClientConn}`],
];
let failed = false;
for (const [label, errors, info] of results) {
  if (errors.length) {
    failed = true;
    console.log(`FAIL ${label}`);
    for (const error of errors) console.log(`  - ${error}`);
  } else {
    console.log(`OK   ${label} (${info})`);
  }
}
console.log(failed ? "OPS CONFIG CHECK FAIL" : "OPS CONFIG CHECK PASS");
process.exitCode = failed ? 1 : 0;
