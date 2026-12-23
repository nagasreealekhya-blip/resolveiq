import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildPrometheusQueries, buildSloReport, evaluateBurnAlerts, extractPrometheusValue,
  renderSloReport, SLO_REPORT_SCHEMA, sloStatus,
} from "./slo-report.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

test("sloStatus classifies meeting, at-risk, breached and no-data", () => {
  assert.equal(sloStatus(0.999, 0.995, 0.005).status, "MEETING");
  assert.equal(sloStatus(0.996, 0.995, 0.005).status, "AT_RISK");
  assert.equal(sloStatus(0.990, 0.995, 0.005).status, "BREACHED");
  assert.equal(sloStatus(null, 0.995, 0.005).status, "NO_DATA");
  const breached = sloStatus(0.990, 0.995, 0.005);
  assert.ok(Math.abs(breached.budgetConsumed - 2) < 1e-9);
  assert.equal(breached.budgetRemaining, 0);
});

test("buildSloReport computes ratios, budget and projected burn alerts from a healthy snapshot", () => {
  const report = buildSloReport({
    window: "30d",
    totals: { requests: 10000, serverErrors: 10, slowRequests: 200 },
    burnRates: { availability5m: 2, availability1h: 1, availability30m: 0.5, availability6h: 0.4, latency5m: 1.5 },
  });
  assert.equal(report.schema, SLO_REPORT_SCHEMA);
  assert.equal(report.availability.observed, 0.999);
  assert.equal(report.availability.status, "MEETING");
  assert.equal(report.latency.observed, 0.98);
  assert.equal(report.latency.status, "MEETING");
  assert.equal(report.overall, "MEETING");
  assert.deepEqual(report.burnAlerts.map(alert => alert.firing), [false, false, false]);
});

test("burn alert projection requires both fast windows and flags latency independently", () => {
  assert.deepEqual(evaluateBurnAlerts({ availability5m: 14.5, availability1h: 14.4 }).map(a => a.firing), [false, false, false]);
  assert.deepEqual(evaluateBurnAlerts({ availability5m: 14.5, availability1h: 14.5 }).map(a => a.firing), [true, false, false]);
  assert.deepEqual(evaluateBurnAlerts({ availability30m: 6.1, availability6h: 6.1 }).map(a => a.firing), [false, true, false]);
  assert.deepEqual(evaluateBurnAlerts({ latency5m: 15 }).map(a => a.firing), [false, false, true]);
});

test("empty or missing traffic produces NO_DATA rather than a false healthy result", () => {
  const report = buildSloReport({ totals: { requests: 0, serverErrors: 0, slowRequests: 0 } });
  assert.equal(report.availability.status, "NO_DATA");
  assert.equal(report.latency.status, "NO_DATA");
  assert.equal(report.overall, "NO_DATA");
});

test("the synthetic drill fixture renders a deterministic breached report with all burn alerts firing", () => {
  const fixture = JSON.parse(readFileSync(path.join(root, "ops/prometheus/slo-report.fixture.json"), "utf8"));
  const report = buildSloReport(fixture);
  assert.equal(report.overall, "BREACHED");
  assert.equal(report.availability.status, "BREACHED");
  assert.equal(report.latency.status, "BREACHED");
  assert.deepEqual(report.burnAlerts.map(a => a.firing), [true, true, true]);
  const md = renderSloReport(report);
  assert.match(md, /Overall: \*\*BREACHED\*\*/);
  assert.match(md, /SYNTHETIC DRILL FIXTURE/);
  assert.match(md, /\| `ResolveIQAvailabilityFastBurn` \| critical \|.*\| FIRING \|/);
  assert.equal(md, renderSloReport(buildSloReport(fixture)));
});

test("Prometheus query builders include the 30d window and latency/availability burn rules", () => {
  const queries = buildPrometheusQueries("30d");
  assert.equal(queries.length, 8);
  assert(queries.some(q => q.query.includes("http_requests_total[30d]")));
  assert(queries.some(q => q.query.includes("http_request_duration_ms_bucket{le=\"3000\"}[30d]")));
  assert(queries.some(q => q.query.includes("sli:http_availability:ratio_rate1h")));
  assert(queries.some(q => q.query.includes("sli:http_latency:ratio_under_3000ms_rate5m")));
});

test("extractPrometheusValue parses vectors/scalars and returns null for empty or failed queries", () => {
  assert.equal(extractPrometheusValue({ status: "success", data: { resultType: "vector", result: [{ value: [1, "0.9975"] }] } }), 0.9975);
  assert.equal(extractPrometheusValue({ status: "success", data: { resultType: "vector", result: [] } }), null);
  assert.equal(extractPrometheusValue({ status: "error" }), null);
  assert.equal(extractPrometheusValue({ status: "success", data: { resultType: "scalar", result: [1, "42"] } }), 42);
  assert.equal(extractPrometheusValue({ status: "success", data: { resultType: "vector", result: [{ value: [1, "NaN"] }] } }), null);
});
