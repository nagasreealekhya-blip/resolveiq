# ResolveIQ - Master 10/10 roadmap

Status: **planning document** (2026-12-21; Phase 0 reconciled 2026-12-22; Task 1 pilot evidence recorded 2026-12-22). Nothing here is a claim that a target has been reached.
Companion documents: `MASTER_GAP_AUDIT.md` (what exists vs what is missing), `ACCEPTANCE_CRITERIA.md`
(the measurable bar per area), `VERIFICATION_REGISTER.md` (claim-by-claim status).

## What "10/10" means in this project

A 10 is **not** "every checklist item was implemented". An area scores 10 only when all three hold:

1. **Comprehensive evidence** - automated tests or measurements cover its normal, error and
   concurrency paths, and the evidence is reproducible from the repository.
2. **Independent verification where appropriate** - a pen test, a manual accessibility audit or a
   real-host deployment exists as a report from someone other than the author. A local pass can
   never substitute for these.
3. **No known material gaps** - remaining issues are recorded, triaged and accepted, not hidden.

Scores are self-assessments unless a document in the register says otherwise. External items stay
`BLOCKED BY EXTERNAL RESOURCE` until real evidence exists - a "perfect" score is never manufactured.

## Fixed constraints

- Keep the existing architecture: pnpm monorepo, Next.js 15/React 19, NestJS 11, Prisma 5 + PostgreSQL.
- Improve incrementally; no rewrite. Do not remove working features or weaken tests/security.
- One milestone at a time: implement -> test -> regress -> review -> document -> commit.
- Single-organization product. Multi-tenancy is design-only (`docs/adr/0010-multi-tenancy.md`) and
  must not be claimed as delivered.

## Stages and milestones

### Stage 1 - Engineering completion (architecture, backend, API, database, documentation)

| # | Milestone | Depends on | Exit gate |
|---|---|---|---|
| S1.1 | Module architecture template + domain-specific admin forms plan | - | Template documented and applied to at least one admin page |
| S1.2 | Second consumer of shared contracts (extension-point proof) | S1.1 | A second package/app imports the shared contract and builds |
| S1.3 | Architecture fitness tests: dependency direction, module isolation, **circular dependency detection** | S1.1 | New failing test when a cycle is injected |
| S1.4 | Audit event + transactional history for every workflow incident mutation | - | Tests prove history/audit atomicity under failure |
| S1.5 | Concurrent workflow action + version-conflict tests; retry exhaustion, dead-letter recovery, idempotent replay | S1.4 | All pass against real Postgres where needed |
| S1.6 | Runtime request/response contract tests for all OpenAPI paths | - | Every documented path validated against a live API |
| S1.7 | Connection-pool sizing, exhaustion tests, Redis restart/recovery tests | - | Measured pool config + outage tests |
| S1.8 | Documentation single source of truth + automated evidence generation | S1.6 | Counts generated from CI artifacts; no manual drift |

### Stage 2 - Product quality (frontend, testing, AI)

| # | Milestone | Depends on | Exit gate |
|---|---|---|---|
| S2.1 | WCAG 2.2 AA audit + manual NVDA review + keyboard/zoom/reduced-motion/contrast checks | S1.1 | No unresolved critical/serious defects; report recorded |
| S2.2 | Mutation testing across critical domains (RBAC, auth, approvals, SLA, incidents) | - | >=85% mutation score in critical modules |
| S2.3 | Deterministic E2E: remove timing dependencies, track flake rate, serial + parallel runs | S2.2 | Repeated runs with 0 unexplained failures |
| S2.4 | AI quality program: larger/no-leak dataset, train/val/test, calibration, priority model, regression gates | - | Held-out metrics reported with confidence intervals |

### Stage 3 - Production readiness (performance, security, DevOps, observability)

| # | Milestone | Depends on | Exit gate |
|---|---|---|---|
| S3.1 | Per-endpoint latency budgets; analytics optimization; soak, spike, 200/500-concurrency tests | S1.7 | Published repeatable benchmark |
| S3.2 | Edge rate limiting, SBOM, provenance, container/secret scanning, pen-test preparation | S2.1 | Pre-engagement evidence pack complete |
| S3.3 | Staging host: DNS/TLS, secret manager, PG/Redis persistence, real deploy, rollback, restore | S1.7 | Executed deployment with recorded rollback |
| S3.4 | Alertmanager delivery, SLIs/SLOs, error budget, deployment annotations, runbooks, simulated incident | S3.3 | Alert delivered and incident drill recorded |

### Stage 4 - External verification

| # | Milestone | Depends on | Exit gate |
|---|---|---|---|
| S4.1 | Commission independent penetration test and remediate findings | S3.2 | Independent report; no open critical/high |
| S4.2 | Independent accessibility retest | S2.1 | Independent sign-off |
| S4.3 | Verify staging recovery, alert delivery and deployment evidence | S3.3, S3.4 | Evidence register updated to VERIFIED |

### Stage 5 - Portfolio launch

| # | Milestone | Depends on | Exit gate |
|---|---|---|---|
| S5.1 | Public demo (domain, HTTPS, restricted demo accounts, resettable synthetic data) | S3.3, S4.1 | Public URL + safe demo policy |
| S5.2 | 5-8 min product walkthrough + 2 min architecture walkthrough | S5.1 | Videos published |
| S5.3 | Case study, diagrams, evidence, public roadmap/release history, disclosure policy | All | A recruiter can verify claims unaided |

## Master task tracker (16 tasks, mirrors the request)

| # | Task | Stage | Status |
|---|---|---|---|
| 1 | Module-specific frontend architecture + second-consumer extension proof | 1 | PARTIAL (2026-12-22: ADR 0011 + frontend module template; all admin forms listed as "Next" in `docs/plans/ADMIN_FORMS.md` are migrated (`categories`, `workflows`, `priorities`, `users`, `teams`, `service-catalog`, `permissions`); workflow vocabulary in `@resolveiq/shared` consumed by API + web; `scripts/shared-consumers.mjs` PASS 14/14; web cycle + module-boundary fitness checks in `boundary-check.mjs`; 69/69 script unit tests; API suite 612 passed / 10 skipped; Chromium E2E on a production build 51 passed / 12 skipped / 0 failed. Remaining: `sla`, `roles`, `audit-logs`, `settings` are candidate modules, and the full 3-browser E2E matrix was not rerun) |
| 2 | Transactional audit coverage for all workflow mutations | 1 | DONE (2026-12-22: audit in the mutation tx; unit 20/20 + real-PG suite 10/10 covering commit atomicity, rollback, concurrent dispatch race, idempotent replay, retry exhaustion -> `DEAD_LETTER` and permanent error -> `FAILED`) |
| 3 | Runtime response-contract tests for all OpenAPI paths | 1 | DONE (2026-12-22: 148/148 response schemas + 56 request DTO schemas; live contract PASS on a scratch DB: 138/138 auth, 60/60 GETs with 0 skips and temp fixtures, 68/68 request validations, 94/94 negative request-validation rejections (61 ops unknown-field + 33 ops missing-required -> 400), write-path sweep 85/85 documented non-GET operations executed with chained fixtures and 161/161 responses validated against the declared schemas - MFA lifecycle, approvals by designated approver, notification read/delete included. Remaining by design: 3 non-JSON operations (SSE stream, metrics text, binary download) are schema-typed by media type, not JSON-validated) |
| 4 | Connection-pool, Redis failure and recovery testing | 1 | PARTIAL (2026-12-22: pool measured live - peak 21 of default 25 connections at 100-concurrency load with 0 errors, `max_connections=100` so multi-instance needs an explicit `connection_limit` or PgBouncer; saturation → P2024 → 503 reproduced. Redis outage/recovery unit-tested. Redis failover still needs a second host) |
| 5 | Remove conflicting reports, automate evidence generation | 1 | DONE for the local scope (2026-12-22: `scripts/evidence.mjs` generates `docs/quality/EVIDENCE.md`/`EVIDENCE.json` from the real Jest + coverage artifacts plus deterministic repository checks - OpenAPI stats, 69/69 script tests, docs links, shared contracts, web import graph, SBOM - and `--check` is a strict CI drift gate, executed locally PASS; 8 superseded historical reports archived under `docs/history/` with index + banners, resolving all four recorded documentation contradictions; `docs/configuration.md` documents 45/45 env variables and is CI-gated. Remaining: the CI runner has not executed the new gate yet, and live-environment results such as the E2E matrix deliberately stay in the verification register because they cannot be regenerated deterministically) |
| 6 | WCAG 2.2 AA + manual NVDA audit | 2 | TODO |
| 7 | Expand mutation coverage, stabilize repeated E2E runs | 2 | PARTIAL (2026-12-23: E2E flake tracking automated and one measured flake fixed (5 subsequent Chromium runs 0 flaky/0 failed); mutation now covers 7 files, all >=85%: SLA 99.23% (from 77.69%), sanitize 91.30%, TOTP 88.78%, MFA crypto 88.57%, step-up 87.76%, changes 87.76%, risk-scoring 87.67%. Remaining: the large auth/RBAC/approvals/incidents services are not mutated) |
| 8 | Improve held-out classification, priority and calibration | 2 | PARTIAL (2026-12-23: calibration now measured (ECE 17.5%, bucket table) and a train/val/test split + normalized dedupe with conflict flagging are implemented and unit-tested; held-out category 73.7%, exact priority 61.0% and severe recall 76.0% remain below the acceptance targets) |
| 9 | Optimize analytics, realistic load and soak testing | 3 | TODO |
| 10 | Edge rate limiting, security hardening, pen-test prep | 3 | PARTIAL (2026-12-22: edge nginx + K8s ingress limits statically checked, `nginx -t` wired in CI; SBOM generated + drift gate/artifact; secret scan working tree + full history; pen-test pack updated; live edge enforcement and independent pen test pending) |
| 11 | Provision staging, execute deployment, rollback and restore | 3 | BLOCKED BY EXTERNAL RESOURCE (host/secrets) |
| 12 | Alertmanager, delivery tests, SLOs and runbooks | 3 | PARTIAL (2026-12-23: Alertmanager routing/inhibition + validated local webhook sink, 7 recording rules + 3 burn-rate alerts, 8 operational alerts incl. Redis/workflow with runbooks, SLO report generator + synthetic local drill; live delivery to a real channel, 30-day staging SLO history and real incident drill pending) |
| 13 | Independent penetration test and remediation | 4 | BLOCKED BY EXTERNAL RESOURCE |
| 14 | Close accessibility findings and independently retest | 4 | BLOCKED BY EXTERNAL RESOURCE (auditor) |
| 15 | Verify staging recovery, alert delivery, deployment evidence | 4 | BLOCKED BY EXTERNAL RESOURCE |
| 16 | Live demo, walkthrough video, technical case study | 5 | BLOCKED BY EXTERNAL RESOURCE (host, recording) |

## External resources required

- A staging server (or cloud account) with a domain, TLS and SSH deploy secrets.
- A second host for Redis failover testing.
- An independent penetration tester and an accessibility auditor (NVDA review can be done
  internally, but an independent retest needs an outsider).
- Video recording/editing and a public hosting budget for the demo.
- Faster inference hardware (or a hosted model) for usable live AI generation.

## Regression risks

- The application is large and already green; every change must be followed by the full unit
  suite, API+web builds and, for UI/API changes, the Playwright matrix.
- Concurrency changes (workflow writes, SLA scheduler) touch data: use scratch databases only.
- Accessibility and form refactors can break locators used by E2E; update tests with the change.
- Docker/deployment changes must never be validated against the dev database.

## Recommended milestone sequence

1. S1.4 + S1.5 (backend correctness - highest value, fully local).
2. S1.6 + S1.8 (contract tests + documentation automation).
3. S1.7 (connection pool/Redis recovery - partly local).
4. S2.2 + S2.3 (mutation + E2E determinism).
5. S2.1 (accessibility audit) and S2.4 (AI quality).
6. S3.1 (performance), S3.2 (security prep), S3.4 (observability).
7. S3.3 (staging) -> S4.x (external reviews) -> S5.x (portfolio).
