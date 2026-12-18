# ADR 0007: AI is advisory, validated, and falls back deterministically

- Status: Accepted
- Date: 2026-12-18

## Context
A local LLM (Ollama) is optional and slow, and model output is untrusted text. The platform must
work offline and must never perform privileged actions on model output.

## Decision
- Every provider response is parsed and validated against a Zod schema (enum-cased first);
  invalid output is discarded.
- Deterministic heuristics answer when the provider is absent, times out or is invalid.
- Responses carry provenance (`source`: ollama | heuristic | rule-based | extractive) and
  `aiGenerated` is true only for model output.
- Predictions are stored and require explicit human accept/reject; no privileged operation is
  executed automatically. Prompts treat incident text as data (injection suite covers this).

## Consequences
- The product is fully usable without a GPU or an LLM.
- Quality is measured, not claimed: `pnpm ai:eval` produces a committed report
  (`docs/performance/ai-eval-report.md`) with per-class metrics and an honest comparison section.
- The heuristic is weaker than a model on ambiguous text; that limitation is reported.
