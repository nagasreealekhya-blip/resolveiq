/**
 * Priority misclassification diagnostic for the AI heuristic classifier.
 *
 * Lists every case where the predicted priority differs from the labeled priority,
 * split by the deterministic held-out halves (test first, then dev), and reports
 * severe-case recall (CRITICAL/HIGH kept severe) per half. Use it to study the
 * remaining priority-quality gap (held-out exact priority ~54%) case by case -
 * which labels the severity rules under-/over-escalate - before proposing any
 * rule change. Any change must follow the project's held-out rule: tune on dev,
 * accept only if the test half does not regress (`pnpm --filter @apps/api ai:eval`).
 *
 * Run (from the repo root):
 *   corepack pnpm --filter @apps/api ai:priority-analysis
 * or directly (cwd must be apps/api so tsx resolves its tsconfig):
 *   cd apps/api && node ..\..\node_modules\tsx\dist\cli.mjs ..\..\scripts\priority-analysis.mjs
 */
import { heuristicClassify } from "../apps/api/src/ai/ai.service.ts";
import { EVAL_DATASET } from "../apps/api/src/ai/ai-eval.dataset.ts";
import { splitDataset } from "../apps/api/src/ai/ai-eval.ts";

const { dev, test } = splitDataset(EVAL_DATASET);
const predict = (text) => { const r = heuristicClassify(text); return { category: r.category, priority: r.priority }; };

console.log("=== PRIORITY MISCLASSIFICATIONS (HELD-OUT TEST) ===\n");
let severeMisses = 0;
let totalSevere = 0;
for (const c of test) {
  const p = predict(c.text);
  const expectedSevere = c.priority === "CRITICAL" || c.priority === "HIGH";
  const predictedSevere = p.priority === "CRITICAL" || p.priority === "HIGH";
  if (expectedSevere) totalSevere++;
  if (expectedSevere && !predictedSevere) severeMisses++;
  if (c.priority !== p.priority) {
    console.log(`Expected ${c.priority.padEnd(8)} | Got ${p.priority.padEnd(8)} | ${c.category.padEnd(9)} | ${c.text}`);
  }
}
console.log(`\nSevere cases: ${totalSevere}, Severe missed (downgraded): ${severeMisses}, Severe recall: ${((totalSevere-severeMisses)/totalSevere*100).toFixed(1)}%`);

console.log("\n=== PRIORITY MISCLASSIFICATIONS (DEV SET) ===\n");
let devSevereMisses = 0;
let devTotalSevere = 0;
for (const c of dev) {
  const p = predict(c.text);
  const expectedSevere = c.priority === "CRITICAL" || c.priority === "HIGH";
  const predictedSevere = p.priority === "CRITICAL" || p.priority === "HIGH";
  if (expectedSevere) devTotalSevere++;
  if (expectedSevere && !predictedSevere) devSevereMisses++;
  if (c.priority !== p.priority) {
    console.log(`Expected ${c.priority.padEnd(8)} | Got ${p.priority.padEnd(8)} | ${c.category.padEnd(9)} | ${c.text}`);
  }
}
console.log(`\nDev severe cases: ${devTotalSevere}, Dev severe missed: ${devSevereMisses}, Dev severe recall: ${((devTotalSevere-devSevereMisses)/devTotalSevere*100).toFixed(1)}%`);
