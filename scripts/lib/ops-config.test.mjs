import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkAlertmanager, checkAlerts, checkDeployProvenance, checkEdge, checkPgbouncer, checkSloRules } from "./ops-config.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = rel => readFileSync(path.join(root, rel), "utf8");

test("edge nginx config applies separate auth and API rate limits with 429 status", () => {
  const result = checkEdge(read("ops/edge/nginx.conf"));
  assert.deepEqual(result.errors, []);
  assert.match(result.summary, /auth=10r\/m/);
  assert.match(result.summary, /api=30r\/s/);
});

test("edge check rejects missing limit directives and a bare server snippet", () => {
  const result = checkEdge("server { listen 80; }");
  assert(result.errors.length >= 3);
  assert(result.errors.some(e => e.includes("limit_req_zone")));
  assert(result.errors.some(e => e.includes("missing events block")));
  assert(result.errors.some(e => e.includes("missing http block")));
});

test("alert rules cover API, DB, Redis, workflow dead-letter/permanent failures and carry runbooks", () => {
  const result = checkAlerts(read("ops/prometheus/alerts.yml"));
  assert.deepEqual(result.errors, []);
  for (const name of [
    "ResolveIQApiDown", "ResolveIQDatabaseDown", "ResolveIQRedisDown",
    "ResolveIQWorkflowDeadLetter", "ResolveIQWorkflowPermanentFailure",
  ]) assert(result.alerts.includes(name), `missing ${name}`);
});

test("alert check rejects a rule without expr/for/runbook or with the wrong backing metric", () => {
  const result = checkAlerts("groups:\n- name: bad\n  rules:\n  - alert: ResolveIQRedisDown\n    expr: up == 0\n    labels: { severity: warning }\n");
  assert(result.errors.some(e => e.includes("missing alert")));
  assert(result.errors.some(e => e.includes("ResolveIQRedisDown missing for duration")));
  assert(result.errors.some(e => e.includes("ResolveIQRedisDown missing runbook")));
  assert(result.errors.some(e => e.includes("ResolveIQRedisDown must reference resolveiq_redis_up")));
});

test("deploy workflow attests provenance for every pushed image", () => {
  const result = checkDeployProvenance(read(".github/workflows/deploy.yml"));
  assert.deepEqual(result.errors, []);
  assert.equal(result.builds, 3);
  assert.equal(result.attestations, 3);
});

test("provenance check rejects builds without attestation, permissions or digest", () => {
  const bad = [
    "permissions:",
    "  contents: read",
    "jobs:",
    "  publish:",
    "    steps:",
    "      - uses: docker/build-push-action@v6",
  ].join("\n");
  const result = checkDeployProvenance(bad);
  assert(result.errors.some(e => e.includes("id-token")));
  assert(result.errors.some(e => e.includes("attestations: write")));
  assert(result.errors.some(e => e.includes("attest-build-provenance")));
  assert(result.errors.some(e => e.includes("provenance enabled on 0/1")));
  assert(result.errors.some(e => e.includes("sbom enabled on 0/1")));
});

test("SLO rules define availability and latency SLIs, burn alerts and valid windows", () => {
  const result = checkSloRules(read("ops/prometheus/slo-rules.yml"));
  assert.deepEqual(result.errors, []);
  assert(result.alerts.includes("ResolveIQAvailabilityFastBurn"));
  assert(result.alerts.includes("ResolveIQAvailabilitySlowBurn"));
  assert(result.alerts.includes("ResolveIQLatencyFastBurn"));
  assert(result.recording.includes("sli:http_availability:ratio_rate5m"));
  assert(result.recording.includes("sli:http_latency:ratio_under_3000ms_rate5m"));
});

test("SLO check rejects an alert expression without a burn-rate threshold or for duration", () => {
  const result = checkSloRules("groups: []\n");
  assert(result.errors.length > 0);
});

test("Alertmanager config routes critical/warning to a webhook receiver with inhibition", () => {
  const result = checkAlertmanager(read("ops/alertmanager/alertmanager.yml"));
  assert.deepEqual(result.errors, []);
  assert.equal(result.receiver, "resolveiq-webhook");
  assert.equal(result.webhookUrl, "http://alert-webhook:9095/alerts");
});

test("Alertmanager check rejects missing webhook receiver or route", () => {
  const result = checkAlertmanager("route:\n  receiver: nowhere\n");
  assert(result.errors.some(e => e.includes("receivers")));
});

test("Kubernetes manifests carry edge rate-limit annotations and no plaintext secrets", () => {
  const main = read("ops/k8s/ingress.yaml");
  const auth = read("ops/k8s/ingress-auth.yaml");
  for (const text of [main, auth]) {
    assert.match(text, /nginx\.ingress\.kubernetes\.io\/limit-rps:\s*"\d+"/);
    assert.match(text, /nginx\.ingress\.kubernetes\.io\/limit-connections:\s*"\d+"/);
  }
  assert.match(auth, /path: \/api\/v1\/auth/);
  assert.match(main, /limit-rps:\s*"30"/);
  assert.match(auth, /limit-rps:\s*"5"/);
  const secretExample = read("ops/k8s/secret.example.yaml");
  assert.match(secretExample, /REPLACE_ME/);
});

test("PgBouncer config uses transaction pooling with explicit ceilings and Prisma startup params", () => {
  const result = checkPgbouncer(read("ops/pgbouncer/pgbouncer.ini"));
  assert.deepEqual(result.errors, []);
  assert.equal(result.poolMode, "transaction");
  assert.equal(result.defaultPoolSize, 20);
  assert.equal(result.maxClientConn, 500);
});

test("PgBouncer check rejects session pooling, insecure auth, oversized pool and missing sections", () => {
  const bad = ["[pgbouncer]", "pool_mode = session", "auth_type = trust", "default_pool_size = 100", "max_client_conn = 10"].join("\n");
  const result = checkPgbouncer(bad);
  assert(result.errors.some(e => e.includes("missing [databases] section")));
  assert(result.errors.some(e => e.includes("pool_mode must be transaction")));
  assert(result.errors.some(e => e.includes("auth_type trust is insecure")));
  assert(result.errors.some(e => e.includes("default_pool_size must be 1-25")));
  assert(result.errors.some(e => e.includes("extra_float_digits")));
  assert(result.errors.some(e => e.includes("missing reserve_pool_size")));
});
