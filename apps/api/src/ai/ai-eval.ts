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

export type Prediction = { category: string; priority: string };
export type ClassMetrics = { precision: number; recall: number; f1: number; support: number };
export type LabelReport = {
  accuracy: number;
  macroF1: number;
  weightedF1: number;
  perClass: Record<string, ClassMetrics>;
  confusion: Record<string, Record<string, number>>;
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

export function evaluatePredictions(dataset: EvalCase[], predict: (text: string) => Prediction): EvalReport {
  const catPairs: { expected: string; predicted: string }[] = [];
  const prioPairs: { expected: string; predicted: string }[] = [];
  const bySub: Record<string, { n: number; hit: number }> = {};
  const misses: EvalReport["misses"] = [];
  let severe = 0, severeHit = 0, adjacent = 0;
  const LEVELS = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
  let elapsed = 0;

  for (const t of dataset) {
    const start = performance.now();
    const p = predict(t.text);
    elapsed += performance.now() - start;

    catPairs.push({ expected: t.category, predicted: p.category });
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
