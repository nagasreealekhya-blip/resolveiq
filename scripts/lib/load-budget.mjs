// Latency-budget helpers for the authenticated load test (scripts/load-test-auth.mjs).
// Dependency-free so the percentile math and the regression gate are unit-tested in CI
// (scripts/lib/load-budget.test.mjs) instead of only being exercised by a live run.

/** Nearest-rank percentile over unsorted samples; returns null for an empty set. */
export function percentile(values, q) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[rank];
}

/**
 * Per-endpoint summary from raw results ({ name, ms, ok }).
 * Latency percentiles are per endpoint, so a slow single path (analytics) is visible
 * instead of being averaged away into the global numbers.
 */
export function summarizeByEndpoint(results) {
  const by = new Map();
  for (const r of results) {
    const b = by.get(r.name) ?? { n: 0, ok: 0, latencies: [] };
    b.n += 1;
    if (r.ok) b.ok += 1;
    b.latencies.push(r.ms);
    by.set(r.name, b);
  }
  return Object.fromEntries([...by].map(([name, b]) => [name, {
    n: b.n,
    ok: b.ok,
    errors: b.n - b.ok,
    errorRate: +(((b.n - b.ok) / b.n) * 100).toFixed(2),
    avgMs: Math.round(b.latencies.reduce((s, v) => s + v, 0) / b.n),
    p50ms: percentile(b.latencies, 0.5),
    p95ms: percentile(b.latencies, 0.95),
    p99ms: percentile(b.latencies, 0.99),
  }]));
}

/**
 * Parse per-endpoint budgets from an env-style string.
 * Format (JSON): {"analytics": 1500} or {"analytics": {"p95": 1500, "p99": 2500, "errorRate": 0}}
 * A plain number means p95. Malformed JSON throws on purpose: a typo in the nightly
 * configuration must fail the run, not silently disable the gate.
 */
export function parseEndpointBudgets(raw) {
  if (raw === undefined || raw === "") return {};
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("endpoint budgets must be a JSON object");
  const out = {};
  for (const [name, value] of Object.entries(parsed)) {
    const budget = typeof value === "number" ? { p95: value } : value;
    if (!budget || typeof budget !== "object") throw new Error(`budget for "${name}" must be a number or an object`);
    for (const [metric, limit] of Object.entries(budget)) {
      if (!["p50", "p95", "p99", "errorRate"].includes(metric)) throw new Error(`unknown budget metric "${metric}" for "${name}"`);
      if (typeof limit !== "number" || !Number.isFinite(limit) || limit < 0) throw new Error(`budget ${name}.${metric} must be a non-negative number`);
    }
    out[name] = budget;
  }
  return out;
}

/**
 * Breach descriptions for one label's stats against its budgets (empty array = pass).
 * A budget configured for an endpoint that produced no samples counts as a breach:
 * otherwise a renamed/removed path would silently stop being gated.
 */
export function checkBudgets(label, stats, budgets = {}) {
  const breaches = [];
  if (!stats) return [`${label}: no samples (budget configured)`];
  // null budgets mean "not configured" (the global budgets carry nulls for unset env vars).
  if (budgets.p50 != null && stats.p50ms > budgets.p50) breaches.push(`${label} p50 ${stats.p50ms}ms > ${budgets.p50}ms`);
  if (budgets.p95 != null && stats.p95ms > budgets.p95) breaches.push(`${label} p95 ${stats.p95ms}ms > ${budgets.p95}ms`);
  if (budgets.p99 != null && stats.p99ms > budgets.p99) breaches.push(`${label} p99 ${stats.p99ms}ms > ${budgets.p99}ms`);
  if (budgets.errorRate != null && stats.errorRate > budgets.errorRate) breaches.push(`${label} errorRate ${stats.errorRate}% > ${budgets.errorRate}%`);
  return breaches;
}
