import { evaluatePredictions } from "./ai-eval";
import { EvalCase } from "./ai-eval.dataset";
import { benchmarkTable, fromReport, isUsable, MIN_VALID_RATE, ModelBenchmark, percentile, rankModels, summarizeLatency } from "./ai-benchmark";

/**
 * The benchmark harness decides which classifier ships, so its math and its
 * ordering rule are pinned here. The provider-dependent run lives in
 * ai-benchmark.cli.ts (needs Ollama); these tests are deterministic.
 */
const cases: EvalCase[] = [
  { text: "vpn drops", category: "Network", priority: "HIGH" },
  { text: "printer jam", category: "Hardware", priority: "MEDIUM" },
  { text: "password reset", category: "Access", priority: "LOW" },
  { text: "phishing email", category: "Security", priority: "CRITICAL" },
];
const report = evaluatePredictions(cases, text => (text === "vpn drops" ? { category: "Network", priority: "HIGH" } : { category: "Software", priority: "LOW" }));

const row = (over: Partial<ModelBenchmark>): ModelBenchmark => ({
  model: "m", available: true, memoryMb: 100, cases: 10, valid: 10, fallback: 0,
  latency: { avg: 1, p50: 1, p95: 1, max: 1 },
  categoryAccuracy: 0.5, categoryMacroF1: 0.5, priorityAccuracy: 0.5, priorityWithinOneLevel: 0.5, severeRecall: 0.5,
  ...over,
});

describe("percentile (nearest rank)", () => {
  it("handles the empty and single-case edge", () => {
    expect(percentile([], 95)).toBe(0);
    expect(percentile([7], 50)).toBe(7);
    expect(percentile([7], 99)).toBe(7);
  });
  it("sorts the input and picks the nearest rank", () => {
    expect(percentile([5, 1, 4, 2, 3], 50)).toBe(3);
    expect(percentile([5, 1, 4, 2, 3], 95)).toBe(5);
    expect(percentile([5, 1, 4, 2, 3], 0)).toBe(1);
  });
  it("clamps out-of-range percentiles instead of indexing past the array", () => {
    expect(percentile([1, 2], -10)).toBe(1);
    expect(percentile([1, 2], 150)).toBe(2);
  });
});

describe("summarizeLatency", () => {
  it("returns zeros for no samples", () => {
    expect(summarizeLatency([])).toEqual({ avg: 0, p50: 0, p95: 0, max: 0 });
  });
  it("computes avg, p50, p95 and max", () => {
    const s = summarizeLatency([100, 200, 300, 400]);
    expect(s).toEqual({ avg: 250, p50: 200, p95: 400, max: 400 });
  });
});

describe("fromReport", () => {
  it("copies quality metrics from the eval report and stats from the run", () => {
    const b = fromReport("m", report, { available: true, memoryMb: 512, valid: 3, fallback: 1, latency: { avg: 10, p50: 10, p95: 20, max: 21 } });
    expect(b.cases).toBe(4);
    expect(b.categoryAccuracy).toBe(report.category.accuracy);
    expect(b.categoryMacroF1).toBe(report.category.macroF1);
    expect(b.priorityWithinOneLevel).toBe(report.priorityWithinOneLevel);
    expect(b.severeRecall).toBe(report.severeRecall);
    expect(b.valid).toBe(3);
    expect(b.fallback).toBe(1);
    expect(b.memoryMb).toBe(512);
  });
});

describe("rankModels", () => {
  it("orders by macro F1, then p95, then memory", () => {
    const ranked = rankModels([
      row({ model: "slow-accurate", categoryMacroF1: 0.7, latency: { avg: 0, p50: 0, p95: 900, max: 0 } }),
      row({ model: "fast-accurate", categoryMacroF1: 0.7, latency: { avg: 0, p50: 0, p95: 300, max: 0 } }),
      row({ model: "less-accurate", categoryMacroF1: 0.6, latency: { avg: 0, p50: 0, p95: 100, max: 0 } }),
    ]);
    expect(ranked.map(r => r.model)).toEqual(["fast-accurate", "slow-accurate", "less-accurate"]);
  });
  it("breaks an exact tie on lower memory", () => {
    const ranked = rankModels([row({ model: "heavy", memoryMb: 900 }), row({ model: "light", memoryMb: 200 })]);
    expect(ranked[0].model).toBe("light");
  });
  it("always sorts unavailable models last, even if their metrics look better", () => {
    const ranked = rankModels([row({ model: "missing", available: false, categoryMacroF1: 1 }), row({ model: "present", categoryMacroF1: 0.1 })]);
    expect(ranked.map(r => r.model)).toEqual(["present", "missing"]);
  });
  it("treats a model with zero valid answers as unusable regardless of its scored metrics", () => {
    const ranked = rankModels([
      row({ model: "always-fallback", valid: 0, fallback: 10, categoryMacroF1: 1 }),
      row({ model: "real-answers", valid: 6, fallback: 4, categoryMacroF1: 0.6 }),
    ]);
    expect(ranked.map(r => r.model)).toEqual(["real-answers", "always-fallback"]);
  });
  it("does not rank a mostly-fallback model first just because the fallback scored well", () => {
    // 1/12 valid answers with a perfect score is the heuristic's score, not the model's.
    const ranked = rankModels([
      row({ model: "barely-answering", cases: 12, valid: 1, fallback: 11, categoryMacroF1: 1 }),
      row({ model: "mostly-answering", cases: 12, valid: 7, fallback: 5, categoryMacroF1: 0.7 }),
    ]);
    expect(ranked.map(r => r.model)).toEqual(["mostly-answering", "barely-answering"]);
  });
  it("requires the minimum valid rate to call a model usable", () => {
    expect(isUsable(row({ cases: 10, valid: Math.ceil(10 * MIN_VALID_RATE) }))).toBe(true);
    expect(isUsable(row({ cases: 10, valid: Math.ceil(10 * MIN_VALID_RATE) - 1 }))).toBe(false);
    expect(isUsable(row({ available: false, cases: 10, valid: 10 }))).toBe(false);
    expect(isUsable(row({ cases: 0, valid: 0 }))).toBe(false);
  });
  it("does not mutate its input", () => {
    const input = [row({ model: "b", categoryMacroF1: 0.1 }), row({ model: "a", categoryMacroF1: 0.9 })];
    rankModels(input);
    expect(input.map(r => r.model)).toEqual(["b", "a"]);
  });
});

describe("benchmarkTable", () => {
  it("renders one row per classifier with fallback counts and a placeholder for unknown memory", () => {
    const md = benchmarkTable([row({ model: "heuristic", memoryMb: null, fallback: 2 }), row({ model: "qwen", categoryMacroF1: 0.65 })]);
    const lines = md.split("\n");
    expect(lines[0]).toContain("Macro F1");
    expect(lines).toHaveLength(4); // header + separator + 2 rows
    expect(lines[2]).toContain("heuristic");
    expect(lines[2]).toContain("| · |");
    expect(lines[2]).toContain("2");
    expect(lines[3]).toContain("qwen");
    expect(lines[3]).toContain("65.0%");
  });
  it("renders unavailable models as not installed instead of fake 0% metrics", () => {
    const md = benchmarkTable([row({ model: "qwen", available: false, severeRecall: 1 })]);
    expect(md).toContain("not installed");
    expect(md).not.toContain("100.0%");
  });
});
