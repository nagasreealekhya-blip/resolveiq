import { EVAL_DATASET, EvalCase } from "./ai-eval.dataset";
import { splitDataset } from "./ai-eval";
import {
  crossValidate, predictCentroid, predictNaiveBayes, tokenize, trainCentroid, trainNaiveBayes,
} from "./ai-learned";

/**
 * The learned experiment is evidence, not a shipped classifier: these tests pin
 * its mechanics (tokenization, smoothing, determinism, CV math) so the report
 * cannot silently drift into an optimistic number.
 */
const c = (text: string, category: string, priority: any = "MEDIUM"): EvalCase => ({ text, category, priority });

describe("tokenization", () => {
  it("lowercases, normalizes punctuation and canonicalizes common spellings", () => {
    expect(tokenize("Wi-Fi drops!")).toEqual(["wifi", "drops", "wifi_drops"]);
    expect(tokenize("E-mail is down")).toEqual(["email", "down", "email_down"]);
  });
  it("drops stopwords and one-letter tokens but keeps domain words", () => {
    expect(tokenize("the a VPN is down")).toEqual(["vpn", "down", "vpn_down"]);
    expect(tokenize("cannot connect")).toEqual(["cannot", "connect", "cannot_connect"]);
  });
});

describe("multinomial Naive Bayes", () => {
  const train = [
    c("vpn disconnects and no internet", "Network"),
    c("dns server unreachable on the switch", "Network"),
    c("email mailbox full cannot send", "Email"),
    c("email spam quarantine", "Email"),
  ];
  it("learns separable classes and returns normalized probabilities", () => {
    const m = trainNaiveBayes(train, x => x.category, { minDocCount: 1 });
    const p = predictNaiveBayes(m, "vpn internet down")!;
    expect(p.label).toBe("Network");
    expect(Object.values(p.scores).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    expect(p.confidence).toBeGreaterThan(0.5);
    expect(p.confidence).toBeLessThanOrEqual(1);
  });
  it("is deterministic and unaffected by dataset order", () => {
    const a = predictNaiveBayes(trainNaiveBayes(train, x => x.category, { minDocCount: 1 }), "spam mail")!;
    const b = predictNaiveBayes(trainNaiveBayes([...train].reverse(), x => x.category, { minDocCount: 1 }), "spam mail")!;
    expect(a).toEqual(b);
  });
  it("handles unseen vocabulary through smoothing instead of crashing", () => {
    const m = trainNaiveBayes(train, x => x.category, { minDocCount: 1 });
    expect(() => predictNaiveBayes(m, "quantum flux capacitor")).not.toThrow();
    expect(predictNaiveBayes(m, "quantum flux capacitor")).not.toBeNull();
  });
  it("returns null with no training data", () => {
    expect(predictNaiveBayes(trainNaiveBayes([], x => x.category), "anything")).toBeNull();
  });
  it("prunes hapax features at minDocCount 2", () => {
    const m = trainNaiveBayes(train, x => x.category, { minDocCount: 2 });
    expect(m.vocab["quarantine"]).toBeUndefined();
    expect(m.vocab["internet"]).toBeUndefined(); // appears once
    expect(m.vocab["email"]).toBe(2); // appears in two documents
  });
});

describe("TF-IDF nearest centroid", () => {
  const train = [c("vpn disconnects", "Network"), c("dns server down", "Network"), c("mailbox full", "Email")];
  it("assigns a clearly matching text to its class", () => {
    const m = trainCentroid(train, x => x.category, { minDocCount: 1 });
    expect(predictCentroid(m, "vpn disconnect")!.label).toBe("Network");
  });
  it("returns confidence 0 rather than throwing when no token is known", () => {
    const m = trainCentroid(train, x => x.category, { minDocCount: 1 });
    const p = predictCentroid(m, "zzz qqq")!;
    expect(p.confidence).toBe(0);
    expect(p.label).toBeTruthy();
  });
  it("returns null with no training data", () => {
    expect(predictCentroid(trainCentroid([], x => x.category), "text")).toBeNull();
  });
});

describe("cross-validation", () => {
  const cases = EVAL_DATASET.slice(0, 30);
  it("scores a perfect predictor 1 and a constant-wrong predictor 0", () => {
    expect(crossValidate(cases, 5, () => "x", (_m, text) => cases.find(c => c.text === text)!.category)).toBe(1);
    expect(crossValidate(cases, 5, () => "x", () => "Impossible")).toBe(0);
  });
  it("is deterministic and never trains on the held fold", () => {
    const seen: string[] = [];
    const score = crossValidate(cases, 5, (train) => { seen.push(...train.map(c => c.text)); return train.length; }, (n) => String(n));
    expect(score).toBe(0);
    // each case is held out exactly once, so it appears in training exactly k-1 times
    expect(seen.filter(t => t === cases[0].text)).toHaveLength(4);
  });
  it("degenerates safely for empty input or k < 2", () => {
    expect(crossValidate([], 5, () => 1, () => "x")).toBe(0);
    expect(crossValidate(cases, 1, () => 1, () => "x")).toBe(0);
  });
  it("uses the same deterministic split as the report", () => {
    const { dev, test } = splitDataset(EVAL_DATASET);
    expect(dev.length + test.length).toBe(EVAL_DATASET.length);
    expect(test.length).toBe(162);
  });
});
