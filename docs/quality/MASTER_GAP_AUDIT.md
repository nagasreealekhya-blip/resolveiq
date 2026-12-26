# ResolveIQ - Master gap audit

Date: 2026-12-21. Audit only: no code, schema, dependency, CI or deployment change was made.
Classification: **VERIFIED** / **PARTIALLY VERIFIED** / **NOT IMPLEMENTED** / **NOT TESTED** /
**BLOCKED BY EXTERNAL RESOURCE**. Scores are self-assessments, not independent certification.

---

## 1. Architecture (self-score 9.0)

- **Existing implementation (updated 2026-12-22):** pnpm monorepo (`apps/web`, `apps/api`, `packages/shared`); controller -> service in every module; global `CommonModule` for Prisma/audit/notifications; 11 ADRs in `docs/adr/` incl. ADR 0011 (frontend modules); documented API and frontend module templates in `docs/architecture.md`; shared contract package with workflow vocabulary consumed by both apps; frontend pilot modules `apps/web/modules/categories` and `apps/web/modules/workflows` with thin Next route wrappers; `docs/plans/ADMIN_FORMS.md` migration plan.
- **Verified evidence:** `architecture.spec.ts` (services never import controllers, `common/` never imports a feature module, controller `this.db` ledger empty, API cycle scan + detector self-test), `scripts/boundary-check.mjs` in CI (no web->API source, shared->app, E2E->API internals; 87 zone files, web graph 73 files / 0 cycles / 0 module-boundary violations), `scripts/shared-consumers.mjs` (14/14 shared exports imported by API + web; unit tests 6/6), `scripts/lib/import-graph.test.mjs` 6/6, script lib tests 60/60, API + web builds pass, ADR index, `docs/architecture.md`.
- **Missing functionality:** not every admin screen has migrated from the generic `CrudPage` to a domain module; API module template is documented/conventional rather than enforced by a generator/lint rule; per-module owner names beyond the template are not assigned in the document.
- **Known defects and risks:** remaining admin screens (users, teams, service catalog, priorities, permissions) hide domain rules in page configs; the shared-consumer check is static import analysis, so it proves consumption in source and successful builds, not runtime equality.
- **Files requiring changes:** `apps/web/app/(app)/admin/*`, `apps/web/components/Crud.tsx`, `docs/plans/ADMIN_FORMS.md`.
- **Dependencies:** none (local).
- **Recommended implementation:** migrate remaining domain-heavy admin pages per `docs/plans/ADMIN_FORMS.md`; add explicit module ownership in `docs/architecture.md` when teams are known; keep new cross-app vocabulary in `packages/shared` behind the two-consumer gate.
- **Automated tests required:** continued cycle/boundary/shared-consumer checks in CI; Playwright + a11y specs for each migrated admin page.
- **Manual verification required:** module-boundary review against the template.
- **Acceptance criteria:** every domain follows one documented template; an injected cycle fails CI; every shared contract has more than one consumer.
- **Classification:** core layering **VERIFIED**; cycle detection **VERIFIED** (API + web); shared-contract second consumer **VERIFIED** (static check + builds); per-domain frontend module migration **PARTIALLY VERIFIED**.

## 2. Backend (9.2)

- **Existing implementation:** DTO validation (`forbidNonWhitelisted`), RBAC guard, optimistic concurrency (`version` + 409), idempotency keys, transactional incident writes + history + audit, workflow executor with retries/dead-letter/idempotent replay, retention sweeps, SLA advisory lock.
- **Verified evidence (updated 2026-12-22):** 612 unit tests / 10 opt-in skipped / 622 total at the time of this audit (67 suites, coverage thresholds met; latest run 623/633), real-Postgres suite **10/10** on a migrated scratch DB (4 concurrency/rollback + 6 workflow atomicity/replay/retry: commit, rollback, concurrent dispatches, idempotent replay, `DEAD_LETTER` after 3 transient attempts, `FAILED` after one permanent attempt), version/idempotency probes, security checks 22/22, permission matrix, workflow unit suite 20/20.
- **Missing functionality:** automated transactional-consistency assertions across all remaining services; tests for partial failure across external boundaries beyond email; endpoint-by-endpoint audit matrix.
- **Known defects and risks:** workflow mutations now write audit + history atomically and are proven under real Postgres; audit coverage of other mutating endpoints is still verified by review/spot checks rather than an exhaustive matrix, and multi-external-boundary failures remain untested.
- **Files requiring changes:** other `*.service.ts` with side effects, `docs/audit/TRANSACTION_BOUNDARIES.md`.
- **Dependencies:** none.
- **Recommended implementation:** add an audit-coverage assertion per mutating endpoint; add transactional/fault-injection tests for other services with multi-step side effects.
- **Automated tests required:** full endpoint audit matrix; fault injection beyond email.
- **Manual verification required:** review of every mutating endpoint for authorization + audit.
- **Acceptance criteria:** no untracked business mutation, no inconsistent history after a transaction failure, every sensitive operation audited.
- **Classification:** workflow atomicity/audit/replay/retry **VERIFIED** (unit + real Postgres); broader backend **PARTIALLY VERIFIED** (remaining endpoint audit matrix and multi-boundary failure tests).

## 3. Frontend & UX (8.0)

- **Existing implementation:** 45 pages, design-system primitives (`ui.tsx`), command palette, dark mode, skeletons/empty/error+retry, focus-trapped dialogs, responsive layouts, SSE notifications with polling fallback.
- **Verified evidence:** axe-clean scans on ~26 routes (3 browsers for the original set), keyboard-only specs, dialog focus tests, 375/768/1280 overflow checks, visual baselines (opt-in), web build + lint clean.
- **Missing functionality:** full WCAG 2.2 AA audit; manual NVDA review; reduced-motion, zoom, high-contrast testing; remaining bespoke admin forms (users, teams, service catalog, priorities, permissions still use `CrudPage`; categories and workflows migrated to `apps/web/modules/*` on 2026-12-22).
- **Known defects and risks:** axe cannot judge focus order or announcement quality; a11y regressions are possible in new pages; SSE is in-process only (multi-instance needs pub/sub).
- **Files requiring changes:** `apps/web/components/ui.tsx`, `CrudPage.tsx`, `apps/web/app/(app)/admin/*`, `tests/e2e/a11y.spec.ts`, `docs/ACCESSIBILITY.md`.
- **Dependencies:** design decisions from milestone S1.1.
- **Recommended implementation:** A11Y audit -> fix critical/serious -> NVDA script -> regression spec; convert high-traffic admin pages to bespoke forms.
- **Automated tests required:** axe per route, keyboard flows, reduced-motion/zoom checks where automatable.
- **Manual verification required:** NVDA on Windows, keyboard-only walkthrough of every core workflow, 200% zoom, high contrast, reduced motion.
- **Acceptance criteria:** zero critical/serious defects; every core workflow operable without a mouse; manual audit recorded.
- **Classification:** automated a11y **VERIFIED**; manual audit **NOT TESTED**.

## 4. Database (8.8)

- **Existing implementation:** Prisma schema (40+ models), 9 migrations, rollback drill, automated restore verification, retention policy, justified indexes, advisory-locked SLA sweep, shared-state Redis abstraction.
- **Verified evidence:** `rollback-drill.mjs` PASS (40 tables / 7 migrations -> 0 -> 40 / 7), `restore-verify.mjs` 15/15 tables identical, 100k-row EXPLAIN review + aggregation rewrite, Redis outage/recovery unit tests, multi-instance check.
- **Missing functionality:** pool sizing based on measurements; connection-exhaustion test; Redis *failover* (needs a second host); backup retention policy; point-in-time recovery; migration compatibility tests; documented RTO/RPO.
- **Known defects and risks:** default pool was exercised but never tuned; backup files have no retention/verification schedule.
- **Files requiring changes:** `apps/api/src/prisma.service.ts`, `scripts/backup-db.mjs`, `scripts/restore-verify.mjs`, `docs/deployment.md`, `docs/retention.md`.
- **Dependencies:** staging host for PITR/failover (S3.3).
- **Recommended implementation:** measure pool saturation under the load ladder, set pool size, add exhaustion test; document RTO/RPO; schedule and rotate backups.
- **Automated tests required:** connection exhaustion, Redis restart, restore-verify in CI (scratch DB).
- **Manual verification required:** failover with a second host.
- **Acceptance criteria:** measured recovery from DB, cache and connection failures with no unexplained data loss.
- **Classification:** backup/restore/indexes **VERIFIED**; pool tuning, PITR, failover **NOT TESTED**; Redis failover **BLOCKED BY EXTERNAL RESOURCE**.

## 5. Security (8.5) — reconciled 2026-12-22

- **Existing implementation:** helmet, enforced CSP, cookie auth with rotating hashed refresh tokens, MFA + replay guard + step-up, account/IP throttling, RBAC, DTO validation, upload validation, audit trail, ZAP baseline, dependency audit, Dependabot, `SECURITY.md`, pen-test pack, edge rate limits (`ops/edge/nginx.conf`, `ops/k8s/ingress*.yaml`), CycloneDX SBOM (`docs/quality/sbom.cdx.json`), secret scanning in CI (working tree + history).
- **Verified evidence:** security-checks 22/22 + smoke PASS (2026-12-22), ZAP baseline (recorded in `docs/audit/SECURITY_VALIDATION.md`), `pnpm audit` 1 dev-only moderate, MFA bypass probes, IDOR/CSRF/SQLi probes; `ops-config-check.mjs` PASS + 7 edge tests + 3 webhook tests; SBOM drift check PASS (1,006 components) + 7 tests; secret scan 0 findings (416 working-tree files; 151 commits / 4,185,025 history patch bytes). CI runs real `nginx -t`, `promtool` and `amtool` (not executed locally: Docker daemon unavailable).
- **Missing functionality:** independent penetration test; signed image/SBOM provenance and attestations; live edge enforcement validation in staging; secret scanning excludes ignored files and is pattern-based rather than entropy-based.
- **Known defects and risks:** no independent review has ever been performed; ZAP baseline is not a pen test; edge limits are statically validated and wired for real `nginx -t` in CI, but live throttling under abuse traffic has not been measured on this host.
- **Files requiring changes:** `ops/`, `scripts/`, `.github/workflows/ci.yml`, `docs/security/PEN_TEST_PACK.md`.
- **Dependencies:** external tester (S4.1), staging (S3.3).
- **Recommended implementation:** commission the pen test; add signed image/SBOM attestations; exercise the edge limits under load in staging.
- **Automated tests required:** security regression suite extended per finding; dependency/SBOM gates.
- **Manual verification required:** independent pen test and retest.
- **Acceptance criteria:** independent report with no unresolved critical/high findings.
- **Classification:** implemented controls, SBOM generation and secret scanning **VERIFIED**; edge config **PARTIALLY VERIFIED** (live enforcement pending); independent verification **BLOCKED BY EXTERNAL RESOURCE**; provenance signing **NOT IMPLEMENTED**.

## 6. API & documentation (9.0) — reconciled 2026-12-22

- **Existing implementation:** versioned `/api/v1`, OpenAPI artifact drift-checked in CI (104 paths / 148 operations with success response schemas on all 148 and request schemas for 56 DTOs), Swagger, consistent `{data,meta}` envelope and error shape, runtime contract script with temporary fixtures, backward-compatibility gate, web consumer contract check, deprecation policy.
- **Verified evidence (2026-12-22):** `docs/openapi.json` regenerated cleanly; `scripts/web-contract.mjs` PASS (74 paths used, 0 undocumented); live `scripts/api-contract.mjs` on scratch DB PASS: 138/138 protected ops return 401 unauthenticated, 60/60 GETs pass with 0 skips, 4/4 temporary fixtures created+deleted, request schema validation 5/5, negative request-validation sweep 94/94 (61 ops reject unknown field, 33 reject missing required, all 400), response schema validation 70/70; `scripts/api-compat.mjs --base HEAD`: 148 -> 148 operations, 388 compatible additions, 0 breaking, 0 warnings; compat unit tests 15/15; `openapi.spec.ts` 11/11.
- **Missing functionality:** every mutating operation's success path is not executed against a live API (only login + 4 fixture writes are); a CHANGELOG distinct from release notes; consumer-driven contracts with examples.
- **Known defects and risks:** `web-contract` matches paths with dynamic segments as wildcards; runtime validation covers all GET success responses and selected writes, not all POST/PATCH/DELETE success responses. Fixed 2026-12-21: three GETs returned bare arrays (history, fulltext, AI similar) and an empty list produced `totalPages: null`.
- **Files requiring changes:** `scripts/api-contract.mjs`, `apps/api/src/openapi*.ts`, `docs/api-documentation.md`, `docs/CHANGELOG.md`.
- **Dependencies:** a running API + seeded DB (available).
- **Recommended implementation:** extend temporary fixtures to cover remaining write success paths; add a changelog.
- **Automated tests required:** per-path runtime contract, auth/authz matrix, deprecation window test.
- **Manual verification required:** review of breaking-change policy against a real change.
- **Acceptance criteria:** every documented endpoint has a verified runtime contract; API changes cannot silently break consumers.
- **Classification:** documentation/drift, schema declarations, backward-compatibility and live GET/auth contracts **VERIFIED**; exhaustive live write-path contract **PARTIALLY VERIFIED**.

## 7. AI (8.0)

- **Existing implementation:** heuristic classifier + priority severity rules, Ollama and OpenAI-compatible providers, Zod validation, heuristic fallback, injection defenses, KB grounding, accept/reject feedback, 417-case eval engine with deterministic dev/test split, 3-way train/val/test split, normalized duplicate control, calibration reporting (ECE), benchmark harness, evaluation dashboard.
- **Verified evidence (2026-12-25, 417-case set):** category 90.9% overall / **89.5% held-out**, macro F1 91.0% / 89.8%, priority exact 58.5% / 54.3%, severe recall 83.4% / 80.8%, ECE 9.1% - updated 2026-12-26: priority exact 63.3% / 54.9% (macro F1 66.6%), severe recall 84.8% / 80.8%, ECE unchanged, after collision-checked enterprise-scale + confirmed-active-threat severity wording was adopted under the held-out rule (zero new misclassifications in either half; "credential stuffing" excluded because it also labels a HIGH case; "data loss prevention" excluded from the data-loss token via negative lookahead); benchmark: no local model both usable and within 5 s; learned NB/centroid experiment failed held-out again on the expanded set (67.9% vs 89.5%).
- **Missing functionality:** confidence thresholds + human-review routing; OOD/ambiguous tests; hallucination rate; model versioning + regression gates; the proposed targets (>=90% held-out - currently 89.5%, macro F1 >=0.88 - met, priority F1 >=0.85, severe recall >=95%) - priority F1 and severe recall are **not met**.
- **Known defects and risks:** the 417 cases are hand-curated; held-out gains are noisy; live generation is not viable on this CPU; priority quality is moderate (exact 54.9% held-out - the remainder is MEDIUM/HIGH boundary judgement); duplicated keyword tokens act as implicit weights (removing them measured worse - a principled weighting pass is the follow-up).
- **Files requiring changes:** `apps/api/src/ai/ai-eval.dataset.ts`, `ai-eval.ts`, `ai-learned.ts`, `ai.service.ts`, `ai-benchmark.ts`, `docs/performance/ai-eval-report.md`.
- **Dependencies:** possibly faster inference hardware (external).
- **Recommended implementation:** expand the dataset with independent labels, dedupe, 3-way split, calibration curves, a priority-specific model, and a shipping gate that compares against the heuristic with confidence intervals.
- **Automated tests required:** leakage/duplicate tests, calibration metrics, OOD suite, regression gate.
- **Manual verification required:** human review of ambiguous cases and AI output.
- **Acceptance criteria:** documented held-out improvement with CIs and no privileged action; otherwise the heuristic stays.
- **Classification:** baseline + safety **VERIFIED**; quality targets **NOT IMPLEMENTED**; live generation **BLOCKED BY EXTERNAL RESOURCE (hardware)**.

## 8. Testing (9.0)

- **Existing implementation:** Jest (63 suites), Playwright 3-browser matrix, real-Postgres integration suite (opt-in), probes, security checks, permission matrix, Stryker on 2 services, CI e2e job.
- **Verified evidence:** 582 passed / 4 skipped; E2E ~146 passed / 37 skipped / 0 failed in the final regression; mutation 83.74% on `changes`/`sla`; integration 4/4 on real PG.
- **Missing functionality:** mutation across RBAC/auth/approvals/SLA/incidents; flake-rate tracking; deterministic E2E (hydration flakes under parallel load); fault injection; contract tests with response schemas.
- **Known defects and risks:** E2E timing sensitivity on this host; 37 skips are opt-in baselines + one platform case; mutation covers only 2 files.
- **Files requiring changes:** `apps/api/stryker.config.json`, `playwright.config.ts`, `tests/e2e/helpers.ts`, `tests/e2e/*.spec.ts`.
- **Dependencies:** none.
- **Recommended implementation:** expand mutation scope, record flake rates over repeated runs, isolate tests from shared state, add fault injection.
- **Automated tests required:** the above.
- **Manual verification required:** triage of every skipped test.
- **Acceptance criteria:** >=90% line coverage on critical modules, >=85% mutation, 100% release-critical E2E over repeated runs, zero unexplained skips.
- **Classification:** coverage/E2E matrix **VERIFIED**; mutation breadth and flake tracking **PARTIALLY VERIFIED**.

## 9. Performance (8.5)

- **Existing implementation:** load ladder script with budgets, nightly load workflow, analytics cache, SQL aggregation, 100k dataset, EXPLAIN review, metrics.
- **Verified evidence:** 25/50/100 concurrency 0 errors (p95 916/1466/2276 ms), cache improved p95 to ~1324 ms, nightly budget gate PASS/FAIL verified.
- **Missing functionality:** per-endpoint budgets; pool tuning; cache hit/miss metrics; background analytics jobs; 200/500 concurrency; soak, spike, degradation tests; memory/CPU profiles.
- **Known defects and risks:** analytics remains the slowest path (~0.7-0.9 s avg); p95 at 100 users is ~2 s, far above the proposed 500 ms target; no capacity claim beyond this host.
- **Files requiring changes:** `scripts/load-test-auth.mjs`, `analytics.service.ts`, `common/metrics.ts`, `.github/workflows/load-nightly.yml`, `docs/performance/benchmark.md`.
- **Dependencies:** a realistic host for capacity claims.
- **Recommended implementation:** instrument per-route latency budgets, profile analytics, add cache metrics and background aggregation, run soak/spike ladders.
- **Automated tests → measurements required:** repeatable ladder at 25/50/100/200/500, 30-min soak, spike.
- **Manual verification required:** review of profiles.
- **Acceptance criteria:** ordinary API p95 <=500 ms, p99 <=1 s, <=0.1% errors, stable 100-user workload, no leak in soak - only if measured.
- **Classification:** measured ladder **VERIFIED** (25/50/100; extended to 200/500 on 2026-12-23 with 0 errors at both levels, ~186 rps saturation); targets **NOT MET**; 30-minute soak **VERIFIED** single-instance (2026-12-26: 234,700 requests, 0 errors, no leak signal - `docs/verification/soak-30min-2026-12-26.md`); multi-instance soak pending.

## 10. DevOps (8.0)

- **Existing implementation:** multi-stage Dockerfiles, prod compose, K8s manifests, CI build/scan, GHCR deploy workflow with rollback, Docker stack verified locally, production-mode run verified locally.
- **Verified evidence:** `docker compose` fresh stack healthy (migrate/seed/login), Trivy gate green in CI, `kubectl kustomize` renders 12 resources, deploy workflow defined.
- **Missing functionality:** real staging host, DNS/TLS, secret manager, executed SSH deployment, rollback on a real host, restore there, restart/reboot tests, deployment-failure recovery, full release checklist.
- **Known defects and risks:** `deploy.yml` has **never executed**; rendering manifests is not running a cluster; local Docker is not production.
- **Files requiring changes:** `.github/workflows/deploy.yml`, `docker-compose.prod.yml`, `ops/k8s/*`, `docs/deployment.md`.
- **Dependencies:** staging server, domain, secrets (external).
- **Recommended implementation:** provision staging, wire secrets, execute the workflow, test rollback/restore/reboot, document the runbook.
- **Automated tests required:** CI deploy to staging on a tagged release; rollback job.
- **Manual verification required:** disaster-recovery drill.
- **Acceptance criteria:** a real, repeatable deployment with verified rollback and restore.
- **Classification:** **BLOCKED BY EXTERNAL RESOURCE** for the real-host verification; local Docker **VERIFIED**.

## 11. Observability (8.5) — reconciled 2026-12-22

- **Existing implementation:** Prometheus metrics, OTel tracing with DB spans, Grafana dashboard + provisioning, 5 existing alert rules + 7 SLO recording rules/3 burn-rate alerts, Alertmanager routing/inhibition + local webhook sink, SLO definitions and on-call runbook (`docs/operations/SLO.md`), live alert-firing evidence, structured logs with correlation/trace ids, probes, graceful shutdown.
- **Verified evidence:** `ResolveIQApiDown` fired live (recorded), existing `promtool` checks pass, trace spans observed; 2026-12-22: `ops-config-check.mjs` PASS (edge zones, 7 SLO recording rules/3 alerts, Alertmanager receiver), `scripts/lib/ops-config.test.mjs` 7/7 and `alert-webhook.test.mjs` 3/3; compose `observability` profile includes Prometheus/Grafana/Alertmanager/webhook sink; CI runs `promtool check config`/`check rules` and `amtool check-config`.
- **Missing functionality:** live alert delivery to an external on-call channel (repository routes to a validated local webhook sink); measured 30-day SLO history and weekly reports; Redis/queue alerts; Grafana deployment annotations; simulated incident/tabletop drill.
- **Known defects and risks:** alerts are routed and the local sink validates payloads, but real delivery and SLO measurement history have not been demonstrated in staging (Docker daemon unavailable locally, so live compose validation was not executed here).
- **Files requiring changes:** `ops/alertmanager/*`, `ops/prometheus/slo-rules.yml`, `ops/grafana/*`, `scripts/alert-webhook-sink.mjs`, `docs/operations/SLO.md`, `docs/observability.md`.
- **Dependencies:** a real notification channel (email/Slack/paging) and staging.
- **Recommended implementation:** point Alertmanager at a real channel, run a tabletop incident drill and record it in `docs/operations/SLO.md`, collect SLO reports over a real window.
- **Automated tests required:** alert rule lint; an end-to-end alert delivery test in staging.
- **Manual verification required:** delivery to the channel; incident drill.
- **Acceptance criteria:** alerts delivered end to end and SLOs measured over a reporting window.
- **Classification:** metrics/alerts/SLO definitions and routing config **VERIFIED** (static + unit); local live delivery and measured SLOs **NOT TESTED** (wired in CI/staging).

## 12. Documentation (8.8) — reconciled 2026-12-22

- **Existing implementation:** `PROJECT_GUIDE.md` entry point, ADRs (incl. 0011 frontend modules), API/DB/security/testing/deployment/observability/retention docs, `docs/operations/SLO.md` (SLOs + alert runbook), `docs/plans/ADMIN_FORMS.md`, OpenAPI artifact, eval and benchmark reports, release notes, **generated evidence** (`docs/quality/EVIDENCE.md`/`EVIDENCE.json`), **full configuration reference** (`docs/configuration.md`), archived historical reports under `docs/history/` with index.
- **Verified evidence (2026-12-22):** `scripts/evidence.mjs --write` generates the evidence artifact from the real Jest + coverage artifacts plus deterministic repository checks (OpenAPI stats, script tests, docs links, shared contracts, web import graph, SBOM); `--check` executed locally **PASS** (API 612 passed / 10 opt-in skipped / 622 total, coverage 91.87/78.78/85.47/94.58, script 69/69 across 11 files, docs 61 links / 64 files, OpenAPI 148 operations, SBOM 1,006 components) and wired into CI after the coverage run as a strict drift gate; builder logic unit-tested (`evidence.test.mjs` 5/5). `scripts/docs-check.mjs` validates 61 relative links across 64 Markdown files and 45/45 `.env.example` variables against `docs/configuration.md` (link logic `docs-links.test.mjs` 2/2, env gate `env-reference.test.mjs` 2/2). All 8 superseded historical reports are archived under `docs/history/` (index + archive banners), resolving the four recorded documentation contradictions. OpenAPI is generated from code and drift-checked.
- **Missing functionality:** execution of the new CI evidence gate on a real runner; read-through by someone unfamiliar with the project; live-environment numbers (E2E matrix, staging) intentionally stay in the verification register and are not part of the generated artifact.
- **Known defects and risks:** the generated artifact covers deterministic repository checks plus the API suite only - quoting it as proof of live/external claims would be wrong (those remain per-claim rows in `VERIFICATION_REGISTER.md`).
- **Files requiring changes:** none for the current scope.
- **Dependencies:** none (local); a runner for the CI gate.
- **Recommended implementation:** keep regenerating EVIDENCE.md with the same command after each pass; let CI catch drift.
- **Automated tests required:** link check (exists), env-reference gate (exists), evidence drift check (exists).
- **Manual verification required:** read-through by someone unfamiliar with the project.
- **Acceptance criteria:** documentation claims are checked against implementation/CI evidence.
- **Classification:** generated evidence + drift gates + archive **VERIFIED** (locally executed; CI runner execution pending); unfamiliar-reader review **NOT TESTED**.

## 13. Portfolio (7.5)

- **Existing implementation:** README with screenshots, case study, demo script, AI/performance evidence, disclosure policy, demo seed/reset scripts.
- **Verified evidence:** 11 screenshots, `docs/PORTFOLIO_CASE_STUDY.md`, `docs/DEMO_SCRIPT.md`, `scripts/demo-reset.mjs` reproducible fingerprint.
- **Missing functionality:** public demo, domain/HTTPS, restricted demo accounts policy for public use, walkthrough videos, public roadmap/release history, "implemented vs independently verified" page.
- **Known defects and risks:** no one can use the product without checking out and running it; the README documents dev demo credentials, which must never reach a public deployment.
- **Files requiring changes:** `README.md`, `docs/PORTFOLIO*`, `scripts/demo-reset.mjs`, deployment config.
- **Dependencies:** staging/public host, video recording (external).
- **Recommended implementation:** deploy a hardened demo, record the two videos, publish the evidence register and case study.
- **Automated tests required:** demo smoke test + permission restriction test for demo accounts.
- **Manual verification required:** a recruiter-style walkthrough without assistance.
- **Acceptance criteria:** a stranger can open it, understand it, use it and verify the claims.
- **Classification:** assets **PARTIALLY VERIFIED**; public demo and videos **BLOCKED BY EXTERNAL RESOURCE**.

---

## Documentation contradictions found (to reconcile)

> **Resolution (2026-12-22):** all four rows below are resolved. Counts are now generated from real command output into `docs/quality/EVIDENCE.md` (CI drift gate), dated runs are quoted with their date and scope, the AI headline carries its held-out caveat in README/testing.md, and the stale trackers are archived under `docs/history/`. The table is kept for the record.)

| # | Contradiction | Where | Truth |
|---|---|---|---|
| 1 | Unit test count 548 vs 582 | `README.md:45`, `docs/testing.md:3`, `docs/PROGRAM_ENTERPRISE_GRADE.md:81` vs `docs/IMPLEMENTATION_STATUS.md` | 582 passed / 4 skipped / 63 suites (2026-12-21 run) |
| 2 | E2E "186 tests: 149 passed" vs "146 passed / 37 skipped / 0 failed" | README:54, PROJECT_GUIDE:49, testing.md:10, RELEASE_NOTES:37 vs IMPLEMENTATION_STATUS final regression | Both were real runs on different dates; docs must quote date + run, not a bare number |
| 3 | AI 82.2% quoted without its held-out caveat in some summaries | `MILESTONES_10_10.md:18` (also names 73.7%) vs portfolio snippets | 82.2% includes the tuning half; 73.7% is held-out |
| 4 | Milestone tracker says 2/10 done | `docs/MILESTONES_10_10.md` | Several further milestones have since been completed (architecture, testing) - tracker is stale |
| 5 | Docker/local production-mode presented alongside real deployment | README / IMPLEMENTATION_STATUS | Real-host deployment has never executed |
| 6 | "Platform" naming vs single-organization scope | README title vs `SAAS_ASSESSMENT.md` | Multi-tenancy is design only |
