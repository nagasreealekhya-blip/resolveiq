# ResolveIQ → 10/10: Upgrade Program

Status: **active** · Branch: `main` (upgrade work merged 2026-12-19) · Started 2026-12-18

> **Historical snapshot (archived).** Superseded by `docs/quality/MASTER_10_OF_10_ROADMAP.md`, `docs/quality/ACCEPTANCE_CRITERIA.md` and `docs/quality/VERIFICATION_REGISTER.md`; see `docs/history/README.md`.

A 10/10 is not "more code": it is the acceptance criteria below, met with reproducible
evidence. Status values: `DONE`, `IN PROGRESS`, `BLOCKED` (needs an external input),
`ACCEPTED` (limit documented and deliberately accepted).

## Evidence rules
- Every claim cites a command, CI run or report that another person can reproduce.
- Tests must actually run; "implemented but unverified" is never `DONE`.
- Verification order follows dependencies (security → backend → data → frontend/AI → ops).

## 1. Architecture and design
Criteria: every module is controller → service; one API envelope; OpenAPI artifact published.
- [x] Extract services for all named modules — incidents, SLA+KB, assets/risks, users (2026-12-18), then notifications, problems, service-catalog, categories, priorities, permissions, audit-log reads, infrastructure, service-request flows, AI endpoints and MFA guards (2026-12-19). `architecture.spec.ts` enforces the rule with an explicit ledger that is now empty (auth flows moved into `AuthService`)
- [x] Standardize list responses to `{data, meta}` across all endpoints (2026-12-18: permissions/roles/teams/categories/priorities/SLA policies+holidays/KB categories/AI predictions/auth sessions/incidents-related converted + web consumers updated)
- [x] Publish generated `openapi.json` as a CI artifact (committed `docs/openapi.json`, CI regenerates + drift-checks + uploads; 98 paths)
- [x] Remove `packages/config` (empty stub deleted 2026-12-18; Dockerfiles/lockfile updated)
- [x] ADR for each boundary decision (docs/adr/0001-0009: monorepo, stack, cookie auth, DB-reloaded permissions, single-org, service layer, AI advisory, concurrency/idempotency, observability)
Evidence: controllers ≤150 lines, dependency diagram, ADRs.

## 2. Backend engineering
Criteria: transactions on every multi-write path; no lost updates; idempotent sensitive POSTs.
- [x] Optimistic concurrency on incident/request/change/asset/risk updates (version guard + 409; DB probe + P2025 unit tests, 2026-12-18)
- [x] Idempotency keys for approve/create-request (DB-backed store + `@Idempotent()` interceptor on SR create/approve + Change create/approve; live probe PASS, 2026-12-18)
- [x] Concurrency and rollback integration tests (`integration-db.spec.ts` against real Postgres: version-race, P2025→409, rollback, idempotency race; CI step added, 2026-12-18)
Evidence: tests that fail on a deliberately broken guard.

## 3. Frontend and UX
Criteria: domain-specific forms, consistent loading/empty/error states, manual a11y review.
- [x] Relationship selector retry state instead of raw-ID fallback (`LookupInput` shows an inline error + Retry, 2026-12-18)
- [x] Skeletons/empty states standardized; destructive-action confirmation (`Skeleton` in CrudPage + incident list; `ConfirmDialog` replaces `window.confirm`, names the record, 2026-12-18)
- [x] Keyboard-only walkthrough; responsive checks at 3 breakpoints (E2E `ux.spec.ts`: keyboard-only flows + 375/768/1280 overflow; manual screen-reader review still open under Milestone 5)
Evidence: notes + screenshots per breakpoint, E2E per workflow.

## 4. Database
Criteria: indexes justified by query plans; no N+1 in hot paths; migration rollback drill.
- [x] `EXPLAIN ANALYZE` review on a generated 100k-incident dataset (`scripts/gen-dataset.mjs` + `explain-hot-queries.mjs`, findings in `docs/performance/benchmark.md`)
- [x] SQL aggregation for analytics; groupBy for workload/scorecards (overview single FILTER-aggregate + date_trunc trend; scorecards one GROUP BY — 2026-12-18)
- [x] Migration upgrade + rollback drill; retention policy documented (rollback drill `scripts/rollback-drill.mjs` PASS on scratch `resolveiq_rollback`; policy `docs/retention.md` + `RetentionService`, 2026-12-18)
Evidence: before/after plan excerpts, dataset generator script.

## 5. Auth and security
Criteria: threat model, per-role authorization matrix, zero high/critical advisories.
- [x] Atomic password-reset redemption
- [x] Atomic refresh rotation
- [x] Per-account failed-login throttling
- [x] Explicit any-of permission semantics
- [x] Threat model (`docs/security/THREAT_MODEL.md`)
- [x] Authorization matrix in CI (`scripts/permission-matrix.mjs`, 20 endpoints × 4 roles + invariants)
- [x] Nest 11 upgrade (clears the `@nestjs/core` + `file-type` advisories; verified 2026-12-18: build + the full unit suite at the time (205) + live security-checks 22/22 + health/Swagger 200)
- [ ] Live Redis failover test
- [x] Prompt-injection and upload-fuzz tests (`ai-injection.spec.ts`: schema-validity, no payload echo, provider distrust, chat write-surface; `incident-upload.spec.ts`: mime/ext spoofing, traversal stored-names — 2026-12-18)
- [ ] External validation: ZAP baseline DONE (0 failures / 64 pass / 4 reviewed warnings); independent reviewer pen test pending (BLOCKED: external)
Evidence: matrix output, ZAP report, remediation log.

## 6. API design and documentation
- [x] UUID/date/length constraints on all DTOs (+ `forbidNonWhitelisted: true`, 2026-12-18)
- [x] OpenAPI spec artifact + contract tests (CI regenerate + `git diff --exit-code` drift check)

## 7. AI engineering
Criteria: per-class precision/recall/F1, provider comparison, injection suite, human approval.
- [x] 300–500 labeled cases incl. ambiguous ones; confusion matrix (304 cases; per-class P/R/F1 in `docs/performance/ai-eval-report.md`)
- [x] Heuristic vs Ollama comparison with latency/fallback recorded (2026-12-20: `AI_EVAL_OLLAMA=1`, qwen2.5:3b, 3 cases, AI_TIMEOUT_MS=120000 -> 3/3 valid answers, 0 fallbacks, avg generation **45.5 s** on this CPU; the sample is too small for quality claims, but the latency confirms the 5 s interactive timeout falls back. `docs/performance/ai-eval-report.md`)
- [x] KB-grounded recommendations (authorized content only)
- [x] Prompt-injection tests (`ai-injection.spec.ts`)
Evidence: `pnpm ai:eval` report committed under `docs/performance/`.

## 8. Testing and QA
- [x] Integration tests against real Postgres in CI (build job runs `integration-db.spec.ts` after migrate+seed, 2026-12-18)
- [x] Cross-browser E2E (Chromium + Firefox + WebKit; 107 passed / 1 skipped, 2026-12-19)
- [x] Nightly load test with p50/p95/p99 budgets (`.github/workflows/load-nightly.yml`; budgets enforced by `scripts/load-test-auth.mjs`, verified locally pass/fail, 2026-12-19)
Evidence: CI badges, coverage ratchet, load report.

## 9. Performance and scalability
- [x] S3-compatible object storage (S3 path-style when `S3_BUCKET` is set; live-verified, Phase 6)
- [x] Distributed-safe SLA scheduler (transaction-scoped Postgres advisory lock + multi-instance verification)
- [x] Published benchmark on a stated dataset/hardware (`docs/performance/benchmark.md`, 100k incidents; load ladder)
Evidence: multi-instance test, load report.

## 10. DevOps and CI/CD
- [x] Docker image build verified in CI; Trivy scan (both images built and scanned with a HIGH/CRITICAL gate in the green run #104, 2026-12-19)
- [x] Deploy workflow with rollback (`.github/workflows/deploy.yml`: GHCR publish → migrate → SSH deploy → readiness check → rollback to the previous tag); a staging execution record is still pending (`DEPLOY_ENABLED` + environment secrets)
- [x] Full Docker stack re-verified locally (fresh compose stack: migrate → seed → api/web healthy; `docs/deployment.md`)
Evidence: pipeline runs, deploy record.

## 11. Observability and reliability
- [x] Prometheus metrics + readiness/liveness probes (dependency-free registry, `/api/v1/metrics` token-gated, `/health/live` + `/health/ready`, 2026-12-18)
- [x] OpenTelemetry traces (OTLP exporter; HTTP/Express/Prisma spans; correlation IDs)
- [x] Alert rules (`ops/prometheus/alerts.yml`; `promtool check rules` passes; `ResolveIQApiDown` fired live 2026-12-20 - `docs/verification/alert-firing-2026-12-20.md`)
- [x] Graceful shutdown (`enableShutdownHooks` → Prisma disconnect + scheduler/retention timers cleared, 2026-12-18)
Evidence: dashboard screenshots, staged alert firing.

## 12. Documentation
- [x] Current-state docs regenerated from code; historical reports marked as snapshots (`docs/PROJECT_GUIDE.md` is the entry point; dated reports banner-marked)
- [x] Architecture, data-flow, deployment, security diagrams current (`docs/architecture.md` Mermaid diagrams, `docs/observability.md`, `docs/security/THREAT_MODEL.md`)
- [x] Fresh-clone setup verified (2026-12-20: clean worktree + fresh node_modules + fresh database; install → migrate deploy → seed → build → boot → health → login all pass). The walkthrough docs now include the required shared-package build. A different physical machine remains external.
Evidence: clean-clone walkthrough.

## 13. Portfolio and interview readiness
- [x] 30-second README pitch; screenshots per module (`docs/screenshots/`, embedded in README)
- [ ] 3–5 minute demo video (script ready in `docs/DEMO_SCRIPT.md`; recording is a portfolio step)
- [x] Case study with trade-offs and honest limitations (`docs/PORTFOLIO_CASE_STUDY.md`)
- [x] Published AI and performance reports (`docs/performance/ai-eval-report.md`, `docs/performance/benchmark.md`)
Evidence: links in README.

## Delivery order
1. Security correctness + evidence (current)
2. Backend extraction + concurrency
3. Data/performance on a large dataset
4. Frontend UX + manual a11y
5. AI evaluation depth
6. Ops: storage, scheduler, observability, Docker/staging
7. Portfolio assets + external validation

## Blockers requiring external input
- Docker engine on this host (image build/stack verification).
- SMTP provider credentials (real delivery).
- A second machine/instance for Redis failover and multi-replica tests.
- Independent reviewer for pen test and manual accessibility audit.
- Product decision: single-organization (document boundary) vs multi-tenant SaaS (separate project).

