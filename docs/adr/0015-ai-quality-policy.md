# ADR 0015: AI quality is measured, not claimed

- Status: Accepted
- Date: 2026-12-22

## Context
The platform ships AI classification and recommendations with a deterministic heuristic
fallback. It is easy to claim "AI-powered" without knowing whether the output is any good, and
easy to tune a classifier until it looks good on the same data it was tuned on.

## Decision
- A labeled evaluation set and a reproducible CLI (`ai:eval`) produce the report in
  `docs/performance/ai-eval-report.md`; the benchmark CLI (`ai:bench`) compares the heuristic
  with installed Ollama models.
- Metrics are reported overall *and* on a held-out split, with per-class precision/recall/F1.
  Headline numbers include the tuning half; the held-out number is the one treated as honest.
- A learned classifier ships only if it beats the heuristic on held-out data. Naive Bayes and a
  TF-IDF centroid were trained and selected by cross-validation inside the dev half; the best
  scored below the heuristic on the test half (66.1% vs 73.7%), so the heuristic remains the
  production default and no model is shipped.
- Provider output is always schema-validated (Zod); invalid, non-JSON or timed-out output falls
  back to the heuristic. Predictions are stored and accepted/rejected by a human; AI never
  executes privileged actions.
- Prompt-injection payloads must stay schema-valid and must not be echoed or able to downgrade a
  critical outage; this is covered by `ai-injection.spec.ts`.

## Consequences
- The README quotes the held-out number next to the headline, so the weaker number is visible.
- Improving category accuracy, priority prediction and calibration is tracked as open work with
  explicit acceptance targets; the current targets are not met.
- Live Ollama generation is CPU-bound on the development host; the 5 s interactive timeout makes
  the validated fallback the normal interactive mode until faster hardware is available.
