/**
 * Reproducible AI benchmark harness: heuristic vs locally available Ollama models.
 *
 *   pnpm --filter @apps/api ai:bench
 *   AI_BENCH_MODELS=qwen2.5:0.5b,qwen2.5:3b AI_BENCH_SAMPLE=40 pnpm --filter @apps/api ai:bench
 *
 * Runs every classifier on the SAME deterministic held-out subset (the test half
 * of the hash split, so the heuristic is not scored on cases it was tuned on),
 * drives the exact shipped provider path (ollamaChat/parseClassification), and
 * records category accuracy, macro F1, priority metrics, latency percentiles and
 * resident model memory. A timeout or schema-invalid answer is scored as the
 * heuristic fallback the user would actually see.
 *
 * Writes docs/performance/ai-benchmark-report.md (human) and
 * ai-benchmark-results.json (machine). No model installed -> the report says so
 * and still records the heuristic baseline; nothing is invented.
 */
import { createHash } from "crypto";
import { mkdirSync, writeFileSync } from "fs";
import { cpus, totalmem } from "os";
import { join } from "path";
import { benchmarkTable, fromReport, isUsable, MIN_VALID_RATE, ModelBenchmark, rankModels, summarizeLatency } from "./ai-benchmark";
import { EvalCase, EVAL_DATASET } from "./ai-eval.dataset";
import { evaluatePredictions, Prediction, splitDataset } from "./ai-eval";
import { classifyPrompt, heuristicClassify, ollamaChat, parseClassification } from "./ai.service";

const ROOT = join(__dirname, "..", "..", "..", "..");
const OUT_DIR = join(ROOT, "docs", "performance");
const DEFAULT_MODELS = ["qwen2.5:0.5b", "qwen2.5:1.5b", "qwen2.5:3b", "llama3.2:1b"];
/** Product target for interactive use; the benchmark reports whether p95 meets it. */
const INTERACTIVE_BUDGET_MS = 5000;

const ollamaUrl = () => process.env.OLLAMA_URL || "http://localhost:11434";
const heuristicPredict = (text: string): Prediction => {
  const r = heuristicClassify(text);
  return { category: r.category, priority: r.priority };
};

async function json(url: string, init?: RequestInit): Promise<any | null> {
  try {
    const r = await fetch(url, init);
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

async function installedModels(): Promise<Set<string>> {
  const tags = await json(ollamaUrl() + "/api/tags");
  return new Set<string>((tags?.models ?? []).map((m: any) => String(m.name)));
}

async function residentMemoryMb(model: string): Promise<number | null> {
  const ps = await json(ollamaUrl() + "/api/ps");
  const models: any[] = ps?.models ?? [];
  const hit = models.find(m => String(m.name) === model) ?? models.find(m => String(m.name).startsWith(model));
  const bytes = hit?.size_vram || hit?.size;
  return bytes ? Math.round(bytes / (1024 * 1024)) : null;
}

/** Free the model after measuring it so the next model's memory is not confounded. */
async function unload(model: string): Promise<void> {
  await json(ollamaUrl() + "/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, keep_alive: 0 }),
  });
}

async function benchmarkModel(model: string, cases: EvalCase[], timeoutMs: number): Promise<ModelBenchmark> {
  // Drive the shipped code path: ollamaChat reads these at call time.
  process.env.OLLAMA_MODEL = model;
  process.env.AI_TIMEOUT_MS = String(timeoutMs);
  // Warm-up loads weights and compiles the graph; not counted in latency.
  await ollamaChat(classifyPrompt(cases[0].text));

  const queue = new Map<string, Prediction[]>();
  const latencies: number[] = [];
  let valid = 0, fallback = 0;
  for (const c of cases) {
    const start = performance.now();
    const raw = await ollamaChat(classifyPrompt(c.text));
    latencies.push(performance.now() - start);
    const parsed = parseClassification(raw);
    let p: Prediction;
    if (parsed) {
      valid++;
      p = { category: parsed.category, priority: parsed.priority };
    } else {
      fallback++;
      p = heuristicPredict(c.text);
    }
    const q = queue.get(c.text) ?? [];
    q.push(p);
    queue.set(c.text, q);
  }
  const report = evaluatePredictions(cases, text => queue.get(text)!.shift()!);
  const memoryMb = await residentMemoryMb(model);
  await unload(model);
  return fromReport(model, report, { available: true, memoryMb, valid, fallback, latency: summarizeLatency(latencies) });
}

function baseline(cases: EvalCase[]): ModelBenchmark {
  const report = evaluatePredictions(cases, heuristicPredict);
  return fromReport("heuristic (shipped fallback)", report, {
    available: true, memoryMb: null, valid: cases.length, fallback: 0,
    latency: summarizeLatency([report.avgLatencyMs]),
  });
}

async function main(): Promise<void> {
  const requested = (process.env.AI_BENCH_MODELS || DEFAULT_MODELS.join(",")).split(",").map(s => s.trim()).filter(Boolean);
  const testHalf = splitDataset(EVAL_DATASET).test;
  const sample = Math.max(1, parseInt(process.env.AI_BENCH_SAMPLE || "30"));
  const cases = testHalf.slice(0, Math.min(sample, testHalf.length));
  // The benchmark wants real generation quality, so it may wait longer than the
  // 5s interactive cut; the report separately states whether p95 fits the budget.
  const timeoutMs = Math.max(1000, parseInt(process.env.AI_BENCH_TIMEOUT_MS || "120000"));
  const datasetHash = createHash("sha256").update(JSON.stringify(EVAL_DATASET)).digest("hex").slice(0, 16);
  const hardware = `${cpus()[0]?.model ?? "unknown CPU"} · ${Math.round(totalmem() / 1024 / 1024 / 1024)} GB RAM · ${process.platform}`;
  const version = (await json(ollamaUrl() + "/api/version"))?.version ?? "unreachable";

  const installed = await installedModels();
  const results: ModelBenchmark[] = [];
  for (const model of requested) {
    if (!installed.has(model)) {
      results.push(fromReport(model, evaluatePredictions([], heuristicPredict), {
        available: false, memoryMb: null, valid: 0, fallback: 0, latency: summarizeLatency([]),
      }));
      continue;
    }
    console.log(`Benchmarking ${model} on ${cases.length} cases (timeout ${timeoutMs} ms)…`);
    results.push(await benchmarkModel(model, cases, timeoutMs));
  }

  const heuristic = baseline(cases);
  const ranked = rankModels(results);
  // A model that mostly falls back is scored as the fallback, so its metrics are
  // not model quality - never call it "best".
  const best = ranked.find(isUsable) ?? null;
  const unusable = ranked.filter(r => r.available && !isUsable(r));
  const meetsBudget = best ? best.latency.p95 > 0 && best.latency.p95 <= INTERACTIVE_BUDGET_MS : false;
  const unusableNote = unusable.length
    ? `- Not usable: ${unusable.map(r => `${r.model} (${r.valid}/${r.cases} valid)`).join(", ")} - under ${MIN_VALID_RATE * 100}% schema-valid answers, so their metrics are mostly the heuristic fallback, not model quality.`
    : "";

  const md = [
    "# AI benchmark report",
    "",
    `Generated by \`pnpm --filter @apps/api ai:bench\` (${new Date().toISOString()}).`,
    "",
    "## Setup",
    `- Dataset: ${EVAL_DATASET.length} labeled cases, SHA-256 \`${datasetHash}\`; benchmarked subset = ${cases.length} cases from the deterministic **held-out test half** (same cases for every classifier).`,
    `- Hardware: ${hardware}.`,
    `- Ollama: version \`${version}\` at \`${ollamaUrl()}\`; per-call timeout \`${timeoutMs} ms\` (benchmark), interactive budget **${INTERACTIVE_BUDGET_MS} ms**.`,
    "- Invalid or timed-out provider answers are scored as the heuristic fallback the user would actually see.",
    "",
    "## Results",
    "",
    benchmarkTable([heuristic, ...ranked]),
    "",
    "## Decision",
    best
      ? [
          `- Best usable model: **${best.model}** (category macro F1 ${(best.categoryMacroF1 * 100).toFixed(1)}%, p95 ${best.latency.p95} ms, ${best.memoryMb ?? "?"} MB, ${best.valid}/${best.cases} valid).`,
          `- Interactive budget (${INTERACTIVE_BUDGET_MS} ms p95): **${meetsBudget ? "MET" : "NOT MET"}**${meetsBudget ? "" : " - the 5s timeout keeps falling back to the heuristic for interactive use on this host"}.`,
          `- Heuristic baseline on the same subset: category accuracy ${(heuristic.categoryAccuracy * 100).toFixed(1)}%, macro F1 ${(heuristic.categoryMacroF1 * 100).toFixed(1)}%, priority accuracy ${(heuristic.priorityAccuracy * 100).toFixed(1)}%.`,
          `- Selection rule: usable models first, then highest macro F1, then lower p95, then lower memory.${best.categoryMacroF1 <= heuristic.categoryMacroF1 ? " No model beat the heuristic on macro F1 in this run - do not switch on accuracy grounds." : ""}`,
          unusableNote,
        ].filter(Boolean).join("\n")
      : unusable.length
        ? [
            unusableNote,
            "- No model produced schema-valid answers often enough to be usable; the heuristic remains the interactive path. Improve the prompt or try a different model family before re-running.",
          ].join("\n")
        : "- No requested model is installed; only the heuristic baseline was measured. Pull a small model (e.g. `ollama pull qwen2.5:0.5b`) and re-run.",
    "",
    "## Reproduce",
    "```powershell",
    "corepack pnpm --filter @apps/api ai:bench",
    "$env:AI_BENCH_MODELS='qwen2.5:0.5b,qwen2.5:3b'; $env:AI_BENCH_SAMPLE='40'; corepack pnpm --filter @apps/api ai:bench",
    "```",
    "",
    "> Single host, small sample: this is a comparison for choosing a classifier, not a capacity or quality guarantee.",
    "",
  ].join("\n");

  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, "ai-benchmark-report.md"), md);
  writeFileSync(join(OUT_DIR, "ai-benchmark-results.json"), JSON.stringify({
    generatedAt: new Date().toISOString(), datasetHash, subset: cases.length, timeoutMs, interactiveBudgetMs: INTERACTIVE_BUDGET_MS,
    hardware, ollamaVersion: version, heuristic, models: ranked,
  }, null, 2) + "\n");

  console.log(`AI benchmark: ${cases.length} held-out cases · heuristic macroF1 ${(heuristic.categoryMacroF1 * 100).toFixed(1)}%` +
    (best ? ` · best model ${best.model} macroF1 ${(best.categoryMacroF1 * 100).toFixed(1)}% p95 ${best.latency.p95} ms` : " · no model installed"));
  console.log("Report written to docs/performance/ai-benchmark-report.md");
}

main().catch(e => { console.error(e); process.exit(1); });
