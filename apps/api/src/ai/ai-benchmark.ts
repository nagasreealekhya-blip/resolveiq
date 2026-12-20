import type { EvalReport } from "./ai-eval";

/**
 * Pure helpers for the AI benchmark harness (no Nest/Prisma/network), so the
 * aggregation, ranking and report rendering are unit-testable and the numbers
 * are reproducible.
 *
 * The harness answers one question: which classifier should ship? It compares
 * the deterministic heuristic baseline against each locally available Ollama
 * model on the SAME labeled subset, recording accuracy, macro F1, latency
 * percentiles and model memory - and scores a timeout/schema-invalid answer as
 * the heuristic fallback the user would actually see.
 */

export type LatencySummary = { avg: number; p50: number; p95: number; max: number };

export type ModelBenchmark = {
  model: string;
  /** Model was listed by the provider (`/api/tags`). */
  available: boolean;
  /** Resident memory reported by the provider (`/api/ps`), megabytes. */
  memoryMb: number | null;
  cases: number;
  valid: number;
  fallback: number;
  latency: LatencySummary;
  categoryAccuracy: number;
  categoryMacroF1: number;
  priorityAccuracy: number;
  priorityWithinOneLevel: number;
  severeRecall: number;
};

const round = (x: number, d = 4) => +x.toFixed(d);

/** Nearest-rank percentile over an unsorted sample. Empty input -> 0. */
export function percentile(xs: number[], p: number): number {
  if (!xs.length) return 0;
  const sorted = [...xs].sort((a, b) => a - b);
  const clamped = Math.min(100, Math.max(0, p));
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((clamped / 100) * sorted.length) - 1));
  return sorted[idx];
}

export function summarizeLatency(xs: number[]): LatencySummary {
  if (!xs.length) return { avg: 0, p50: 0, p95: 0, max: 0 };
  const sum = xs.reduce((a, b) => a + b, 0);
  return {
    avg: round(sum / xs.length, 1),
    p50: round(percentile(xs, 50), 1),
    p95: round(percentile(xs, 95), 1),
    max: round(Math.max(...xs), 1),
  };
}

export function fromReport(model: string, report: EvalReport, stats: {
  available: boolean; memoryMb: number | null; valid: number; fallback: number; latency: LatencySummary;
}): ModelBenchmark {
  return {
    model,
    available: stats.available,
    memoryMb: stats.memoryMb,
    cases: report.n,
    valid: stats.valid,
    fallback: stats.fallback,
    latency: stats.latency,
    categoryAccuracy: report.category.accuracy,
    categoryMacroF1: report.category.macroF1,
    priorityAccuracy: report.priority.accuracy,
    priorityWithinOneLevel: report.priorityWithinOneLevel,
    severeRecall: report.severeRecall,
  };
}

/**
 * Minimum share of cases that must get a schema-valid model answer before the
 * model's metrics count as model quality. Below this, most of the score is the
 * heuristic fallback, so ranking it as "best" would be misleading.
 */
export const MIN_VALID_RATE = 0.5;

/** Available AND answering often enough for its metrics to mean anything. */
export function isUsable(m: ModelBenchmark): boolean {
  return m.available && m.cases > 0 && m.valid / m.cases >= MIN_VALID_RATE;
}

/**
 * Order for the decision: usable models first (a model that mostly fell back to
 * the heuristic is not evidence of model quality), then best category macro F1,
 * then lower p95 latency, then lower memory. Unavailable models always sort last.
 */
export function rankModels(models: ModelBenchmark[]): ModelBenchmark[] {
  return [...models].sort((a, b) => {
    if (a.available !== b.available) return a.available ? -1 : 1;
    const aUsable = isUsable(a), bUsable = isUsable(b);
    if (aUsable !== bUsable) return aUsable ? -1 : 1;
    if (b.categoryMacroF1 !== a.categoryMacroF1) return b.categoryMacroF1 - a.categoryMacroF1;
    if (a.latency.p95 !== b.latency.p95) return a.latency.p95 - b.latency.p95;
    return (a.memoryMb ?? Infinity) - (b.memoryMb ?? Infinity);
  });
}

const pct = (x: number) => (x * 100).toFixed(1) + "%";
const num = (x: number | null) => (x === null ? "·" : Math.round(x) + " MB");

/** Human-readable comparison table. The heuristic baseline is a row too. */
export function benchmarkTable(rows: ModelBenchmark[]): string {
  const metric = (r: ModelBenchmark, f: (r: ModelBenchmark) => string) => (r.available ? f(r) : "·");
  return [
    "| Classifier | Memory | Valid | Fallback | Category acc | Macro F1 | Priority acc | Within 1 level | Severe recall | p50 | p95 | Max |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|",
    ...rows.map(r =>
      `| ${r.model} | ${num(r.memoryMb)} | ${r.available ? `${r.valid}/${r.cases}` : "not installed"} | ${metric(r, x => String(x.fallback))} | ${metric(r, x => pct(x.categoryAccuracy))} | ${metric(r, x => pct(x.categoryMacroF1))} | ${metric(r, x => pct(x.priorityAccuracy))} | ${metric(r, x => pct(x.priorityWithinOneLevel))} | ${metric(r, x => pct(x.severeRecall))} | ${metric(r, x => x.latency.p50 + " ms")} | ${metric(r, x => x.latency.p95 + " ms")} | ${metric(r, x => x.latency.max + " ms")} |`),
  ].join("\n");
}
