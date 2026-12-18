import { heuristicClassify } from "./ai.service";
import { EVAL_DATASET } from "./ai-eval.dataset";

/**
 * Measured AI quality instead of unverified claims.
 * The heuristic fallback is deterministic and always available; the Ollama model is
 * evaluated separately when a provider is reachable (see docs/testing.md).
 * Floors are set below the measured baseline so regressions fail while normal
 * variation of the rules does not.
 */
// Measured baseline (2026-12-18): category 87%, exact priority 62%, severe recall 90.5%.
export const CATEGORY_FLOOR = 0.82;
export const SEVERE_RECALL_FLOOR = 0.85;
export const PRIORITY_FLOOR = 0.55;

function evaluate() {
  const perCategory: Record<string, { n: number; hit: number }> = {};
  const misses: string[] = [];
  let catHit = 0, prioHit = 0, severe = 0, severeHit = 0;
  for (const t of EVAL_DATASET) {
    const r = heuristicClassify(t.text);
    const bucket = (perCategory[t.category] ??= { n: 0, hit: 0 });
    bucket.n++;
    if (r.category === t.category) { catHit++; bucket.hit++; } else misses.push(`[${t.category} -> ${r.category}] ${t.text}`);
    if (r.priority === t.priority) prioHit++;
    if (t.priority === "CRITICAL" || t.priority === "HIGH") { severe++; if (r.priority === "CRITICAL" || r.priority === "HIGH") severeHit++; }
  }
  return { perCategory, misses, catAcc: catHit / EVAL_DATASET.length, prioAcc: prioHit / EVAL_DATASET.length, severeRecall: severe ? severeHit / severe : 1 };
}

describe("AI evaluation on the labeled dataset", () => {
  const m = evaluate();
  it("dataset is large enough to be meaningful", () => {
    expect(EVAL_DATASET.length).toBeGreaterThanOrEqual(100);
    expect(new Set(EVAL_DATASET.map(t => t.text)).size).toBe(EVAL_DATASET.length);
  });
  it("every label is from the documented taxonomy", () => {
    const cats = new Set(["Network", "Software", "Hardware", "Access", "Email", "Security"]);
    for (const t of EVAL_DATASET) { expect(cats.has(t.category)).toBe(true); expect(["CRITICAL", "HIGH", "MEDIUM", "LOW"]).toContain(t.priority); }
  });
  it("reports and meets the measured accuracy floors", () => {
    console.log(`AI eval (heuristic): category ${(m.catAcc * 100).toFixed(1)}% · exact priority ${(m.prioAcc * 100).toFixed(1)}% · severe recall ${(m.severeRecall * 100).toFixed(1)}%`);
    for (const [cat, b] of Object.entries(m.perCategory)) console.log(`  ${cat.padEnd(9)} ${b.hit}/${b.n} (${((b.hit / b.n) * 100).toFixed(0)}%)`);
    expect(m.catAcc).toBeGreaterThanOrEqual(CATEGORY_FLOOR);
    expect(m.prioAcc).toBeGreaterThanOrEqual(PRIORITY_FLOOR);
    expect(m.severeRecall).toBeGreaterThanOrEqual(SEVERE_RECALL_FLOOR);
  });
});
