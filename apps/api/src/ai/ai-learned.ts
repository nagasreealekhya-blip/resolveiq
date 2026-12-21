/**
 * Small learned classifier for incident triage (pure: no Nest/Prisma/provider).
 *
 * Why this exists: the shipped heuristic is a hand-written rule table. This module
 * is the honest experiment the AI roadmap asked for - train a real model on the
 * dev half of the 304-case set, evaluate on the untouched test half, and keep it
 * only if it beats the heuristic there. It is deliberately tiny (multinomial Naive
 * Bayes over word unigrams+bigrams): a 300-case dataset cannot support anything
 * bigger without overfitting, and the report shows exactly that trade-off.
 *
 * The heuristic always remains the fallback: a learned prediction is used only
 * when the model's confidence clears a threshold tuned on dev.
 */
import type { EvalCase } from "./ai-eval.dataset";

const NORMALIZE = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\bwi fi\b/g, "wifi").replace(/\be mail\b/g, "email").trim();

// Only true function words are dropped; domain-modest words ("cannot", "fails") carry signal.
const STOP = new Set(["the", "a", "an", "is", "are", "was", "were", "to", "of", "in", "on", "for", "and", "or", "with", "at", "it", "its", "this", "that", "my", "our", "your", "from", "by", "be", "been", "has", "have", "had", "but", "as", "i", "we", "you", "they", "he", "she", "when", "after", "every", "into", "than", "then", "there", "here"]);

/** Word tokens plus adjacent bigrams - bigrams are what distinguish "disk full" from "full disk". */
export function tokenize(text: string): string[] {
  const words = NORMALIZE(text).split(" ").filter(w => w.length >= 2 && !STOP.has(w));
  const out = [...words];
  for (let i = 1; i < words.length; i++) out.push(`${words[i - 1]}_${words[i]}`);
  return out;
}

export type NbModel = {
  labels: string[];
  /** Feature -> document frequency in training (kept only when >= minDocCount). */
  vocab: Record<string, number>;
  /** label -> feature -> token count. */
  counts: Record<string, Record<string, number>>;
  /** label -> total token count. */
  totals: Record<string, number>;
  /** label -> log prior. */
  logPriors: Record<string, number>;
  alpha: number;
};

export type NbPrediction = { label: string; confidence: number; scores: Record<string, number> };

/**
 * Multinomial Naive Bayes with Laplace smoothing.
 * `minDocCount` prunes hapax features, which is the main defense against a
 * 186-case training set memorising one-off words.
 */
export function trainNaiveBayes(cases: EvalCase[], labelOf: (c: EvalCase) => string, opts: { alpha?: number; minDocCount?: number } = {}): NbModel {
  const alpha = opts.alpha ?? 1;
  const minDocCount = opts.minDocCount ?? 2;
  const docFreq: Record<string, number> = {};
  const docs = cases.map(c => ({ label: labelOf(c), tokens: tokenize(c.text) }));
  for (const d of docs) for (const t of new Set(d.tokens)) docFreq[t] = (docFreq[t] ?? 0) + 1;
  const vocab: Record<string, number> = {};
  for (const [t, n] of Object.entries(docFreq)) if (n >= minDocCount) vocab[t] = n;

  const labels = [...new Set(docs.map(d => d.label))].sort();
  const counts: Record<string, Record<string, number>> = {};
  const totals: Record<string, number> = {};
  const docCounts: Record<string, number> = {};
  for (const l of labels) { counts[l] = {}; totals[l] = 0; docCounts[l] = 0; }
  for (const d of docs) {
    docCounts[d.label]++;
    for (const t of d.tokens) {
      if (!(t in vocab)) continue;
      counts[d.label][t] = (counts[d.label][t] ?? 0) + 1;
      totals[d.label]++;
    }
  }
  const logPriors: Record<string, number> = {};
  for (const l of labels) logPriors[l] = Math.log((docCounts[l] + alpha) / (docs.length + alpha * labels.length));
  return { labels, vocab, counts, totals, logPriors, alpha };
}

/** Log-space scoring + softmax confidence; unknown tokens are simply ignored (smoothing covers them). */
export function predictNaiveBayes(model: NbModel, text: string): NbPrediction | null {
  if (!model.labels.length) return null;
  const V = Object.keys(model.vocab).length;
  const tokens = tokenize(text).filter(t => t in model.vocab);
  const logScores: Record<string, number> = {};
  for (const l of model.labels) {
    let s = model.logPriors[l];
    for (const t of tokens) s += Math.log(((model.counts[l][t] ?? 0) + model.alpha) / (model.totals[l] + model.alpha * (V || 1)));
    logScores[l] = s;
  }
  const max = Math.max(...Object.values(logScores));
  const exps: Record<string, number> = {};
  let sum = 0;
  for (const [l, s] of Object.entries(logScores)) { exps[l] = Math.exp(s - max); sum += exps[l]; }
  const scores: Record<string, number> = {};
  for (const [l, e] of Object.entries(exps)) scores[l] = e / sum;
  const label = Object.entries(scores).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
  return { label, confidence: scores[label], scores };
}

export type LearnedClassifier = { category: NbModel; priority: NbModel };

// ---------- second model family: TF-IDF nearest centroid ----------
export type CentroidModel = {
  labels: string[];
  idf: Record<string, number>;
  /** label -> L2-normalized centroid vector. */
  centroids: Record<string, Record<string, number>>;
};

export function trainCentroid(cases: EvalCase[], labelOf: (c: EvalCase) => string, opts: { minDocCount?: number } = {}): CentroidModel {
  const minDocCount = opts.minDocCount ?? 2;
  const docs = cases.map(c => ({ label: labelOf(c), tokens: tokenize(c.text) }));
  const df: Record<string, number> = {};
  for (const d of docs) for (const t of new Set(d.tokens)) df[t] = (df[t] ?? 0) + 1;
  const idf: Record<string, number> = {};
  for (const [t, n] of Object.entries(df)) if (n >= minDocCount) idf[t] = Math.log((1 + docs.length) / (1 + n)) + 1;
  const vector = (tokens: string[]) => {
    const tf: Record<string, number> = {};
    for (const t of tokens) if (t in idf) tf[t] = (tf[t] ?? 0) + 1;
    const total = Object.values(tf).reduce((a, b) => a + b, 0) || 1;
    const v: Record<string, number> = {};
    let norm = 0;
    for (const [t, n] of Object.entries(tf)) { v[t] = (n / total) * idf[t]; norm += v[t] * v[t]; }
    norm = Math.sqrt(norm) || 1;
    for (const t of Object.keys(v)) v[t] /= norm;
    return v;
  };
  const labels = [...new Set(docs.map(d => d.label))].sort();
  const sums: Record<string, Record<string, number>> = {};
  const sizes: Record<string, number> = {};
  for (const l of labels) { sums[l] = {}; sizes[l] = 0; }
  for (const d of docs) {
    const v = vector(d.tokens); sizes[d.label]++;
    for (const [t, w] of Object.entries(v)) sums[d.label][t] = (sums[d.label][t] ?? 0) + w;
  }
  const centroids: Record<string, Record<string, number>> = {};
  for (const l of labels) {
    const c: Record<string, number> = {};
    let norm = 0;
    for (const [t, w] of Object.entries(sums[l])) { c[t] = w / (sizes[l] || 1); norm += c[t] * c[t]; }
    norm = Math.sqrt(norm) || 1;
    for (const t of Object.keys(c)) c[t] /= norm;
    centroids[l] = c;
  }
  return { labels, idf, centroids };
}

export function predictCentroid(model: CentroidModel, text: string): NbPrediction | null {
  if (!model.labels.length) return null;
  const tf: Record<string, number> = {};
  for (const t of tokenize(text)) if (t in model.idf) tf[t] = (tf[t] ?? 0) + 1;
  const total = Object.values(tf).reduce((a, b) => a + b, 0) || 1;
  const v: Record<string, number> = {};
  let norm = 0;
  for (const [t, n] of Object.entries(tf)) { v[t] = (n / total) * model.idf[t]; norm += v[t] * v[t]; }
  norm = Math.sqrt(norm) || 1;
  for (const t of Object.keys(v)) v[t] /= norm;
  const scores: Record<string, number> = {};
  for (const l of model.labels) {
    const c = model.centroids[l];
    let s = 0;
    for (const [t, w] of Object.entries(v)) s += w * (c[t] ?? 0);
    scores[l] = Math.max(0, s);
  }
  const sorted = Object.entries(scores).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return { label: sorted[0][0], confidence: Math.min(1, sorted[0][1]), scores };
}

/** Train both heads on exactly the cases given (the dev half - never the test half). */
export function trainLearnedClassifier(cases: EvalCase[]): LearnedClassifier {
  return {
    category: trainNaiveBayes(cases, c => c.category),
    priority: trainNaiveBayes(cases, c => c.priority),
  };
}

export type LearnedPrediction = { category: string; priority: string; source: "learned" | "heuristic"; confidence: number };

/**
 * Learned prediction with the heuristic as the safety net: if either head is
 * below `minConfidence` (tuned on dev only), the whole answer falls back, so a
 * half-confident model can never silently replace the deterministic rules.
 */
export function learnedClassify(
  model: LearnedClassifier,
  text: string,
  heuristic: (text: string) => { category: string; priority: string },
  minConfidence = 0.5,
): LearnedPrediction {
  const h = heuristic(text);
  const cat = predictNaiveBayes(model.category, text);
  const prio = predictNaiveBayes(model.priority, text);
  if (!cat || !prio || cat.confidence < minConfidence || prio.confidence < minConfidence) {
    return { category: h.category, priority: h.priority, source: "heuristic", confidence: Math.min(cat?.confidence ?? 0, prio?.confidence ?? 0) };
  }
  return { category: cat.label, priority: prio.label, source: "learned", confidence: Math.min(cat.confidence, prio.confidence) };
}

/**
 * Choose the fallback threshold on dev only: the value with the best dev category
 * accuracy (ties -> higher recall of "learned", then the lower threshold so the
 * model is used when equally good). The test half is never consulted here.
 */
export function tuneConfidence(
  model: LearnedClassifier,
  dev: EvalCase[],
  heuristic: (text: string) => { category: string; priority: string },
  thresholds = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8],
): { threshold: number; devAccuracy: number } {
  let best = { threshold: thresholds[0], devAccuracy: -1 };
  for (const t of thresholds) {
    const hits = dev.filter(c => learnedClassify(model, c.text, heuristic, t).category === c.category).length;
    const acc = hits / (dev.length || 1);
    if (acc > best.devAccuracy) best = { threshold: t, devAccuracy: acc };
  }
  return best;
}

/**
 * k-fold cross-validation: the honest way to compare model families on the dev
 * half. Fitting on the whole dev set and scoring it (as tuneConfidence does) is
 * exactly how a 300-case dataset produces a fake 95% - every case was seen in training.
 * Folds are deterministic (index modulo k), so the number is reproducible.
 */
export function crossValidate<M>(
  cases: EvalCase[],
  k: number,
  fit: (train: EvalCase[]) => M,
  predict: (model: M, text: string) => string | null,
  labelOf: (c: EvalCase) => string = c => c.category,
): number {
  if (!cases.length || k < 2) return 0;
  const folds = Math.min(k, cases.length);
  let hit = 0, n = 0;
  for (let f = 0; f < folds; f++) {
    const train = cases.filter((_, i) => i % folds !== f);
    const held = cases.filter((_, i) => i % folds === f);
    if (!train.length) continue;
    const model = fit(train);
    for (const c of held) { n++; if (predict(model, c.text) === labelOf(c)) hit++; }
  }
  return n ? hit / n : 0;
}
