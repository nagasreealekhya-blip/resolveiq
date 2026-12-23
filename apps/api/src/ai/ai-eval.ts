import type { EvalCase } from "./ai-eval.dataset";

/**
 * Evaluation engine for the AI classifier (pure: no Nest/Prisma/provider
 * dependency, so the same code runs in Jest and in the report script).
 *
 * It reports what a reviewer actually needs to judge quality:
 *  - per-class precision / recall / F1 (macro and support-weighted),
 *  - a full confusion matrix,
 *  - exact-priority accuracy and severe-priority recall (never miss a
 *    CRITICAL/HIGH as LOW),
 *  - per-subcategory category accuracy (where the misses cluster),
 *  - average latency of the predictor.
 */

export type Prediction = { category: string; priority: string; confidence?: number };
export type ClassMetrics = { precision: number; recall: number; f1: number; support: number };
export type LabelReport = {
  accuracy: number;
  macroF1: number;
  weightedF1: number;
  perClass: Record<string, ClassMetrics>;
  confusion: Record<string, Record<string, number>>;
};
export type CalibrationBucket = { lower: number; upper: number; n: number; avgConfidence: number; accuracy: number };
export type CalibrationReport = {
  /** Number of predictions that carried a confidence value (0 when the predictor has none). */
  n: number;
  /** Expected calibration error: sum over buckets of (n/N) * |accuracy - avg confidence|. */
  ece: number;
  buckets: CalibrationBucket[];
};
export type EvalReport = {
  n: number;
  category: LabelReport;
  priority: LabelReport;
  /** Share of cases whose priority is at most one level off (ordinal metric, fairer for a heuristic). */
  priorityWithinOneLevel: number;
  severeRecall: number;
  bySubcategory: Record<string, { n: number; categoryAccuracy: number }>;
  avgLatencyMs: number;
  /** Category-level calibration of the predictor's own confidence, when it reports one. */
  calibration: CalibrationReport;
  misses: { text: string; expected: string; predicted: string }[];
};

const round = (x: number, d = 4) => +x.toFixed(d);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

function labelReport(pairs: { expected: string; predicted: string }[]): LabelReport {
  const labels = [...new Set(pairs.flatMap(p => [p.expected, p.predicted]))];
  const confusion: Record<string, Record<string, number>> = {};
  for (const e of labels) {
    confusion[e] = {};
    for (const p of labels) confusion[e][p] = 0;
  }
  for (const { expected, predicted } of pairs) confusion[expected][predicted]++;

  const perClass: Record<string, ClassMetrics> = {};
  for (const label of labels) {
    const tp = confusion[label][label];
    const predicted = labels.reduce((s, e) => s + confusion[e][label], 0);
    const support = labels.reduce((s, p) => s + confusion[label][p], 0);
    const precision = predicted ? tp / predicted : 0;
    const recall = support ? tp / support : 0;
    perClass[label] = { precision: round(precision), recall: round(recall), f1: round(precision + recall ? (2 * precision * recall) / (precision + recall) : 0), support };
  }
  const scored = labels.filter(l => perClass[l].support > 0);
  const total = scored.reduce((s, l) => s + perClass[l].support, 0);
  return {
    accuracy: round(pairs.filter(p => p.expected === p.predicted).length / (pairs.length || 1)),
    macroF1: round(mean(scored.map(l => perClass[l].f1))),
    weightedF1: round(total ? scored.reduce((s, l) => s + perClass[l].f1 * perClass[l].support, 0) / total : 0),
    perClass,
    confusion,
  };
}

/**
 * Reliability of the predictor's own confidence for the category decision.
 * Buckets are equal-width over [0, 1]; a well-calibrated predictor has accuracy
 * close to its average confidence in every bucket. ECE is the weighted gap.
 */
export function calibrationReport(samples: { confidence: number; correct: boolean }[], bucketCount = 10): CalibrationReport {
  if (!samples.length) return { n: 0, ece: 0, buckets: [] };
  const buckets: CalibrationBucket[] = Array.from({ length: bucketCount }, (_, i) => ({ lower: i / bucketCount, upper: (i + 1) / bucketCount, n: 0, avgConfidence: 0, accuracy: 0 }));
  const confSum = new Array(bucketCount).fill(0);
  const hitSum = new Array(bucketCount).fill(0);
  for (const s of samples) {
    const conf = Math.min(1, Math.max(0, s.confidence));
    // The top bucket is closed so confidence 1 lands in it.
    const idx = Math.min(bucketCount - 1, Math.floor(conf * bucketCount));
    buckets[idx].n++;
    confSum[idx] += conf;
    hitSum[idx] += s.correct ? 1 : 0;
  }
  let ece = 0;
  for (let i = 0; i < bucketCount; i++) {
    if (!buckets[i].n) { buckets[i].avgConfidence = 0; buckets[i].accuracy = 0; continue; }
    buckets[i].avgConfidence = round(confSum[i] / buckets[i].n);
    buckets[i].accuracy = round(hitSum[i] / buckets[i].n);
    ece += (buckets[i].n / samples.length) * Math.abs(buckets[i].accuracy - buckets[i].avgConfidence);
  }
  return { n: samples.length, ece: round(ece), buckets };
}

export function evaluatePredictions(dataset: EvalCase[], predict: (text: string) => Prediction): EvalReport {
  const catPairs: { expected: string; predicted: string }[] = [];
  const prioPairs: { expected: string; predicted: string }[] = [];
  const bySub: Record<string, { n: number; hit: number }> = {};
  const misses: EvalReport["misses"] = [];
  const calibSamples: { confidence: number; correct: boolean }[] = [];
  let severe = 0, severeHit = 0, adjacent = 0;
  const LEVELS = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
  let elapsed = 0;

  for (const t of dataset) {
    const start = performance.now();
    const p = predict(t.text);
    elapsed += performance.now() - start;

    catPairs.push({ expected: t.category, predicted: p.category });
    if (typeof p.confidence === "number") calibSamples.push({ confidence: p.confidence, correct: p.category === t.category });
    prioPairs.push({ expected: t.priority, predicted: p.priority });
    if (Math.abs(LEVELS.indexOf(t.priority) - LEVELS.indexOf(p.priority)) <= 1) adjacent++;
    if (t.priority === "CRITICAL" || t.priority === "HIGH") {
      severe++;
      if (p.priority === "CRITICAL" || p.priority === "HIGH") severeHit++;
    }
    if (t.subcategory) {
      const b = (bySub[t.subcategory] ??= { n: 0, hit: 0 });
      b.n++;
      if (p.category === t.category) b.hit++;
    }
    if (p.category !== t.category) misses.push({ text: t.text, expected: t.category, predicted: p.category });
  }

  return {
    n: dataset.length,
    category: labelReport(catPairs),
    priority: labelReport(prioPairs),
    priorityWithinOneLevel: round(adjacent / (prioPairs.length || 1)),
    severeRecall: round(severe ? severeHit / severe : 1),
    bySubcategory: Object.fromEntries(Object.entries(bySub).sort(([a], [b]) => a.localeCompare(b)).map(([k, b]) => [k, { n: b.n, categoryAccuracy: round(b.hit / b.n) }])),
    avgLatencyMs: round(elapsed / (dataset.length || 1), 3),
    calibration: calibrationReport(calibSamples),
    misses,
  };
}

/** Stable 32-bit FNV-1a hash: deterministic across runs, platforms and dataset order. */
function stableHash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/**
 * Deterministic dev/test split keyed by a hash of the case text, so a case always
 * lands in the same half regardless of dataset order or later additions.
 * Methodology: tune the heuristic on `dev` only, then report the untouched `test`
 * half — otherwise measured quality is just training on the exam.
 */
export function splitDataset(dataset: EvalCase[], testRatio = 0.4): { dev: EvalCase[]; test: EvalCase[] } {
  const cutoff = Math.round(Math.min(0.9, Math.max(0.1, testRatio)) * 100);
  const dev: EvalCase[] = [], test: EvalCase[] = [];
  for (const c of dataset) (stableHash(c.text) % 100 < cutoff ? test : dev).push(c);
  return { dev, test };
}

/**
 * Three-way train/validation/test split (hash-banded, deterministic): test is the
 * untouched final exam, val is for model/threshold selection, train is for fitting.
 * `splitDataset` remains the two-way dev/test view for existing callers.
 */
export function splitDatasetThreeWay(dataset: EvalCase[], testRatio = 0.4, valRatio = 0.25): { train: EvalCase[]; val: EvalCase[]; test: EvalCase[] } {
  const testCut = Math.round(Math.min(0.9, Math.max(0.1, testRatio)) * 100);
  const valCut = testCut + Math.round(Math.min(0.9, Math.max(0.1, valRatio)) * (100 - testCut));
  const train: EvalCase[] = [], val: EvalCase[] = [], test: EvalCase[] = [];
  for (const c of dataset) {
    const h = stableHash(c.text) % 100;
    (h < testCut ? test : h < valCut ? val : train).push(c);
  }
  return { train, val, test };
}

/** Case-insensitive, punctuation-insensitive key used for duplicate detection. */
export function normalizeCaseText(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * Duplicate control for the evaluation set: keeps the first case per normalized text
 * and reports how many were dropped. Cases that share a text but disagree on a label
 * are returned as `conflicting` so a human can fix the label noise instead of silently
 * keeping whichever came first.
 */
export function dedupeDataset(dataset: EvalCase[]): { dataset: EvalCase[]; removed: number; conflicting: EvalCase[] } {
  const seen = new Map<string, EvalCase>();
  const conflicting: EvalCase[] = [];
  for (const c of dataset) {
    const key = normalizeCaseText(c.text);
    const prev = seen.get(key);
    if (!prev) { seen.set(key, c); continue; }
    if (prev.category !== c.category || prev.priority !== c.priority) conflicting.push(c);
  }
  const unique = [...seen.values()];
  return { dataset: unique, removed: dataset.length - unique.length, conflicting };
}
