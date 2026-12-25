import { heuristicClassify } from "./ai.service";
import { EVAL_DATASET, EvalCase } from "./ai-eval.dataset";
import { evaluatePredictions, splitDataset, splitDatasetThreeWay, dedupeDataset, calibrationReport, normalizeCaseText } from "./ai-eval";

/**
 * Measured AI quality instead of unverified claims.
 * The heuristic fallback is deterministic and always available; the Ollama model is
 * evaluated by the reproducible report (`pnpm ai:eval`, docs/performance/ai-eval-report.md)
 * because it needs a reachable provider. Floors sit below the measured baseline so a
 * regression fails while normal rule variation does not.
 *
 * Measured baseline (re-measured 2026-12-25, 417 cases): category 90.9%, macro F1 91.0%,
 * exact priority 58.5%, priority within one level 95.7%, severe recall 83.4%.
 * Held-out test half (162 cases): category 89.5%, macro F1 89.8%, exact priority 54.3%,
 * within one level 95.7%, severe recall 80.8% - the test number is the trustworthy one.
 */
export const CATEGORY_FLOOR = 0.65;
export const MACRO_F1_FLOOR = 0.65;
export const PRIORITY_FLOOR = 0.4;
export const PRIORITY_WITHIN_ONE_FLOOR = 0.88;
export const SEVERE_RECALL_FLOOR = 0.6;

const predict = (text: string) => {
  const r = heuristicClassify(text);
  return { category: r.category, priority: r.priority, confidence: r.confidence };
};

describe("AI evaluation on the labeled dataset", () => {
  const m = evaluatePredictions(EVAL_DATASET, predict);
  it("dataset is large enough to be meaningful, unique and covered", () => {
    expect(EVAL_DATASET.length).toBeGreaterThanOrEqual(300);
    expect(new Set(EVAL_DATASET.map(t => t.text)).size).toBe(EVAL_DATASET.length);
    // Every category has enough support to report per-class metrics.
    const per = new Map<string, number>();
    for (const t of EVAL_DATASET) per.set(t.category, (per.get(t.category) || 0) + 1);
    expect([...per.values()].every(n => n >= 30)).toBe(true);
    expect(EVAL_DATASET.filter(t => t.subcategory).length).toBeGreaterThanOrEqual(150);
  });
  it("every label is from the documented taxonomy", () => {
    const cats = new Set(["Network", "Software", "Hardware", "Access", "Email", "Security"]);
    for (const t of EVAL_DATASET) { expect(cats.has(t.category)).toBe(true); expect(["CRITICAL", "HIGH", "MEDIUM", "LOW"]).toContain(t.priority); }
  });
  it("reports and meets the measured accuracy floors", () => {
    console.log(`AI eval (heuristic): category ${(m.category.accuracy * 100).toFixed(1)}% · macroF1 ${(m.category.macroF1 * 100).toFixed(1)}% · exact priority ${(m.priority.accuracy * 100).toFixed(1)}% · within-one ${(m.priorityWithinOneLevel * 100).toFixed(1)}% · severe recall ${(m.severeRecall * 100).toFixed(1)}%`);
    for (const [cat, r] of Object.entries(m.category.perClass)) console.log(`  ${cat.padEnd(9)} P ${(r.precision * 100).toFixed(0)}% R ${(r.recall * 100).toFixed(0)}% F1 ${(r.f1 * 100).toFixed(0)}% (n=${r.support})`);
    expect(m.category.accuracy).toBeGreaterThanOrEqual(CATEGORY_FLOOR);
    expect(m.category.macroF1).toBeGreaterThanOrEqual(MACRO_F1_FLOOR);
    expect(m.priority.accuracy).toBeGreaterThanOrEqual(PRIORITY_FLOOR);
    expect(m.priorityWithinOneLevel).toBeGreaterThanOrEqual(PRIORITY_WITHIN_ONE_FLOOR);
    expect(m.severeRecall).toBeGreaterThanOrEqual(SEVERE_RECALL_FLOOR);
  });
  it("reports calibration for every case and a finite ECE", () => {
    const c = m.calibration;
    console.log(`AI calibration (heuristic category confidence): ECE ${(c.ece * 100).toFixed(1)}% over ${c.n} cases`);
    expect(c.n).toBe(EVAL_DATASET.length);
    expect(c.ece).toBeGreaterThanOrEqual(0);
    expect(c.ece).toBeLessThanOrEqual(1);
    expect(c.buckets.reduce((s, b) => s + b.n, 0)).toBe(c.n);
    for (const b of c.buckets.filter(b => b.n > 0)) {
      expect(b.avgConfidence).toBeGreaterThanOrEqual(b.lower);
      expect(b.avgConfidence).toBeLessThanOrEqual(b.upper);
    }
  });
});

describe("evaluation engine metric math", () => {
  const cases: EvalCase[] = [
    { text: "a", category: "Network", priority: "HIGH" },
    { text: "b", category: "Network", priority: "LOW" },
    { text: "c", category: "Access", priority: "CRITICAL" },
    { text: "d", category: "Access", priority: "MEDIUM" },
  ];
  it("perfect predictions score 1 everywhere", () => {
    const r = evaluatePredictions(cases, t => ({ category: cases.find(c => c.text === t)!.category, priority: cases.find(c => c.text === t)!.priority }));
    expect(r.category.accuracy).toBe(1);
    expect(r.category.macroF1).toBe(1);
    expect(r.priority.accuracy).toBe(1);
    expect(r.priorityWithinOneLevel).toBe(1);
    expect(r.severeRecall).toBe(1);
  });
  it("computes per-class precision/recall and confusion exactly", () => {
    // Predict everything as Network/HIGH.
    const r = evaluatePredictions(cases, () => ({ category: "Network", priority: "HIGH" }));
    expect(r.category.accuracy).toBe(0.5);
    expect(r.category.perClass.Network).toEqual({ precision: 0.5, recall: 1, f1: 0.6667, support: 2 });
    expect(r.category.perClass.Access).toEqual({ precision: 0, recall: 0, f1: 0, support: 2 });
    expect(r.category.confusion.Access.Network).toBe(2);
    expect(r.priority.accuracy).toBe(0.25);
    // HIGH vs LOW/MEDIUM/CRITICAL: one case is 2+ levels off? LOW→HIGH is 2, MEDIUM→HIGH is 1, CRITICAL→HIGH is 1.
    expect(r.priorityWithinOneLevel).toBe(0.75);
    expect(r.severeRecall).toBe(1); // HIGH and CRITICAL expected, both still predicted severe (HIGH)
  });
  it("groups accuracy by subcategory", () => {
    const tagged: EvalCase[] = [
      { text: "x", category: "Email", priority: "LOW", subcategory: "Outlook" },
      { text: "y", category: "Email", priority: "LOW", subcategory: "Outlook" },
      { text: "z", category: "Email", priority: "LOW", subcategory: "Mobile" },
    ];
    const r = evaluatePredictions(tagged, t => ({ category: t === "z" ? "Access" : "Email", priority: "LOW" }));
    expect(r.bySubcategory.Outlook).toEqual({ n: 2, categoryAccuracy: 1 });
    expect(r.bySubcategory.Mobile).toEqual({ n: 1, categoryAccuracy: 0 });
  });
  it("has no calibration samples when the predictor reports no confidence", () => {
    const r = evaluatePredictions(cases, () => ({ category: "Network", priority: "HIGH" }));
    expect(r.calibration).toEqual({ n: 0, ece: 0, buckets: [] });
  });
});

describe("calibration report", () => {
  it("computes bucket accuracy, average confidence and ECE exactly", () => {
    // Two at 0.9: one right, one wrong -> bucket [0.9,1): avg 0.9, accuracy 0.5, |gap| 0.4.
    const c = calibrationReport([{ confidence: 0.9, correct: true }, { confidence: 0.9, correct: false }]);
    expect(c.n).toBe(2);
    expect(c.ece).toBe(0.4);
    const b = c.buckets[9];
    expect(b.n).toBe(2);
    expect(b.avgConfidence).toBe(0.9);
    expect(b.accuracy).toBe(0.5);
  });
  it("weights buckets by support and keeps confidence 1 in the top bucket", () => {
    // Bucket [0.1,0.2): 1 wrong (gap 0.15) weight 1/3 -> 0.05; bucket [1,1]: 2 right (gap 0) weight 2/3.
    const c = calibrationReport([{ confidence: 0.15, correct: false }, { confidence: 1, correct: true }, { confidence: 1, correct: true }]);
    expect(c.buckets[1].n).toBe(1);
    expect(c.buckets[9].n).toBe(2);
    expect(c.ece).toBe(0.05);
  });
  it("clamps out-of-range confidence and handles an empty input", () => {
    expect(calibrationReport([])).toEqual({ n: 0, ece: 0, buckets: [] });
    const c = calibrationReport([{ confidence: -5, correct: false }, { confidence: 42, correct: true }]);
    expect(c.buckets[0].n).toBe(1);
    expect(c.buckets[9].n).toBe(1);
  });
});

describe("held-out dev/test split", () => {
  it("is deterministic, order-independent, disjoint and complete", () => {
    const a = splitDataset(EVAL_DATASET);
    const b = splitDataset([...EVAL_DATASET].reverse());
    expect(a.dev.map(c => c.text).sort()).toEqual(b.dev.map(c => c.text).sort());
    expect(a.test.map(c => c.text).sort()).toEqual(b.test.map(c => c.text).sort());
    expect(a.dev.length + a.test.length).toBe(EVAL_DATASET.length);
    const overlap = new Set(a.dev.map(c => c.text)).size + new Set(a.test.map(c => c.text)).size;
    expect(overlap).toBe(EVAL_DATASET.length); // disjoint halves: no case appears in both
  });
  it("keeps the requested ratio and gives both halves enough support to be meaningful", () => {
    const { dev, test } = splitDataset(EVAL_DATASET, 0.4);
    expect(test.length / EVAL_DATASET.length).toBeGreaterThan(0.3);
    expect(test.length / EVAL_DATASET.length).toBeLessThan(0.5);
    for (const half of [dev, test]) {
      expect(half.length).toBeGreaterThanOrEqual(50);
      for (const cat of ["Network", "Software", "Hardware", "Access", "Email", "Security"]) {
        expect(half.filter(c => c.category === cat).length).toBeGreaterThan(0);
      }
    }
  });
  it("clamps a nonsensical ratio instead of producing an empty half", () => {
    const { dev, test } = splitDataset(EVAL_DATASET, 5);
    expect(test.length).toBeGreaterThan(0);
    expect(dev.length).toBeGreaterThan(0);
  });
});

describe("three-way train/validation/test split", () => {
  it("is deterministic, disjoint and complete", () => {
    const a = splitDatasetThreeWay(EVAL_DATASET);
    const b = splitDatasetThreeWay([...EVAL_DATASET].reverse());
    for (const k of ["train", "val", "test"] as const) expect(a[k].map(c => c.text).sort()).toEqual(b[k].map(c => c.text).sort());
    expect(a.train.length + a.val.length + a.test.length).toBe(EVAL_DATASET.length);
    const texts = new Set([...a.train, ...a.val, ...a.test].map(c => c.text));
    expect(texts.size).toBe(EVAL_DATASET.length);
  });
  it("keeps test as the largest held-out band and every band non-empty", () => {
    const { train, val, test } = splitDatasetThreeWay(EVAL_DATASET, 0.4, 0.25);
    expect(test.length).toBeGreaterThan(val.length);
    expect(train.length).toBeGreaterThan(test.length);
    for (const band of [train, val, test]) expect(band.length).toBeGreaterThan(0);
  });
});

describe("duplicate control for the evaluation set", () => {
  const base: EvalCase[] = [
    { text: "VPN keeps dropping!", category: "Network", priority: "HIGH" },
    { text: "vpn   keeps dropping", category: "Network", priority: "HIGH" },
    { text: "Printer offline", category: "Hardware", priority: "MEDIUM" },
  ];
  it("normalizes case and punctuation", () => {
    expect(normalizeCaseText("VPN keeps dropping!")).toBe(normalizeCaseText("vpn   keeps dropping"));
    expect(normalizeCaseText("Printer offline")).not.toBe(normalizeCaseText("VPN keeps dropping!"));
  });
  it("drops duplicates and keeps the first case", () => {
    const r = dedupeDataset(base);
    expect(r.removed).toBe(1);
    expect(r.dataset).toHaveLength(2);
    expect(r.dataset[0].text).toBe("VPN keeps dropping!");
    expect(r.conflicting).toEqual([]);
  });
  it("flags duplicates whose labels disagree instead of silently picking one", () => {
    const r = dedupeDataset([...base, { text: "printer OFFLINE", category: "Network", priority: "LOW" }]);
    expect(r.removed).toBe(2);
    expect(r.dataset).toHaveLength(2);
    expect(r.conflicting).toHaveLength(1);
    expect(r.conflicting[0].text).toBe("printer OFFLINE");
  });
  it("the shipped dataset has no normalized duplicates", () => {
    const r = dedupeDataset(EVAL_DATASET);
    expect(r.removed).toBe(0);
    expect(r.conflicting).toEqual([]);
  });
});
