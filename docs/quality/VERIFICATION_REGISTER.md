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
| B1 | API compiles (tsc) | VERIFIED | `apps/api` build, 2026-12-21 | 2026-12-21 |
| B2 | Web builds (Next 15) | VERIFIED | `apps/web` build, 2026-12-21 | 2026-12-21 |
| B3 | Web lints clean | VERIFIED | `next lint`, 2026-12-21 | 2026-12-21 |
| B4 | Shared package builds | VERIFIED | `@resolveiq/shared` build | 2026-12-21 |
| B5 | Docker images build | VERIFIED | CI `docker` job + local compose | 2026-12-20 |
| B6 | K8s manifests render | VERIFIED | `kubectl kustomize` -> 12 resources (not applied) | 2026-12-20 |
| B7 | Production-mode run on this host | VERIFIED | `docs/verification/production-mode-local-2026-12-20.md` | 2026-12-20 |

## Testing and quality

| ID | Claim | Status | Evidence | Checked |
|---|---|---|---|---|
| T1 | Unit/integration suite passes | VERIFIED | 609 passed / 7 opt-in skipped, 67 suites (66 passed + 1 skipped), exit 0 | 2026-12-21 |
| T2 | Coverage thresholds met | VERIFIED | `test:coverage` exit 0 (91.82/79.03/85.91/94.52 vs 86/69/70/91) | 2026-12-21 |
| T3 | Playwright 3-browser matrix | VERIFIED | Final regression 146 passed / 37 skipped / 0 failed | 2026-12-20 |
| T4 | E2E is stable under parallel load | PARTIALLY VERIFIED | Documented timeout flakes; serial reruns pass | 2026-12-20 |
| T5 | Real-Postgres concurrency + rollback tests | VERIFIED | `integration-db.spec.ts` 4/4 on `resolveiq_integration` | 2026-12-20 |
| T6 | Mutation score on measured services | VERIFIED | 83.74% (`changes`, `sla`) | 2026-12-20 |
| T7 | Mutation coverage across critical domains | PARTIALLY VERIFIED | sla 77.69%, changes 87.76%, totp 88.78%; auth.ts not feasible under findRelatedTests | 2026-12-21 |
| T8 | Automated accessibility scan | VERIFIED | axe specs on ~26 routes | 2026-12-20 |
| T9 | Manual NVDA / WCAG 2.2 AA audit | NOT TESTED | - | - |
| T10 | Independent accessibility retest | BLOCKED BY EXTERNAL RESOURCE | Needs an auditor | - |
| T11 | Security regression checks | VERIFIED | `security-checks.mjs` 22/22 | 2026-12-20 |
| T12 | Permission matrix (32 GETs x 4 roles) | VERIFIED | `permission-matrix.mjs` PASS | 2026-12-20 |
| T13 | Version-conflict probe | VERIFIED | stale replay -> 409, row unchanged | 2026-12-20 |
| T14 | Idempotency probe | VERIFIED | replay same id, different payload 409 | 2026-12-20 |
| T15 | Web consumer contract (paths) | VERIFIED | 74 paths used, 104 documented, 0 undocumented | 2026-12-21 |
| T16 | Runtime response contracts for all OpenAPI paths | VERIFIED | `docs/openapi.json`: 148/148 operations declare success schemas (145 JSON, 3 non-JSON); `scripts/api-contract.mjs`: 138/138 auth, 58/58 GETs (2 fixture skips), 59/59 runtime schema validations passed | 2026-12-21 |
| T17 | Cross-instance SSE fan-out via Redis pub/sub | PARTIALLY VERIFIED | `RedisNotificationPubSub` unit tests (origin dedupe, malformed reject, fallback/close); local SSE intact; no live two-instance Redis run yet | 2026-12-21 |
| T18 | Response schema mapping cannot silently drift | VERIFIED | `apps/api/src/openapi.spec.ts` 8/8: unmapped operation, stale mapping and component collision all throw; local `$ref`s resolve | 2026-12-21 |
| T19 | Runtime schema validator itself is tested | VERIFIED | `node --test scripts/lib/schema-validate.test.mjs`: 8/8; wired into CI | 2026-12-21 |
| T20 | No sensitive fields (passwordHash, MFA secret, token hashes) in API responses | VERIFIED | Safe `publicUserSelect` projections + global `SanitizeResponseInterceptor`; `sanitize.spec.ts` 4/4; live probe on 6 responses = 0 leaks; targeted suites 109/109 + full suite pass | 2026-12-21 |

## Architecture and backend

| ID | Claim | Status | Evidence | Checked |
|---|---|---|---|---|
| A1 | No controller calls Prisma directly | VERIFIED | `architecture.spec.ts`, empty ledger | 2026-12-19 |
| A2 | Services never import controllers | VERIFIED | `architecture.spec.ts` | 2026-12-19 |
| A3 | Cross-zone imports are clean | VERIFIED | `boundary-check.mjs` (516 files) | 2026-12-20 |
| A4 | No circular dependencies | VERIFIED | `architecture.spec.ts` cycle scan + detector self-test | 2026-12-21 |
| A5 | Module template + ownership documented | PARTIALLY VERIFIED | `docs/architecture.md` template/ownership section | 2026-12-21 |
| A6 | Second consumer of shared contracts | NOT IMPLEMENTED | - | - |
| A7 | Incident update + history are atomic | VERIFIED | `incidents.service` tx tests | 2026-12-19 |
| A8 | Lost updates prevented on core paths | VERIFIED | Version guard + probes | 2026-12-18 |
| A9 | Workflow actions are version-guarded + historical | VERIFIED | `workflows.service.spec.ts` 19/19 | 2026-12-21 |
| A10 | Workflow actions write audit entries | VERIFIED | Audit inside the mutation transaction; unit + real-PG rollback tests | 2026-12-21 |
| A13 | Concurrent workflow dispatches lose no write | VERIFIED | Real-Postgres race test (version delta = succeeded runs) | 2026-12-21 |
| A11 | SLA sweep is single-instance safe | VERIFIED | `pg_try_advisory_xact_lock` + tests | 2026-12-18 |
| A12 | Password reset / refresh rotation / TOTP replay races | VERIFIED | Concurrency unit tests | 2026-12-19 |

## Database and operations

| ID | Claim | Status | Evidence | Checked |
|---|---|---|---|---|
| D1 | Migrations apply from scratch | VERIFIED | `migrate deploy` (9 migrations) | 2026-12-20 |
| D2 | Migration rollback drill | VERIFIED | 40 tables -> 0 -> 40 | 2026-12-18 |
| D3 | Backup restore into a clean DB | VERIFIED | 15/15 tables identical | 2026-12-20 |
| D4 | Redis outage/recovery | VERIFIED | `shared-state.spec.ts` + multi-instance check | 2026-12-18 |
| D5 | Redis failover | BLOCKED BY EXTERNAL RESOURCE | Needs a second host | - |
| D6 | Connection-pool sizing / exhaustion | PARTIALLY VERIFIED | P2024 measured and mapped to 503; sizing documented; no size changed (load ladder had 0 errors) | 2026-12-21 |
| D7 | Point-in-time recovery | BLOCKED BY EXTERNAL RESOURCE | Needs managed PG/staging | - |
| D8 | RTO/RPO documented | NOT IMPLEMENTED | - | - |
| D9 | Analytics optimized on 100k rows | VERIFIED | `docs/performance/benchmark.md` | 2026-12-18 |
| D10 | 100-user load, 0 errors | VERIFIED | Load ladder (single host) | 2026-12-18 |
| D11 | 200/500 users | NOT TESTED | - | - |
| D12 | 30-minute soak / memory leak | NOT TESTED | - | - |
| D13 | p95 <= 500 ms target | NOT MET | Measured ~2.3 s at 100 users | 2026-12-18 |

## Security

| ID | Claim | Status | Evidence | Checked |
|---|---|---|---|---|
| S1 | CSP enforced in production | VERIFIED | Header + E2E | 2026-12-18 |
| S2 | Dependency audit clean of high/critical | VERIFIED | 1 dev-only moderate | 2026-12-18 |
| S3 | Container image scanning | VERIFIED | Trivy gate in CI | 2026-12-20 |
| S4 | MFA end-to-end | VERIFIED | E2E + unit + bypass probes | 2026-12-17 |
| S5 | Independent penetration test | BLOCKED BY EXTERNAL RESOURCE | Pack prepared, not performed | - |
| S6 | SBOM / provenance | NOT IMPLEMENTED | - | - |
| S7 | Secret scanning in CI | VERIFIED | `scripts/secret-scan.mjs` wired into CI build job: 8 high-confidence rules, 401 text files scanned from 433 candidates, 32 binary skipped, 0 findings; 6 unit tests. Scope: tracked + non-ignored untracked working-tree files (ignored files and full git history out of scope) | 2026-12-21 |
| S8 | Edge-level rate limiting | NOT IMPLEMENTED | App-level only | - |
| S9 | ZAP baseline | VERIFIED | `docs/audit/SECURITY_VALIDATION.md` | 2026-12-17 |

> ZAP baseline is not a penetration test and is not counted as independent verification.

## AI

| ID | Claim | Status | Evidence | Checked |
|---|---|---|---|---|
| I1 | Category accuracy (overall) | VERIFIED | 82.2% (macro F1 82.3%) | 2026-12-20 |
| I2 | Category accuracy (held-out) | VERIFIED | 73.7% (macro F1 73.1%) | 2026-12-20 |
| I3 | Priority exact accuracy | VERIFIED | 67.4% overall / 61.0% held-out | 2026-12-20 |
| I14 | Severe recall | VERIFIED | 83.5% overall / 76.0% held-out | 2026-12-20 |
| I4 | Held-out accuracy >= 90% | NOT MET | 73.7% | 2026-12-20 |
| I5 | Learned classifier beats heuristic | NOT MET | NB/centroid 66.1% held-out vs 73.7% | 2026-12-21 |
| I6 | Prompt injection defenses | VERIFIED | `ai-injection.spec.ts` (12) | 2026-12-18 |
| I7 | Provider outage/timeout/malformed -> fallback | VERIFIED | `ai-provider.spec.ts` | 2026-12-20 |
| I8 | AI never executes privileged actions | VERIFIED | Code review + tests | 2026-12-18 |
| I9 | Calibration reported | NOT IMPLEMENTED | - | - |
| I10 | Train/validation/test split + dedupe | NOT IMPLEMENTED | dev/test only | - |
| I11 | Live local generation within 5 s | BLOCKED BY EXTERNAL RESOURCE | Benchmark: no usable model in budget | 2026-12-20 |

## API and documentation

| ID | Claim | Status | Evidence | Checked |
|---|---|---|---|---|
| P1 | OpenAPI artifact is current | VERIFIED | Regenerated, 104 paths / 148 operations with response schemas, drift-clean | 2026-12-21 |
| P2 | Deprecation policy documented | VERIFIED | `docs/api-documentation.md` | 2026-12-21 |
| P3 | Deprecation/versioning tests | VERIFIED | `scripts/lib/api-compat.test.mjs` 14/14: deprecated operation removal still breaking in same major, allowed on major bump; version regression flagged; deprecation warning emitted | 2026-12-21 |
| P4 | Backward-compatibility automation | VERIFIED | `scripts/api-compat.mjs` + CI step; HEAD diff: 148 -> 148 ops, 297 compatible, 0 breaking; classifier covers params/request/response schemas including recursive `$ref`s | 2026-12-21 |
| P5 | PROJECT_GUIDE is the entry point | VERIFIED | README links it | 2026-12-18 |
| P6 | Documentation link validation | VERIFIED | `scripts/docs-check.mjs` in CI: 39 relative links across 58 files PASS | 2026-12-21 |
| P7 | Test counts in current docs match reality | VERIFIED | README / PROJECT_GUIDE / testing.md reconciled to 609 passed / 7 skipped, 67 suites; historical dated reports remain historical | 2026-12-21 |
| P8 | Duplicate reports consolidated | PARTIALLY VERIFIED | Snapshots banner-marked, still present | 2026-12-21 |

## Deployment and observability

| ID | Claim | Status | Evidence | Checked |
|---|---|---|---|---|
| O1 | Metrics endpoint | VERIFIED | Live `/metrics` | 2026-12-18 |
| O2 | OTel tracing with DB spans | VERIFIED | Observed trace | 2026-12-18 |
| O3 | Grafana dashboard provisioned | PARTIALLY VERIFIED | JSON + provisioning, not re-checked live | 2026-12-20 |
| O4 | Alert rules valid | VERIFIED | `promtool check rules` | 2026-12-20 |
| O5 | Alert fires | VERIFIED | `ResolveIQApiDown` firing recorded | 2026-12-20 |
| O6 | Alert delivery to a channel | NOT IMPLEMENTED | No Alertmanager | - |
| O7 | SLIs/SLOs/error budget | NOT IMPLEMENTED | - | - |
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
