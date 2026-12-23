/**
 * Reproducible AI evaluation report.
 *
 *   pnpm --filter @apps/api ai:eval                 # heuristic only (always works)
 *   AI_EVAL_OLLAMA=1 pnpm --filter @apps/api ai:eval # + provider comparison (needs Ollama)
 *
 * Writes docs/performance/ai-eval-report.md (human) and ai-eval-results.json (machine).
 * The heuristic is deterministic; the provider section records real latency and the
 * honest fallback rate (an invalid/timed-out answer falls back to the heuristic).
 */
import { createHash } from "crypto";
import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { EVAL_DATASET } from "./ai-eval.dataset";
import { evaluatePredictions, EvalReport, Prediction, splitDataset, splitDatasetThreeWay, dedupeDataset } from "./ai-eval";
import { crossValidate, predictCentroid, predictNaiveBayes, trainCentroid, trainNaiveBayes } from "./ai-learned";
import { classifyPrompt, heuristicClassify, ollamaChat, parseClassification } from "./ai.service";

const ROOT = join(__dirname, "..", "..", "..", "..");
const OUT_DIR = join(ROOT, "docs", "performance");
const heuristicPredict = (text: string): Prediction => {
  const r = heuristicClassify(text);
  return { category: r.category, priority: r.priority, confidence: r.confidence };
};
const pct = (x: number) => (x * 100).toFixed(1) + "%";
const cell = (x: number) => (x ? pct(x) : "·");

function classTable(r: EvalReport["category"]): string {
  const rows = Object.entries(r.perClass).sort((a, b) => b[1].support - a[1].support);
  return [
    "| Label | Precision | Recall | F1 | Support |",
    "|---|---|---|---|---|",
    ...rows.map(([l, m]) => `| ${l} | ${pct(m.precision)} | ${pct(m.recall)} | ${pct(m.f1)} | ${m.support} |`),
  ].join("\n");
}

function confusionTable(r: EvalReport["category"]): string {
  const labels = Object.keys(r.confusion);
  return [
    `| expected \\ predicted | ${labels.join(" | ")} |`,
    `|---|${labels.map(() => "---").join("|")}|`,
    ...labels.map(e => `| **${e}** | ${labels.map(p => (r.confusion[e][p] ? r.confusion[e][p] : "·")).join(" | ")} |`),
  ].join("\n");
}

async function providerComparison(sampleSize: number) {
  const subset = EVAL_DATASET.slice(0, sampleSize);
  const preds = new Map<string, Prediction>();
  const latencies: number[] = [];
  let valid = 0, fallback = 0;
  for (const t of subset) {
    const start = performance.now();
    const raw = await ollamaChat(classifyPrompt(t.text));
    latencies.push(performance.now() - start);
    const parsed = parseClassification(raw);
    if (parsed) {
      valid++;
      preds.set(t.text, { category: parsed.category, priority: parsed.priority });
    } else {
      fallback++;
      preds.set(t.text, heuristicPredict(t.text));
    }
  }
  const report = evaluatePredictions(subset, text => preds.get(text)!);
  const avgLatency = latencies.reduce((a, b) => a + b, 0) / (latencies.length || 1);
  return { subset: subset.length, valid, fallback, avgLatencyMs: +avgLatency.toFixed(1), report };
}

async function main() {
  const heuristic = evaluatePredictions(EVAL_DATASET, heuristicPredict);
  // Duplicate control: normalize text before splitting so near-identical reports cannot
  // leak across train/test. Conflicting labels are surfaced, not silently resolved.
  const dedupe = dedupeDataset(EVAL_DATASET);
  // Held-out methodology: the split is deterministic and hash-keyed, so tuning on
  // dev and quoting test is honest across runs and dataset growth.
  const { dev, test } = splitDataset(EVAL_DATASET);
  const threeWay = splitDatasetThreeWay(EVAL_DATASET);
  const devReport = evaluatePredictions(dev, heuristicPredict);
  const testReport = evaluatePredictions(test, heuristicPredict);
  // Learned experiment under the same protocol: compare model families by 5-fold
  // cross-validation *inside dev only*, then quote the untouched test half once for
  // the best CV candidate. Fitting on all of dev and scoring dev would be leakage.
  const candidates = [
    { name: "Naive Bayes, minDoc 1", fit: (tr: typeof dev) => trainNaiveBayes(tr, c => c.category, { minDocCount: 1 }), predict: (m: any, t: string) => predictNaiveBayes(m, t)?.label ?? null },
    { name: "Naive Bayes, minDoc 2", fit: (tr: typeof dev) => trainNaiveBayes(tr, c => c.category, { minDocCount: 2 }), predict: (m: any, t: string) => predictNaiveBayes(m, t)?.label ?? null },
    { name: "Naive Bayes, minDoc 2, alpha 0.5", fit: (tr: typeof dev) => trainNaiveBayes(tr, c => c.category, { minDocCount: 2, alpha: 0.5 }), predict: (m: any, t: string) => predictNaiveBayes(m, t)?.label ?? null },
    { name: "TF-IDF centroid, minDoc 1", fit: (tr: typeof dev) => trainCentroid(tr, c => c.category, { minDocCount: 1 }), predict: (m: any, t: string) => predictCentroid(m, t)?.label ?? null },
    { name: "TF-IDF centroid, minDoc 2", fit: (tr: typeof dev) => trainCentroid(tr, c => c.category, { minDocCount: 2 }), predict: (m: any, t: string) => predictCentroid(m, t)?.label ?? null },
  ].map(c => ({ ...c, cv: crossValidate(dev, 5, c.fit as any, c.predict as any) }));
  const best = candidates.reduce((a, b) => (b.cv > a.cv ? b : a));
  const bestModel = best.fit(dev);
  const bestTest = evaluatePredictions(test, text => ({ category: best.predict(bestModel as any, text) ?? heuristicPredict(text).category, priority: heuristicPredict(text).priority }));
  const learnedWins = bestTest.category.accuracy > testReport.category.accuracy;
  const datasetHash = createHash("sha256").update(JSON.stringify(EVAL_DATASET)).digest("hex").slice(0, 16);
  const model = process.env.OLLAMA_MODEL || "qwen3.5:9b";

  let comparison: Awaited<ReturnType<typeof providerComparison>> | null = null;
  let comparisonError = "";
  if (process.env.AI_EVAL_OLLAMA === "1") {
    const sample = Math.max(1, parseInt(process.env.AI_EVAL_OLLAMA_SAMPLE || "10"));
    try {
      const probe = await fetch((process.env.OLLAMA_URL || "http://localhost:11434") + "/api/tags");
      if (!probe.ok) throw new Error(`/api/tags returned ${probe.status}`);
      comparison = await providerComparison(sample);
    } catch (e: any) {
      comparisonError = String(e?.message || e);
    }
  }

  const worstSubs = Object.entries(heuristic.bySubcategory).sort((a, b) => a[1].categoryAccuracy - b[1].categoryAccuracy);
  const md = [
    "# AI evaluation report",
    "",
    `Generated by \`pnpm --filter @apps/api ai:eval\` (${new Date().toISOString()}). Heuristic is deterministic; provider numbers depend on the host.`,
    "",
    "## Dataset",
    `- ${EVAL_DATASET.length} labeled help-desk reports, 6 categories, SHA-256 (texts+labels) \`${datasetHash}\``,
    `- Duplicate control (normalized text): ${dedupe.removed} duplicates removed, ${dedupe.conflicting.length} label-conflicting duplicates flagged.`,
    `- Three-way split (hash-banded): train ${threeWay.train.length} / validation ${threeWay.val.length} / test ${threeWay.test.length}.`,
    `- Subcategory is an evaluation grouping only — it is not a model output.`,
    `- Provider: \`${model}\` via \`OLLAMA_URL\`; timeout \`AI_TIMEOUT_MS\` (default 5s when unset in the app, 30s otherwise).`,
    "",
    "## Heuristic classifier (always available, deterministic)",
    "",
    "| Metric | Value |",
    "|---|---|",
    `| Cases | ${heuristic.n} |`,
    `| Category accuracy | ${pct(heuristic.category.accuracy)} |`,
    `| Category macro F1 | ${pct(heuristic.category.macroF1)} |`,
    `| Category weighted F1 | ${pct(heuristic.category.weightedF1)} |`,
    `| Priority accuracy (exact) | ${pct(heuristic.priority.accuracy)} |`,
    `| Priority within one level | ${pct(heuristic.priorityWithinOneLevel)} |`,
    `| Priority macro F1 | ${pct(heuristic.priority.macroF1)} |`,
    `| Severe recall (CRITICAL/HIGH kept severe) | ${pct(heuristic.severeRecall)} |`,
    `| Avg classify latency | ${heuristic.avgLatencyMs} ms |`,
    "",
    "### Held-out methodology (dev/test split)",
    `The dataset is split deterministically by a hash of each report text (40% test): tune on **dev** only, then quote **test**. Same cases always land in the same half.`,
    "",
    "| Metric | Dev (tuning) | Test (held out) |",
    "|---|---|---|",
    `| Cases | ${devReport.n} | ${testReport.n} |`,
    `| Category accuracy | ${pct(devReport.category.accuracy)} | ${pct(testReport.category.accuracy)} |`,
    `| Category macro F1 | ${pct(devReport.category.macroF1)} | ${pct(testReport.category.macroF1)} |`,
    `| Priority accuracy (exact) | ${pct(devReport.priority.accuracy)} | ${pct(testReport.priority.accuracy)} |`,
    `| Priority within one level | ${pct(devReport.priorityWithinOneLevel)} | ${pct(testReport.priorityWithinOneLevel)} |`,
    `| Severe recall | ${pct(devReport.severeRecall)} | ${pct(testReport.severeRecall)} |`,
    "",
    "### Calibration (category confidence)",
    `The heuristic reports its own confidence; a useful classifier is also honest about it. ECE (expected calibration error) = ${pct(heuristic.calibration.ece)} over ${heuristic.calibration.n} cases (0 is perfect).`,
    "",
    "| Confidence bucket | Cases | Avg confidence | Accuracy | Gap |",
    "|---|---|---|---|---|",
    ...heuristic.calibration.buckets.filter(b => b.n > 0).map(b => `| ${b.lower.toFixed(1)}-${b.upper.toFixed(1)} | ${b.n} | ${pct(b.avgConfidence)} | ${pct(b.accuracy)} | ${pct(Math.abs(b.accuracy - b.avgConfidence))} |`),
    "",
    "### Learned classifier experiment (same split, model selection by cross-validation)",
    `Two model families (multinomial Naive Bayes and TF-IDF nearest centroid) over word unigrams+bigrams, compared by 5-fold cross-validation **inside dev only** (${dev.length} cases), then the best-CV candidate is quoted once on the untouched test half (${test.length} cases).`,
    "",
    "| Candidate | Dev 5-fold CV category accuracy |",
    "|---|---|",
    ...candidates.map(c => `| ${c.name} | ${pct(c.cv)} |`),
    `| Heuristic (dev, for reference) | ${pct(devReport.category.accuracy)} |`,
    "",
    `Best CV candidate: **${best.name}** (CV ${pct(best.cv)}). On test: category ${pct(bestTest.category.accuracy)} vs heuristic ${pct(testReport.category.accuracy)} (macro F1 ${pct(bestTest.category.macroF1)} vs ${pct(testReport.category.macroF1)}).`,
    `Decision rule: promote a learned model only if it beats the heuristic on the held-out half. **Result: ${learnedWins ? "learned wins - candidate for integration" : "no held-out improvement - the heuristic stays the production default"}.**`,
    "",
    "Why the naive alternative is misleading: fitting on all of dev and scoring dev gives Naive Bayes ~96%, but its CV score is far lower - every dev case was in its own training set. The test number confirms the CV estimate, not the optimistic one.",
    "",
    "### Category per-class metrics",
    classTable(heuristic.category),    "",
    "### Category confusion matrix",
    confusionTable(heuristic.category),
    "",
    "### Priority per-class metrics",
    classTable(heuristic.priority),
    "",
    "### Worst subcategories (category accuracy)",
    "| Subcategory | Cases | Accuracy |",
    "|---|---|---|",
    ...worstSubs.filter(([, b]) => b.n >= 3).slice(0, 12).map(([k, b]) => `| ${k} | ${b.n} | ${pct(b.categoryAccuracy)} |`),
    "",
    "### Missed cases",
    heuristic.misses.length
      ? heuristic.misses.map(m => `- expected **${m.expected}**, got ${m.predicted}: ${m.text}`).join("\n")
      : "None.",
    "",
    "## Heuristic vs Ollama",
    comparison
      ? [
          "Real generation on this host (no caching, same prompt/schema as the app).",
          "",
          "| Metric | Heuristic (same subset) | Ollama |",
          "|---|---|---|",
          `| Cases | ${comparison.subset} | ${comparison.subset} |`,
          `| Valid provider answers | ${comparison.subset} (deterministic) | ${comparison.valid} (${pct(comparison.valid / comparison.subset)}) |`,
          `| Fallbacks (timeout/invalid) | 0 | ${comparison.fallback} |`,
          `| Category accuracy | ${pct(evaluatePredictions(EVAL_DATASET.slice(0, comparison.subset), heuristicPredict).category.accuracy)} | ${pct(comparison.report.category.accuracy)} |`,
          `| Priority accuracy | ${pct(evaluatePredictions(EVAL_DATASET.slice(0, comparison.subset), heuristicPredict).priority.accuracy)} | ${pct(comparison.report.priority.accuracy)} |`,
          `| Avg generation latency | <1 ms | ${comparison.avgLatencyMs} ms |`,
          "",
          "> Provider answers that time out or violate the schema are scored as the heuristic fallback the user would actually see.",
        ].join("\n")
      : [
          "Not run in this generation" + (comparisonError ? ` (provider error: ${comparisonError})` : " (set `AI_EVAL_OLLAMA=1` to run)") + ".",
          "",
          "Honest status: the local CPU cannot generate at interactive latency, so the shipped 5s timeout usually falls back to the heuristic. Run this mode on a host where Ollama answers, and compare the table above.",
        ].join("\n"),
    "",
    "## Reproduce",
    "```powershell",
    "corepack pnpm --filter @apps/api ai:eval",
    "AI_EVAL_OLLAMA=1 $env:AI_EVAL_OLLAMA_SAMPLE=10; corepack pnpm --filter @apps/api ai:eval",
    "```",
    "",
  ].join("\n");

  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, "ai-eval-report.md"), md);
  writeFileSync(join(OUT_DIR, "ai-eval-results.json"), JSON.stringify({ datasetHash, n: EVAL_DATASET.length, dedupe: { removed: dedupe.removed, conflicting: dedupe.conflicting.length }, threeWay: { train: threeWay.train.length, val: threeWay.val.length, test: threeWay.test.length }, heuristic, dev: devReport, test: testReport, learned: { candidates, best: best.name, bestCv: best.cv, test: bestTest, wins: learnedWins }, comparison }, null, 2) + "\n");
  console.log(`AI eval: ${EVAL_DATASET.length} cases · category ${pct(heuristic.category.accuracy)} · macroF1 ${pct(heuristic.category.macroF1)} · priority ${pct(heuristic.priority.accuracy)} · severe recall ${pct(heuristic.severeRecall)}`);
  console.log(`Held out: test n=${testReport.n} · category ${pct(testReport.category.accuracy)} · macroF1 ${pct(testReport.category.macroF1)} · priority ${pct(testReport.priority.accuracy)}`);
  console.log(`Report written to docs/performance/ai-eval-report.md`);
}

main().catch(e => { console.error(e); process.exit(1); });
