# ResolveIQ - Verification register

Date: 2026-12-21. One row per engineering claim, with its status and the evidence that supports it.
Statuses: **VERIFIED** (executed and recorded), **PARTIALLY VERIFIED** (only part of the claim is
proven), **NOT IMPLEMENTED**, **NOT TESTED**, **BLOCKED BY EXTERNAL RESOURCE** (cannot be done in
this environment; stays unverified until real evidence exists).

Rule: a claim is promoted to VERIFIED only by pointing at an artifact - never by re-reading the
code. External reviews are recorded as pending until actually completed.

## Platform and builds

| ID | Claim | Status | Evidence | Checked |
|---|---|---|---|---|
| B1 | API compiles (tsc) | VERIFIED | `apps/api` build + `tsc --noEmit`, 2026-12-22 | 2026-12-22 |
| B2 | Web builds (Next 15) | VERIFIED | `apps/web` production build (after shared + module work), 2026-12-22 | 2026-12-22 |
| B3 | Web lints clean | VERIFIED | `next lint`: No ESLint warnings or errors, exit 0, 2026-12-22 | 2026-12-22 |
| B4 | Shared package builds | VERIFIED | `@resolveiq/shared` build (14 exports), 2026-12-22 | 2026-12-22 |
| B5 | Docker images build | VERIFIED | CI `docker` job + local compose | 2026-12-20 |
| B6 | K8s manifests render | VERIFIED | `kubectl kustomize` -> 13 resources incl. `ingress-auth.yaml` (not applied) | 2026-12-22 |
| B7 | Production-mode run on this host | VERIFIED | `docs/verification/production-mode-local-2026-12-20.md` | 2026-12-20 |

## Testing and quality

| ID | Claim | Status | Evidence | Checked |
|---|---|---|---|---|
| T1 | Unit/integration suite passes | VERIFIED | 656 passed / 10 opt-in skipped / 666 total, 68 suites (67 passed + 1 skipped), exit 0 | 2026-12-23 |
| T2 | Coverage thresholds met | VERIFIED | `test:coverage` exit 0 (91.72/78.75/85.28/94.57 vs 86/69/70/91; 656 passed / 10 skipped) | 2026-12-23 |
| T3 | Playwright 3-browser matrix | VERIFIED | Final regression 146 passed / 37 skipped / 0 failed | 2026-12-20 |
| T4 | E2E is stable under parallel load | VERIFIED (Chromium) | `scripts/e2e-flake.mjs`: 3-run pass found 1 flake (palette search 5 s timeout), fixed with a 15 s network-aware timeout; 5 subsequent runs 0 flaky / 0 failed of 51 active tests. Firefox/WebKit repeat runs not measured | 2026-12-22 |
| T5 | Real-Postgres concurrency, rollback + workflow atomicity tests | VERIFIED | `integration-db.spec.ts` 10/10 on migrated scratch `resolveiq_integration` (4 concurrency/rollback + 6 workflow atomicity/dispatch race/idempotent replay/retry-DEAD_LETTER/permanent-FAILED) | 2026-12-22 |
| T6 | Mutation score on measured services | VERIFIED | 83.74% (`changes`, `sla`) | 2026-12-20 |
| T7 | Mutation coverage across critical domains | VERIFIED for the seven mutated files | sla 99.23% (from 77.69%), sanitize 91.30% (from 76.09%), totp 88.78%, mfa-crypto 88.57%, step-up 87.76%, changes 87.76%, risk-scoring 87.67% (from 78.08%); auth.ts not feasible under findRelatedTests, and RBAC/approvals/incidents services are not mutated yet | 2026-12-23 |
| T8 | Automated accessibility scan | VERIFIED | axe specs on ~26 routes | 2026-12-20 |
| T9 | Manual NVDA / WCAG 2.2 AA audit | NOT TESTED | - | - |
| T10 | Independent accessibility retest | BLOCKED BY EXTERNAL RESOURCE | Needs an auditor | - |
| T11 | Security regression checks | VERIFIED | `security-checks.mjs` 22/22; `smoke.mjs` PASS against scratch API | 2026-12-22 |
| T12 | Permission matrix (55 authenticated GET routes + 29 mutation probes x 4 roles) | VERIFIED | `permission-matrix.mjs` PASS on scratch `resolveiq_permmatrix`: 722 checks / 0 failures (authorized mutation probes -> 400 via unknown field, denied -> 403, no 5xx, 4 unauth mutations -> 401; timeline IDOR dynamic probe skipped on fresh seed, covered by security-checks + incident-access specs) | 2026-12-23 |
| T13 | Version-conflict probe | VERIFIED | stale replay -> 409, row unchanged | 2026-12-20 |
| T14 | Idempotency probe | VERIFIED | replay same id, different payload 409 | 2026-12-20 |
| T15 | Web consumer contract (paths) | VERIFIED | 74 paths used, 104 documented, 0 undocumented | 2026-12-21 |
| T16 | Runtime response contracts for all OpenAPI paths | VERIFIED | `docs/openapi.json`: 148/148 operations declare success schemas (145 JSON, 3 non-JSON); 104 paths / 61 request bodies across 56 request DTOs. Live `scripts/api-contract.mjs` on a scratch DB: 138/138 auth, 60/60 GETs (0 skips), request schema validation 68/68 (login + write fixtures), **write-path sweep 85 mutating operations executed** (every documented non-GET success path, chained through temporary fixtures incl. MFA enroll/activate/challenge/verify/recovery/disable/step-up-reset, approval flows by designated approver, and read/delete of a generated notification), response schema validation 161/161, request rejection sweep 94/94 (61/61 ops reject unknown field with 400; 33/33 sealed-required ops reject `{}` with 400), fixture cleanup 7/7; **PASS** | 2026-12-22 |
| T17 | Cross-instance SSE fan-out via Redis pub/sub | PARTIALLY VERIFIED | `RedisNotificationPubSub` unit tests (origin dedupe, malformed reject, fallback/close); local SSE intact; no live two-instance Redis run yet | 2026-12-21 |
| T18 | Response/request schema mapping cannot silently drift | VERIFIED | `apps/api/src/openapi.spec.ts` 11/11: unmapped operation, stale mapping and component collision throw; request DTO bodies documented; local `$ref`s resolve | 2026-12-22 |
| T19 | Runtime schema validator itself is tested | VERIFIED | `node --test scripts/lib/schema-validate.test.mjs`: 8/8; wired into CI | 2026-12-21 |
| T20 | No sensitive fields (passwordHash, MFA secret, token hashes) in API responses | VERIFIED | Safe `publicUserSelect` projections + global `SanitizeResponseInterceptor`; `sanitize.spec.ts` 4/4; live probe on 6 responses = 0 leaks; targeted suites 109/109 + full suite pass | 2026-12-21 |
| T21 | Dependency-free script fitness checks unit-tested | VERIFIED | `node --test scripts/lib/*.test.mjs`: 60/60 across 8 files (new shared-consumer 6/6 + import-graph 6/6 wired into CI) | 2026-12-22 |
| T22 | Workflow idempotent replay, retry exhaustion and permanent failure on real Postgres | VERIFIED | `integration-db.spec.ts`: replayed event skipped with exactly one run/mutation; transient `send_email` failure -> 3 attempts persisted `DEAD_LETTER`; permanent `assign_team` error -> 1 attempt `FAILED` | 2026-12-22 |
| T23 | Chromium E2E regression on a production build after the admin-module migration | VERIFIED | Playwright Chromium against `next start` + API on a scratch seeded DB: 51 passed / 12 skipped / 0 failed (skips = opt-in pixel baselines). Full 3-browser matrix not rerun | 2026-12-22 |
| T24 | Sensitive mutations audited (endpoint coverage matrix) | VERIFIED (static) | `scripts/audit-coverage.mjs --check`: 88/88 non-GET OpenAPI operations classified - 76 mapped to audit action literals verified next to an `audit.log(`/`auditLog.create(` call in production API source, 12 explicit self-service/low-risk exemptions; `docs/audit/AUDIT_COVERAGE.md` drift-gated, unit tests 6/6. Live runtime audit-row persistence is not individually re-queried for all 88 operations; per-service unit tests assert key actions and the live write-path sweep exercises the handlers | 2026-12-23 |

## Architecture and backend

| ID | Claim | Status | Evidence | Checked |
|---|---|---|---|---|
| A1 | No controller calls Prisma directly | VERIFIED | `architecture.spec.ts`, empty ledger | 2026-12-19 |
| A2 | Services never import controllers | VERIFIED | `architecture.spec.ts` | 2026-12-19 |
| A3 | Cross-zone imports are clean | VERIFIED | `boundary-check.mjs`: 87 zone files, plus web graph 73 files / 0 cycles / 0 module-boundary violations | 2026-12-22 |
| A4 | No circular dependencies | VERIFIED | API `architecture.spec.ts` cycle scan + detector self-test; web relative-import cycle scan in `boundary-check.mjs` + `import-graph.test.mjs` 6/6 | 2026-12-22 |
| A5 | Module template + ownership documented | PARTIALLY VERIFIED | `docs/architecture.md` API + frontend module templates; ADR 0011; `docs/plans/ADMIN_FORMS.md`; pilots `modules/categories` + `modules/workflows` (remaining admin screens not migrated) | 2026-12-22 |
| A6 | Second consumer of shared contracts | VERIFIED | `scripts/shared-consumers.mjs`: 14/14 shared exports imported by both `apps/api` and `apps/web`; `shared-consumers.test.mjs` 6/6; API + web builds pass. Scope: static import check, not runtime proof | 2026-12-22 |
| A7 | Incident update + history are atomic | VERIFIED | `incidents.service` tx tests | 2026-12-19 |
| A8 | Lost updates prevented on core paths | VERIFIED | Version guard + probes | 2026-12-18 |
| A9 | Workflow actions are version-guarded + historical | VERIFIED | `workflows.service.spec.ts` 20/20 + real-PG `integration-db.spec.ts` 10/10 | 2026-12-22 |
| A10 | Workflow actions write audit entries | VERIFIED | Audit inside the mutation transaction; unit + real-PG atomicity/rollback tests (`integration-db.spec.ts` 10/10) | 2026-12-22 |
| A13 | Concurrent workflow dispatches lose no write | VERIFIED | Real-Postgres race test (version delta = succeeded runs) | 2026-12-21 |
| A11 | SLA sweep is single-instance safe | VERIFIED | `pg_try_advisory_xact_lock` + tests | 2026-12-18 |
| A12 | Password reset / refresh rotation / TOTP replay races | VERIFIED | Concurrency unit tests | 2026-12-19 |

## Database and operations

| ID | Claim | Status | Evidence | Checked |
|---|---|---|---|---|
| D1 | Migrations apply from scratch | VERIFIED | `migrate deploy` (9 migrations) | 2026-12-20 |
| D2 | Migration rollback drill | VERIFIED | 40 tables -> 0 -> 40 | 2026-12-18 |
| D3 | Backup restore into a clean DB | VERIFIED | 15/15 tables identical | 2026-12-20 |
| D4 | Redis outage/recovery | VERIFIED | `shared-state.spec.ts` + multi-instance check; `resolveiq_redis_up` gauge flips 1 -> 0 -> 1 on outage/recovery (unit-tested 2026-12-23) | 2026-12-23 |
| D5 | Redis failover | BLOCKED BY EXTERNAL RESOURCE | Needs a second host | - |
| D6 | Connection-pool sizing / exhaustion | VERIFIED | `pool-check.mjs` re-measured 2026-12-22 (pool=1/timeout 1s → 2× P2024; pool=5 → 5/5 ok) and live sampling under 100-concurrency load: peak 21 connections of the default 25, 0 errors, 381 rps. `max_connections=100` → >3 instances at default 25 would exhaust it; explicit `connection_limit` or PgBouncer required for multi-instance (`docs/performance/benchmark.md`) | 2026-12-22 |
| D7 | Point-in-time recovery | BLOCKED BY EXTERNAL RESOURCE | Needs managed PG/staging | - |
| D8 | RTO/RPO documented | VERIFIED | `docs/operations/BACKUP_RESTORE.md`: measured backup 1 s (804,931 B dump, 17 MB DB), restore+verify 7.4 s all tables identical; RPO <= 24 h with daily dumps (minutes with WAL archiving), RTO target <= 30 min | 2026-12-22 |
| D9 | Analytics optimized on 100k rows | VERIFIED | `docs/performance/benchmark.md` | 2026-12-18 |
| D10 | 100-user load, 0 errors | VERIFIED | Load ladder (single host) | 2026-12-18 |
| D11 | 200/500 users | VERIFIED | Load ladder `load-test-auth.mjs` 200/500 concurrency x 400 requests (2026-12-23, single host): 0 errors at both levels, 187.6 / 185.8 rps, p50 871 / 1706 ms - throughput saturates ~186 rps and extra concurrency queues; recorded in `docs/performance/benchmark.md`; not a capacity claim | 2026-12-23 |
| D12 | 30-minute soak / memory leak | VERIFIED (single instance) | 30-minute soak (2026-12-26, isolated `resolveiq_soak` demo-seed DB, API from dist): 2,347 rounds x 100 mixed requests = 234,700 requests, **0 errors**, worst p95 679 ms / p99 781 ms. RSS: warm-up ramp 122 -> ~340 MB, then a ~20-minute flat plateau (340-363 MB, peak 363.1), then a major-GC drop to 157-250 MB; regression slope over post-warm-up rounds **-5.9 MB/100 rounds** (negative); JS heap oscillates 73-97 MB with no trend - no leak signal. Evidence: `docs/verification/soak-30min-2026-12-26.md`. The script's first-5/last-5 `growthPct` (94.1%) is misleading (warm-up vs post-GC tail); follow-up recorded to report window medians + slope instead. A multi-instance soak remains pending | 2026-12-26 |
| D13 | p95 <= 500 ms target | NOT MET | Measured ~2.3 s at 100 users | 2026-12-18 |

## Security

| ID | Claim | Status | Evidence | Checked |
|---|---|---|---|---|
| S1 | CSP enforced in production | VERIFIED | Header + E2E | 2026-12-18 |
| S2 | Dependency audit clean of high/critical | VERIFIED | 1 dev-only moderate | 2026-12-18 |
| S3 | Container image scanning | VERIFIED | Trivy gate in CI | 2026-12-20 |
| S4 | MFA end-to-end | VERIFIED | E2E + unit + bypass probes | 2026-12-17 |
| S5 | Independent penetration test | BLOCKED BY EXTERNAL RESOURCE | Pack prepared, not performed | - |
| S6 | SBOM / provenance | PARTIALLY VERIFIED | CycloneDX 1.5 SBOM `docs/quality/sbom.cdx.json` from `pnpm-lock.yaml` (1,006 unique components, purls + SHA-512 hashes + workspace importers); `sbom.mjs --check` drift-clean (timestamp ignored), unit tests 7/7, CI uploads artifact; deploy workflow now builds all 3 images with `provenance: true` + `sbom: true` and attaches GitHub-signed attestations (`actions/attest-build-provenance`, `id-token`/`attestations` write), statically validated by `ops-config-check.mjs` (`checkDeployProvenance`, 2 unit tests). NOT EXECUTED: the deploy workflow has never run (no staging host/GitHub runner), so no signed attestation exists yet | 2026-12-23 |
| S7 | Secret scanning in CI | VERIFIED | `scripts/secret-scan.mjs` wired into CI in two modes, 8 high-confidence rules, 8 unit tests. Working tree 2026-12-22: 416 text files (3,008,513 bytes) from 448 candidates, 32 binary skipped, 0 findings. History `--history`: 151 commits / 4,185,025 patch bytes, 0 findings. Limits: ignored files excluded; pattern-based, not entropy | 2026-12-22 |
| S8 | Edge-level rate limiting | PARTIALLY VERIFIED | `ops/edge/nginx.conf` is a full nginx config (auth 10 r/m burst 5, API 30 r/s burst 60, conn cap 25, 10m body, 429) validated by `ops-config-check.mjs` + unit tests; K8s `ingress.yaml` (30 rps/25 conns) + `ingress-auth.yaml` (5 rps/10 conns) render via kustomize; real `nginx -t` wired into CI docker job, not run locally (Docker daemon unavailable); live edge enforcement not load-tested | 2026-12-22 |
| S9 | ZAP baseline | VERIFIED | `docs/audit/SECURITY_VALIDATION.md` | 2026-12-17 |

> ZAP baseline is not a penetration test and is not counted as independent verification.

## AI

| ID | Claim | Status | Evidence | Checked |
|---|---|---|---|---|
| I1 | Category accuracy (overall) | VERIFIED | 90.9% (macro F1 91.0%) on 417 cases | 2026-12-25 |
| I2 | Category accuracy (held-out) | VERIFIED | 89.5% (macro F1 89.8%), test n=162 | 2026-12-25 |
| I3 | Priority exact accuracy | VERIFIED | 63.3% overall / 54.9% held-out (macro F1 66.6% / 58.9%; 2026-12-26 severity rules under the held-out rule: enterprise-scale + confirmed-active-threat wording, every token collision-checked against the dataset; zero new misclassifications in either half) | 2026-12-26 |
| I14 | Severe recall | VERIFIED | 84.8% overall / 80.8% held-out (dev 87.2%) | 2026-12-26 |
| I4 | Held-out accuracy >= 90% | NOT MET | 89.5% (0.5pp short) | 2026-12-25 |
| I5 | Learned classifier beats heuristic | NOT MET | NB/centroid 67.9% held-out vs 89.5% heuristic (417-case set) | 2026-12-25 |
| I6 | Prompt injection defenses | VERIFIED | `ai-injection.spec.ts` (12) | 2026-12-18 |
| I7 | Provider outage/timeout/malformed -> fallback | VERIFIED | `ai-provider.spec.ts` | 2026-12-20 |
| I8 | AI never executes privileged actions | VERIFIED | Code review + tests | 2026-12-18 |
| I9 | Calibration reported | VERIFIED | Bucket table + ECE 9.1% over 417 cases (`docs/performance/ai-eval-report.md`) | 2026-12-25 |
| I10 | Train/validation/test split + dedupe | VERIFIED | Hash-banded 3-way split (184/71/162) + normalized dedupe with conflict flagging (0 duplicates, 0 conflicts in the shipped set); `ai-eval.spec.ts` | 2026-12-25 |
| I11 | Live local generation within 5 s | BLOCKED BY EXTERNAL RESOURCE | Benchmark: no usable model in budget | 2026-12-20 |

## API and documentation

| ID | Claim | Status | Evidence | Checked |
|---|---|---|---|---|
| P1 | OpenAPI artifact is current | VERIFIED | Regenerated, drift-clean: 104 paths / 148 operations with response + request schemas (56 request DTOs) | 2026-12-22 |
| P2 | Deprecation policy documented | VERIFIED | `docs/api-documentation.md` | 2026-12-21 |
| P3 | Deprecation/versioning tests | VERIFIED | `scripts/lib/api-compat.test.mjs` 15/15: deprecated operation removal still breaking in same major, allowed on major bump; version regression flagged; deprecation warning emitted; documenting a previously empty request DTO is compatible enrichment while later narrowing is breaking | 2026-12-22 |
| P4 | Backward-compatibility automation | VERIFIED | `scripts/api-compat.mjs` + CI step; pre-commit HEAD diff: 148 -> 148 ops, 388 compatible, 0 breaking, 0 warnings (278 request properties added, 56 request schemas documented, 54 request required properties documented); classifier covers params/request/response schemas including recursive `$ref`s | 2026-12-22 |
| P5 | PROJECT_GUIDE is the entry point | VERIFIED | README links it | 2026-12-18 |
| P6 | Documentation link validation | VERIFIED | `scripts/docs-check.mjs` in CI: 61 relative links across 64 Markdown files PASS (link logic unit-tested: `docs-links.test.mjs` 2/2) | 2026-12-22 |
| P7 | Test counts in current docs match reality | VERIFIED | Counts generated from the real Jest + coverage artifacts into `docs/quality/EVIDENCE.md`/`EVIDENCE.json` (`scripts/evidence.mjs`); CI runs `--check` as a strict drift gate. Latest: 656 passed / 10 opt-in skipped / 666 total, 68 suites; coverage 91.72/78.75/85.28/94.57 | 2026-12-23 |
| P8 | Duplicate reports consolidated | VERIFIED | 8 superseded historical reports archived under `docs/history/` with an index (`docs/history/README.md`) and archive banners; current state lives in `docs/quality/` + `PROJECT_GUIDE.md` | 2026-12-22 |
| P9 | Generated evidence artifact is drift-gated | VERIFIED | `scripts/evidence.mjs --write` from real command output (Jest JSON + coverage summary + deterministic repository checks: OpenAPI stats, script tests, docs links, shared contracts, web import graph, SBOM); `--check` executed locally PASS and wired into CI after the coverage run; builder logic unit-tested (`evidence.test.mjs` 5/5) | 2026-12-22 |
| P10 | Every `.env.example` variable documented | VERIFIED | `docs/configuration.md` covers all 45 variables incl. commented-out optional providers; `scripts/docs-check.mjs` fails CI on drift (`env-reference.test.mjs` 2/2) | 2026-12-22 |

## Deployment and observability

| ID | Claim | Status | Evidence | Checked |
|---|---|---|---|---|
| O1 | Metrics endpoint | VERIFIED | Live `/metrics` | 2026-12-18 |
| O2 | OTel tracing with DB spans | VERIFIED | Observed trace | 2026-12-18 |
| O3 | Grafana dashboard provisioned | PARTIALLY VERIFIED | JSON + provisioning, not re-checked live | 2026-12-20 |
| O4 | Alert rules valid | VERIFIED | Pre-existing 5 `alerts.yml` rules validated by real `promtool check rules` (2026-12-20); expanded `alerts.yml` (8 rules incl. Redis/workflow) statically validated by `ops-config-check.mjs` + `ops-config.test.mjs` (required expr/for/severity/summary/description/runbook and backing metrics); SLO rules (`7 recording + 3 alerts`) statically checked; CI runs real `promtool check config` + `check rules` on both files including the new rules (not runnable locally: Docker daemon unavailable) | 2026-12-23 |
| O5 | Alert fires | VERIFIED | `ResolveIQApiDown` firing recorded | 2026-12-20 |
| O6 | Alert delivery to a channel | PARTIALLY VERIFIED | `ops/alertmanager/alertmanager.yml` routes critical+warning to `resolveiq-webhook` with inhibition; `scripts/alert-webhook-sink.mjs` validates v4 payloads (3/3 unit tests + `ops-config-check.mjs`); Prometheus targets `alertmanager:9093`; `amtool check-config` + live delivery to the local sink wired for CI/Docker, NOT executed locally (Docker daemon unavailable); delivery to a real external on-call channel NOT IMPLEMENTED | 2026-12-22 |
| O7 | SLIs/SLOs/error budget | PARTIALLY VERIFIED | SLIs/SLOs defined in `ops/prometheus/slo-rules.yml` + `docs/operations/SLO.md` (availability 99.5%, latency 95% <3s over 30-day window; multi-window burn-rate alerts); static check PASS; `scripts/slo-report.mjs` generates deterministic reports from fixture or live Prometheus (7/7 unit tests, synthetic drill executed 2026-12-23 -> `docs/verification/slo-report-drill-2026-12-23.md`); weekly workflow `.github/workflows/slo-report.yml` targets `PROMETHEUS_URL` and uploads the report artifact (not yet run against live Prometheus); no measured 30-day staging history and no real staging incident drill yet | 2026-12-23 |
| O11 | Local SLO-report drill | VERIFIED | Synthetic fixture (`ops/prometheus/slo-report.fixture.json`, explicitly not staging telemetry) rendered deterministic BREACHED report with all 3 burn alerts FIRING; CLI + unit tests PASS 2026-12-23 | 2026-12-23 |
| O8 | Real staging deployment | BLOCKED BY EXTERNAL RESOURCE | `deploy.yml` never executed | - |
| O9 | Real-host rollback | BLOCKED BY EXTERNAL RESOURCE | - | - |
| O10 | Restart/reboot recovery | NOT TESTED | - | - |

## Portfolio

| ID | Claim | Status | Evidence | Checked |
|---|---|---|---|---|
| F1 | Case study published | VERIFIED | `docs/PORTFOLIO_CASE_STUDY.md` | 2026-12-18 |
| F2 | Screenshots | PARTIALLY VERIFIED | 11 screenshots embedded | 2026-12-18 |
| F3 | Demo dataset reproducible | VERIFIED | `demo-reset` fingerprint identical twice | 2026-12-20 |
| F4 | Public live demo | BLOCKED BY EXTERNAL RESOURCE | No host | - |
| F5 | Product walkthrough video | NOT IMPLEMENTED | - | - |
| F6 | Architecture walkthrough video | NOT IMPLEMENTED | - | - |
| F7 | Security disclosure policy | VERIFIED | `SECURITY.md` | 2026-12-18 |
| F8 | Public roadmap/release history | PARTIALLY VERIFIED | Release notes exist | 2026-12-20 |

## Open external items (pending, not claimed)

1. Independent penetration test + retest.
2. Independent accessibility audit / WCAG 2.2 AA sign-off.
3. Real staging deployment, rollback, restore and reboot recovery.
4. Redis failover on a second host.
5. Alert delivery to a real channel and SLO history.
6. Public demo, domain/TLS, product and architecture videos.
7. Faster inference hardware or a hosted model for interactive AI generation.
