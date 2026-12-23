// Unit tests for the load-test budget helpers (scripts/lib/load-budget.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkBudgets, parseEndpointBudgets, percentile, summarizeByEndpoint } from "./load-budget.mjs";

test("percentile: empty set is null", () => {
  assert.equal(percentile([], 0.95), null);
});

test("percentile: nearest rank on a known set", () => {
  const values = Array.from({ length: 100 }, (_, i) => i + 1); // 1..100
  assert.equal(percentile(values, 0.5), 50);
  assert.equal(percentile(values, 0.95), 95);
  assert.equal(percentile(values, 0.99), 99);
  assert.equal(percentile(values, 1), 100);
  assert.equal(percentile(values, 0.01), 1);
});

test("percentile: sorts without mutating the input", () => {
  const values = [30, 10, 20];
  assert.equal(percentile(values, 0.5), 20);
  assert.deepEqual(values, [30, 10, 20]);
});

test("percentile: single sample", () => {
  assert.equal(percentile([7], 0.95), 7);
});

test("summarizeByEndpoint: groups by name and counts failures", () => {
  const out = summarizeByEndpoint([
    { name: "incidents", ms: 10, ok: true },
    { name: "incidents", ms: 20, ok: true },
    { name: "incidents", ms: 30, ok: true },
    { name: "analytics", ms: 100, ok: true },
    { name: "analytics", ms: 200, ok: false },
  ]);
  assert.deepEqual(Object.keys(out).sort(), ["analytics", "incidents"]);
  assert.deepEqual(out.incidents, { n: 3, ok: 3, errors: 0, errorRate: 0, avgMs: 20, p50ms: 20, p95ms: 30, p99ms: 30 });
  assert.equal(out.analytics.errors, 1);
  assert.equal(out.analytics.errorRate, 50);
  assert.equal(out.analytics.avgMs, 150);
});

test("parseEndpointBudgets: absent config means no budgets", () => {
  assert.deepEqual(parseEndpointBudgets(undefined), {});
  assert.deepEqual(parseEndpointBudgets(""), {});
});

test("parseEndpointBudgets: a plain number means p95", () => {
  assert.deepEqual(parseEndpointBudgets('{"analytics": 1500}'), { analytics: { p95: 1500 } });
});

test("parseEndpointBudgets: object form keeps every metric", () => {
  assert.deepEqual(parseEndpointBudgets('{"analytics": {"p95": 1500, "p99": 2500, "errorRate": 0}}'), {
    analytics: { p95: 1500, p99: 2500, errorRate: 0 },
  });
});

test("parseEndpointBudgets: malformed JSON throws instead of disabling the gate", () => {
  assert.throws(() => parseEndpointBudgets('{"analytics": '), SyntaxError);
  assert.throws(() => parseEndpointBudgets("[1]"), /JSON object/);
});

test("parseEndpointBudgets: rejects unknown metrics and negative limits", () => {
  assert.throws(() => parseEndpointBudgets('{"analytics": {"p90": 100}}'), /unknown budget metric/);
  assert.throws(() => parseEndpointBudgets('{"analytics": -5}'), /non-negative/);
  assert.throws(() => parseEndpointBudgets('{"analytics": "fast"}'), /number or an object/);
});

test("checkBudgets: pass when under every limit", () => {
  assert.deepEqual(checkBudgets("analytics", { p50ms: 100, p95ms: 200, p99ms: 300, errorRate: 0 }, { p95: 500, p99: 800, errorRate: 1 }), []);
});

test("checkBudgets: reports each breached limit", () => {
  const breaches = checkBudgets("analytics", { p50ms: 120, p95ms: 900, p99ms: 950, errorRate: 2 }, { p50: 100, p95: 500, p99: 800, errorRate: 0 });
  assert.equal(breaches.length, 4);
  assert.match(breaches[0], /p50 120ms > 100ms/);
  assert.match(breaches[1], /p95 900ms > 500ms/);
  assert.match(breaches[2], /p99 950ms > 800ms/);
  assert.match(breaches[3], /errorRate 2% > 0%/);
});

test("checkBudgets: null limits are treated as not configured", () => {
  assert.deepEqual(checkBudgets("global", { p50ms: 100, p95ms: 200, p99ms: 300, errorRate: 0 }, { p50: null, p95: null, p99: null, errorRate: null }), []);
});

test("checkBudgets: a budget for an endpoint with no samples is a breach", () => {
  assert.deepEqual(checkBudgets("renamed-path", undefined, { p95: 100 }), ["renamed-path: no samples (budget configured)"]);
});
