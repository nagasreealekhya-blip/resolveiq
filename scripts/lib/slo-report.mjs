// Pure SLO report calculation and rendering.
// Input is a normalized snapshot either from an offline JSON fixture or from
// live Prometheus queries (see scripts/slo-report.mjs). Deterministic: no
// timestamps or ambient state are added, so output can be diffed.

export const SLO_REPORT_SCHEMA = "resolveiq-slo-report@1";
export const SLO_TARGETS = {
  window: "30d",
  availability: { target: 0.995, budget: 0.005 },
  latency: { target: 0.95, budget: 0.05 },
};

const isNum = (value) => typeof value === "number" && Number.isFinite(value);

export function sloStatus(observed, target, budget) {
  if (!isNum(observed)) {
    return {
      observed: null, target, errorBudget: budget,
      budgetConsumed: null, budgetRemaining: null, status: "NO_DATA",
    };
  }
  const errorRatio = Math.max(0, 1 - observed);
  const consumed = errorRatio / budget;
  const remaining = Math.max(0, 1 - consumed);
  return {
    observed,
    target,
    errorBudget: budget,
    budgetConsumed: consumed,
    budgetRemaining: remaining,
    status: observed >= target ? (remaining < 0.25 ? "AT_RISK" : "MEETING") : "BREACHED",
  };
}

export function normalizeBurnRates(rates = {}) {
  const keys = ["availability5m", "availability1h", "availability30m", "availability6h", "latency5m"];
  const out = {};
  for (const key of keys) out[key] = isNum(rates[key]) ? rates[key] : null;
  return out;
}

export function evaluateBurnAlerts(rates) {
  const r = normalizeBurnRates(rates);
  const gt = (value, threshold) => isNum(value) && value > threshold;
  return [
    {
      alert: "ResolveIQAvailabilityFastBurn",
      severity: "critical",
      firing: gt(r.availability5m, 14.4) && gt(r.availability1h, 14.4),
      rule: "5m and 1h availability burn > 14.4x (7.2% error ratio)",
    },
    {
      alert: "ResolveIQAvailabilitySlowBurn",
      severity: "warning",
      firing: gt(r.availability30m, 6) && gt(r.availability6h, 6),
      rule: "30m and 6h availability burn > 6x (3% error ratio)",
    },
    {
      alert: "ResolveIQLatencyFastBurn",
      severity: "warning",
      firing: gt(r.latency5m, 14.4),
      rule: "5m latency burn > 14.4x (>72% of requests over 3s)",
    },
  ];
}

export function buildSloReport(input = {}) {
  if (!input || typeof input !== "object") throw new Error("SLO report input must be an object");
  const totals = input.totals && typeof input.totals === "object" ? input.totals : {};
  const requests = isNum(totals.requests) ? totals.requests : null;
  const validRequests = isNum(requests) && requests > 0;
  const availabilityObserved = validRequests && isNum(totals.serverErrors)
    ? Math.max(0, requests - totals.serverErrors) / requests
    : null;
  const latencyObserved = validRequests && isNum(totals.slowRequests)
    ? Math.max(0, requests - totals.slowRequests) / requests
    : null;
  const burnRates = normalizeBurnRates(input.burnRates);
  const availability = sloStatus(availabilityObserved, SLO_TARGETS.availability.target, SLO_TARGETS.availability.budget);
  const latency = sloStatus(latencyObserved, SLO_TARGETS.latency.target, SLO_TARGETS.latency.budget);
  const burnAlerts = evaluateBurnAlerts(burnRates);
  let overall = "MEETING";
  if (availability.status === "NO_DATA" && latency.status === "NO_DATA") overall = "NO_DATA";
  else if (availability.status === "BREACHED" || latency.status === "BREACHED" || burnAlerts.some(alert => alert.firing)) overall = "BREACHED";
  else if (availability.status === "AT_RISK" || latency.status === "AT_RISK") overall = "AT_RISK";
  return {
    schema: SLO_REPORT_SCHEMA,
    window: typeof input.window === "string" && input.window.trim() ? input.window.trim() : SLO_TARGETS.window,
    note: typeof input.note === "string" && input.note.trim() ? input.note.trim() : null,
    totals: {
      requests,
      serverErrors: isNum(totals.serverErrors) ? totals.serverErrors : null,
      slowRequests: isNum(totals.slowRequests) ? totals.slowRequests : null,
    },
    availability,
    latency,
    burnRates,
    burnAlerts,
    overall,
  };
}

/** Queries used in live mode; window is a Prometheus duration such as 30d. */
export function buildPrometheusQueries(window = SLO_TARGETS.window) {
  const w = String(window);
  return [
    { field: "totals.requests", query: `sum(increase(http_requests_total[${w}]))` },
    { field: "totals.serverErrors", query: `sum(increase(http_requests_total{status=~"5.."}[${w}]))` },
    { field: "totals.slowRequests", query: `clamp_min(sum(increase(http_request_duration_ms_count[${w}])) - sum(increase(http_request_duration_ms_bucket{le="3000"}[${w}])), 0)` },
    { field: "burnRates.availability5m", query: "(1 - sli:http_availability:ratio_rate5m) / 0.005" },
    { field: "burnRates.availability1h", query: "(1 - sli:http_availability:ratio_rate1h) / 0.005" },
    { field: "burnRates.availability30m", query: "(1 - sli:http_availability:ratio_rate30m) / 0.005" },
    { field: "burnRates.availability6h", query: "(1 - sli:http_availability:ratio_rate6h) / 0.005" },
    { field: "burnRates.latency5m", query: "(1 - sli:http_latency:ratio_under_3000ms_rate5m) / 0.05" },
  ];
}

/** Extract the first numeric sample from a Prometheus instant-query response. */
export function extractPrometheusValue(response) {
  if (!response || response.status !== "success") return null;
  const data = response.data;
  if (!data || typeof data !== "object") return null;
  if (data.resultType === "scalar" && Array.isArray(data.result)) {
    const value = Number(data.result[1]);
    return Number.isFinite(value) ? value : null;
  }
  const results = Array.isArray(data.result) ? data.result : [];
  if (!results.length) return null;
  const raw = results[0]?.value?.[1];
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

const pct = (value, digits = 3) => (isNum(value) ? `${(value * 100).toFixed(digits)}%` : "n/a");
const pctOrNa = (value) => (isNum(value) ? `${(value * 100).toFixed(1)}%` : "n/a");
const numOrNa = (value, digits = 2) => (isNum(value) ? value.toFixed(digits) : "n/a");
const cell = (text) => String(text).replace(/\|/g, "\\|").replace(/\n/g, " ");

export function renderSloReport(report) {
  const lines = [
    `# ResolveIQ SLO report (${report.window} window)`,
    "",
    "<!-- Generated by `node scripts/slo-report.mjs` from the normalized input; no timestamp is embedded. -->",
    "",
    `Schema: \`${report.schema}\``,
    "",
    `Overall: **${report.overall}**`,
    "",
  ];
  if (report.note) lines.push(`> ${cell(report.note)}`, "");
  lines.push(
    "| SLO | Observed | Target | Error budget | Budget consumed | Budget remaining | Status |",
    "|---|---|---|---|---|---|---|",
    `| Availability (non-5xx) | ${pct(report.availability.observed)} | ${pct(report.availability.target, 1)} | ${pct(report.availability.errorBudget, 1)} | ${pctOrNa(report.availability.budgetConsumed)} | ${pctOrNa(report.availability.budgetRemaining)} | ${report.availability.status} |`,
    `| Latency (<= 3000 ms) | ${pct(report.latency.observed)} | ${pct(report.latency.target, 1)} | ${pct(report.latency.errorBudget, 1)} | ${pctOrNa(report.latency.budgetConsumed)} | ${pctOrNa(report.latency.budgetRemaining)} | ${report.latency.status} |`,
    "",
    `Traffic: ${report.totals.requests === null ? "n/a" : report.totals.requests} requests; ` +
      `${report.totals.serverErrors === null ? "n/a" : report.totals.serverErrors} 5xx; ` +
      `${report.totals.slowRequests === null ? "n/a" : report.totals.slowRequests} over 3000 ms.`,
    "",
    "## Burn rates",
    "",
    "| Signal | Burn rate | Projected alert |",
    "|---|---|---|",
  );
  const burnLabels = [
    ["availability5m", "Availability 5m"],
    ["availability1h", "Availability 1h"],
    ["availability30m", "Availability 30m"],
    ["availability6h", "Availability 6h"],
    ["latency5m", "Latency 5m"],
  ];
  for (const [key, label] of burnLabels) {
    lines.push(`| ${label} | ${numOrNa(report.burnRates[key], 2)}x | - |`);
  }
  lines.push("", "| Alert | Severity | Condition | Projected state |", "|---|---|---|---|");
  for (const alert of report.burnAlerts) {
    lines.push(`| \`${alert.alert}\` | ${alert.severity} | ${cell(alert.rule)} | ${alert.firing ? "FIRING" : "OK"} |`);
  }
  lines.push("");
  return lines.join("\n");
}
