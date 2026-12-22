# ResolveIQ 9.5 - Verified Quality & Portfolio Release

> **Historical snapshot (archived).** Superseded by `docs/quality/MASTER_10_OF_10_ROADMAP.md`; see `docs/history/README.md`.

> Milestone, not a rewrite. No new ITSM features: every item below closes an
> existing evidence gap. A task is `DONE` only when its acceptance criteria were
> actually executed and the result is recorded in `docs/IMPLEMENTATION_STATUS.md`.
>
> Starting point: engineering 9.2/10, commercial product 7.5/10 (see the
> scorecard in the project conversation / `docs/PORTFOLIO_CASE_STUDY.md`).

Status: **active** - started 2026-12-20. Program roadmap: `docs/history/ROADMAP_TO_10.md`.

## Sprint overview

| # | Workstream | Deliverable | Status |
|---|---|---|---|
| 1 | AI benchmark harness | Reproducible classifier comparison | **DONE** (2026-12-20) |
| 2 | AI inference optimization | Faster AI with a safe fallback, measured | DONE (evidence) - 3-model sweep on this CPU: no model is both usable and under 5 s p95; heuristic stays. Revisit on faster hardware |
| 3 | Accessibility | Manual WCAG 2.2 AA review + critical fixes | IN PROGRESS - automated axe coverage extended to 40+ routes (8/8 pass) and contrast/label defects fixed 2026-12-20; manual NVDA review still open |
| 4 | Demo environment + video | Portfolio-ready seeded demo, 3-5 min video | **IN PROGRESS** - demo data + one-command reset verified; video pending |
| 5 | Independent security validation | External review + internal re-verification | BLOCKED (external) / partial |
| 6 | Production deployment proof | Staging run with alerts, rollback, multi-instance | BLOCKED (host/secrets) |
| 7 | Multi-tenancy spike (only if SaaS) | ADR + design, no code rewrite | **DONE** - ADR 0010 recorded; product decision pending |

---

## 1. AI benchmark harness - DONE

Files: `apps/api/src/ai/ai-benchmark.ts`, `ai-benchmark.cli.ts`, `ai-benchmark.spec.ts`,
`docs/performance/ai-benchmark-report.md` (+ `.json`), script `ai:bench` in `apps/api/package.json`.

Measured 2026-12-20 on this host (Ollama 0.40.22, `qwen2.5:3b`, held-out n=5):
category 80%, macro F1 88.9%, 2/5 fallbacks, p50 42.0 s / p95 48.5 s, 1957 MB -
the **5 s interactive budget is NOT MET**, so the heuristic remains the interactive path.

Note: `scripts/ai-bench.mjs` is a different tool (API latency smoke on 3 hardcoded
texts). Keep it as the end-to-end latency smoke; optionally rename it
`ai-latency-smoke.mjs` to avoid confusion with `ai:bench`.

## 2. AI inference optimization - ACCEPTED (measured, 2026-12-20)

Goal: find out whether any small local model can serve interactive classification on
this CPU; if not, document the exact ceiling instead of guessing.

Measured 2026-12-20 (10 held-out cases, this host): `qwen2.5:3b` macro F1 95.5% / p95 15.7 s / 7-10 valid; `qwen2.5:1.5b` 53.3% / 8.3 s / 7-10; `qwen2.5:0.5b` 0/10 valid (always falls back); heuristic 100% / <1 ms. No model is both usable and under the 5 s budget, so the heuristic remains the interactive path. Full table: `docs/performance/ai-benchmark-report.md`.

### 2.1 Model sweep (evidence first)
- Pull 2-3 smaller models and benchmark them on 20-30 held-out cases:
  ```powershell
  ollama pull qwen2.5:0.5b
  ollama pull qwen2.5:1.5b
  $env:AI_BENCH_MODELS='qwen2.5:0.5b,qwen2.5:1.5b,qwen2.5:3b'; $env:AI_BENCH_SAMPLE='20'
  corepack pnpm --filter @apps/api ai:bench
  ```
- Acceptance: `docs/performance/ai-benchmark-report.md` lists every model with
  accuracy, macro F1, fallback rate, p50/p95 and memory; the Decision section states
  whether any model's **p95 <= 5000 ms**.

### 2.2 Prompt / generation limits (only if a model is close)
Files: `apps/api/src/ai/ai.service.ts` (`classifyPrompt`, `ollamaChat` options
`num_predict`, `num_ctx`, `temperature`; `AI_TIMEOUT_MS`).
- Shorten the prompt and cap output tokens; measure each change with `ai:bench`
  (same subset) and re-run `ai:eval` to prove no quality regression:
  ```powershell
  corepack pnpm --filter @apps/api ai:eval
  corepack pnpm --filter @apps/api exec jest src/ai --runInBand
  ```
- Acceptance: p95 improves **and** `ai-eval.spec.ts` floors still pass; a change that
  only helps dev and regresses the test half is rejected (held-out rule).

### 2.3 Safety invariants (must not regress)
Files: `apps/api/src/ai/ai-injection.spec.ts`, `ai.service.flows.spec.ts`.
- Timeout still falls back to the heuristic; invalid output is never stored raw;
  AI output can never bypass authorization (covered by the injection suite and the
  `assertIncidentAccess` path).

### 2.4 Report honestly
- If no model meets 5 s: record the measured ceiling in `docs/performance/benchmark.md`
  and keep the heuristic as default. Do **not** claim 5 s without a measured p95.

## 3. Accessibility - TODO

Files: `apps/web/components/ui.tsx` (Modal, Field, LookupInput, Button, Card),
`apps/web/components/Sidebar.tsx`, `tests/e2e/a11y.spec.ts`, `tests/e2e/ux.spec.ts`,
`docs/ACCESSIBILITY.md`.

- Manual keyboard walkthrough of all 22 routes (Tab/Shift+Tab, Escape, focus restore).
- Screen-reader pass with NVDA (free, Windows) on: login, dashboard, incident detail,
  admin users, admin SLA.
- Review form labels/error announcements, contrast, 375/768/1280 layouts.
- Log every issue with severity in `docs/ACCESSIBILITY.md`; fix critical/serious ones.
- Acceptance: **0 critical / 0 serious** open, everything else documented; axe spec
  still 0 violations across the matrix:
  ```powershell
  corepack pnpm --filter @apps/api build
  corepack pnpm --filter @apps/web build
  corepack pnpm --filter @apps/web exec playwright test --config ../../playwright.config.ts tests/e2e/a11y.spec.ts
  ```

## 4. Demo environment + video - TODO

Files: `prisma/seed.ts` (or a new `prisma/seed-demo.ts`), `scripts/demo-reset.mjs` (new),
`docs/DEMO_SCRIPT.md`, `docs/screenshots/`.

- Realistic demo users (employee, agent, manager, admin) and incident/asset/KB/SLA data.
- One-command reset that is idempotent and refuses production:
  ```powershell
  corepack pnpm db:seed
  node scripts/demo-reset.mjs --force   # after it exists
  ```
- Walk through: create -> assign -> AI classify/recommend -> SLA tracking -> analytics.
- Record the 3-5 minute video (manual step); never expose real credentials/PII.
- Acceptance: reset reproduces the same demo state; video linked in README; the
  seeded passwords come from env (`SEED_*_PASSWORD`), never hardcoded.

## 5. Independent security validation - BLOCKED (external), do what can be done now

Files: `docs/security/THREAT_MODEL.md`, `docs/audit/SECURITY_AUDIT.md`,
`scripts/security-checks.mjs`, `scripts/permission-matrix.mjs`,
`scripts/multi-instance-check.mjs`, `scripts/smtp-sink-test.mjs`,
`scripts/backup-db.mjs`.

Already verified: security-checks 22/22, permission matrix, refresh rotation + reuse,
upload containment/spoofing suites, backup/restore, local SMTP sink. Remaining:
- Redis failover/recovery (needs a replica or a second host):
  ```powershell
  node scripts/multi-instance-check.mjs
  ```
- Real SMTP delivery (needs provider credentials) - blocker.
- Independent pen test / reviewer - blocker; publish a sanitized report when done.
- Acceptance: every item above has a recorded PASS or an explicit BLOCKED reason;
  findings fixed and re-verified with `node scripts/security-checks.mjs`.

## 6. Production deployment proof - BLOCKED (host/secrets)

Files: `docker-compose.prod.yml`, `ops/k8s/`, `ops/prometheus/alerts.yml`,
`.github/workflows/deploy.yml`, `docs/deployment.md`, `docs/observability.md`.

- Deploy to a staging host and capture evidence for: successful deploy, health/readiness,
  graceful shutdown, a **Prometheus alert actually firing**, rollback, multi-instance.
  ```powershell
  docker compose config
  promtool check rules ops/prometheus/alerts.yml
  kubectl kustomize ops/k8s
  ```
- Acceptance: a staging run record (logs/screenshots) linked from `docs/deployment.md`;
  `DEPLOY_ENABLED` workflow executed once. Never claim this from static validation.

## 7. Multi-tenancy spike - only if the goal is SaaS

Files: new `docs/adr/0010-multi-tenancy.md`, additions to `docs/security/THREAT_MODEL.md`.
- Design only: tenant isolation, tenant-scoped queries, authorization, audit, storage,
  migration strategy. Keep it separate from the single-organization product.
- Acceptance: ADR reviewed and a decision recorded; no production code changed.

---

## Definition of Done (per task)

1. Change implemented and built: `corepack pnpm --filter @apps/api build` and, for web
   changes, `corepack pnpm --filter @apps/web build`.
2. Tests executed, not assumed: `corepack pnpm --filter @apps/api test`.
3. Evidence committed: report/script/screenshot linked from the docs.
4. `docs/IMPLEMENTATION_STATUS.md` updated with the measured result (or the blocker).
5. No new ITSM features, no unverified claims.

## Recommended order for the next three sessions

1. **Session A:** 2.1 model sweep (small models) -> decide the AI ceiling with data.
2. **Session B:** 3. Accessibility manual review + critical fixes.
3. **Session C:** 4. Demo data/reset script -> record the video.
