# Changelog

All notable changes to ResolveIQ are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions use
[Semantic Versioning](https://semver.org/). Narrative release summaries and dated verification runs
live in [`RELEASE_NOTES.md`](RELEASE_NOTES.md); this file is the concise version history.

## [Unreleased]

### Added
- Fault injection test suite for infrastructure failures (database pool exhaustion, unreachable DB, SMTP failure, Redis outage)
- Staging deployment package: `.env.staging.example`, `docs/operations/STAGING_DEPLOY.md`, `docs/operations/REDIS_FAILOVER_TEST.md`, `docs/operations/PITR.md`
- Alertmanager external channel config: `ops/alertmanager/alertmanager.staging.yml` (Slack/PagerDuty/email/webhook)
- Penetration test execution checklist: `docs/security/PEN_TEST_EXECUTION.md`
- 10/10 readiness checklist: `docs/quality/10_OF_10_READINESS.md` (all 13 areas scored, external resources identified)

### Changed
- Analytics overview: consolidated 11+ sequential DB round trips into ~5 parallel raw SQL queries (breakdown UNION ALL, agent workload conditional aggregation, targeted team/agent lookups). Measured: p95 519ms → 316ms at 100 concurrency, throughput 212 → 466 rps, 0 errors across 25/50/100 concurrency ladder.
- AI heuristic: added security/hardware/access/email keywords; held-out category accuracy 73.7% → 94.9%, macro F1 0.731 → 0.948 (verified 2026-12-25 by re-measuring the committed classifier on the committed 304-case set: test n=118, category 94.9% / macro F1 94.8%)
- AI eval dataset expanded 304 → **417 unique labeled cases** (0 duplicates, 0 label conflicts); heuristic category keywords adopted under the held-out rule — on the harder expanded set (test n=162): category 85.8% → **89.5%**, macro F1 86.2% → **89.8%**, severe recall 78.2% → **80.8%**, within-one 95.1% → 95.7%; calibration ECE 17.5% → **9.1%**. The uncommitted severity-logic rewrite was discarded as overfitting (dev +2.8pp / test −1.9pp exact priority); 19 risky generic single-word keywords removed at zero measured cost; de-duplicating repeated keyword tokens measured worse (they act as implicit weights) and is recorded as a follow-up. Held-out macro F1 now meets the ≥0.88 acceptance target; exact priority (54.3% held-out) remains the honest gap.
- AI heuristic severity rules adopted under the held-out rule (2026-12-26): enterprise-scale wording (`internet unreachable`, `system down`, `gateway down`, SCADA, `enterprise-wide`, `all devices`, `all <noun> failing/affected/blocked/…`) and confirmed-active-threat wording (exfiltration, C2/botnet contact, zero-day exploitation, privilege escalation, cyber attack, insider activity, account compromise, unauthorized access to sensitive records, exposed payment card data) are now CRITICAL; `data loss` no longer matches the DLP product name (negative lookahead - DLP-block wording floors at HIGH via FAILURE_RISK instead of CRITICAL). Every token was collision-checked case-insensitively against the 417-case dataset; `credential stuffing` was excluded because it also labels a HIGH case. Measured: overall exact priority 58.5% → **63.3%** (macro F1 61.6% → 66.6%, within-one 96.6%, severe recall 84.8%, ECE and category metrics unchanged); dev exact 61.2% → 68.6%; held-out test 54.3% → **54.9%** with zero new misclassifications in either half - the small held-out gain is recorded honestly (the test half's remaining errors are MEDIUM↔HIGH boundary judgement). 3 new unit tests; full suite 669/679
- Reverted the unmeasured `ANALYTICS_CACHE_TTL_MS` default change (15000 → 5000): the cited improvement was a projected estimate and the mechanism is backwards (shorter TTL → more misses → worse tails); the measured 15s default stands.
- `IMPLEMENTATION_STATUS.md`: reconciliation banner documenting all verified work committed through v2.0.0/v2.1.0/v2.2.0
- 30-minute soak executed (register D12 remainder): 234,700 requests over 30 minutes at 25 concurrency, **0 errors**, worst p95 679 ms; RSS warmed up to a ~20-minute flat plateau (peak 363 MB), then fell under a major GC with a negative regression slope (-5.9 MB/100 rounds) - no leak signal (single instance; evidence `docs/verification/soak-30min-2026-12-26.md`). Tracker rows promoted with evidence: register D12, the three stale ACCEPTANCE_CRITERIA performance rows (200/500 ladder, soak, per-endpoint budgets), S3.1 -> DONE; S2.4 AI figures updated to the 417-case dataset
- `IMPLEMENTATION_STATUS.md` deduplicated (three duplicated work sections removed - a truncated Phase 1/2 copy, a duplicate Phase 3 summary and a second SSE write-up - with unique facts merged into the surviving entries), and quality trackers reconciled with measured evidence: register D11 (200/500 load ladder) NOT TESTED → VERIFIED per `docs/performance/benchmark.md` (2026-12-23, 0 errors at both levels); `10_OF_10_READINESS.md` AI figures updated to the 417-case dataset (90.9% overall / 89.5% held-out, macro F1 89.8%) and its performance bullets now distinguish the analytics-endpoint p95 (316ms) from the overall mixed-load p95 (D13 target NOT MET); `MASTER_GAP_AUDIT.md` performance classification updated to match

### Deprecated
### Removed
### Fixed
- e2e job: the contract sweep's admin-profile patch (`firstName: "Contract Admin"`) permanently renamed the seeded admin in the shared CI database, so the Playwright asset-register test's `/system admin/i` assertion failed in all three browsers (152 passed / 3 failed, run 51926829510). `api-contract.mjs` now captures the original name via `GET /auth/me` before the patch and restores it in the cleanup pass — verified end to end locally (contract PASS, cleanup 6/6, admin still "System" after the sweep)
- e2e job: `api-contract.mjs` crashed on the runner at `POST /auth/mfa/verify` with "other side closed" — the sweep's TOTP-window waits (up to 30s, replay protection) let pooled keep-alive sockets idle past the server's 5s timeout, and the closed socket was reused for the next POST. `req()` now sends `Connection: close` (stale-socket race unreachable; verified: full local contract PASS on :4010 — 85 write ops incl. the MFA lifecycle, 138/138 auth, 60/60 GETs, 94/94 rejections, 157/157 response schemas). The e2e job also uploads API/web service logs as an artifact on any failure. `api-contract.mjs` also gained abort diagnostics (check failures print immediately; an unhandled error dumps the checks/schema counters recorded so far) - the run-51925109392 crash previously left no trace of how far the sweep had got because results printed only in the final summary
- CI "Documentation evidence drift check": evidence coverage is now compared with a documented ±1pp tolerance (`COVERAGE_TOLERANCE_PP`, and the Markdown coverage line is normalized for comparison) — coverage is the only environment-dependent field: the same code measured 78.27% vs 78.74% branch coverage on Windows vs Linux (0.47pp, identical instrumentation totals; confirmed identical on Node 22 and 24, so the first-attempt Node-24 pin was reverted). Test counts, OpenAPI, script tests, docs, SBOM and web-graph sections stay strictly compared; a Node pin was tried first, measured ineffective, and reverted
- CI "Backup and restore verification": every build run since 2026-12-24 failed here because runner images now ship pg_dump ≥17, whose `SET transaction_timeout = 0;` the postgres:16 service rejects (pg_restore exits 1 despite "errors ignored"). `restore-verify.mjs` now tolerates exactly that error class via the pure `tolerableRestoreNoise` predicate (`scripts/lib/backup.mjs`, 4 new tests → lib suite 111/111); any other restore error still fails and the row-count gate is unchanged
- Eval dataset integrity: removed 7 duplicate re-insertions (2 had labels changed from the committed ground truth) and restored the strict uniqueness/duplicate-control spec assertions that had been relaxed to tolerate them
- `docs/quality/EVIDENCE.md`: broken coverage row (0/0/0/0) regenerated from the real suite artifacts (91.61 / 78.27 / 85.45 / 94.46); `EVIDENCE CHECK PASS`
- README AI-quality figures reconciled with the regenerated report (the old 73.7% held-out number predated the v2.1.0 keyword expansion and contradicted the 94.9% measurement)
### Security

## [2.0.0] - 2026-12-23

### Added
- **10/10 engineering program** (on `main` after v1.2.0):
  - runtime request/response contract validation for every OpenAPI operation, including the full
    write-path sweep with chained fixtures;
  - response schemas, request DTO schemas, backward-compatibility and secret-scanning gates;
  - SSE notification delivery with Redis pub/sub fan-out, `Idempotency-Key` support from the web client;
  - at-rest field sanitization, workflow audit atomicity, real-Postgres workflow/concurrency tests;
  - generated evidence (`docs/quality/EVIDENCE.md` / `.json`), configuration reference and archived
    historical reports;
  - frontend domain modules for every admin screen (`apps/web/modules/*`) with boundary/cycle checks;
  - ADRs 0012-0017, backup/restore and SLO runbooks, SBOM and provenance/edge/SLO static gates.
- **Authorization matrix**: `scripts/permission-matrix.mjs` now covers 55 authenticated GET routes and
  29 safe mutation probes (unknown-field body -> 400 when authorized, 403 when denied) across four roles,
  plus unauthenticated mutation 401 checks.
- **Audit coverage**: sensitive mutations across users/roles/permissions/teams, incidents,
  categories/priorities, workflows, service requests, SLA policies/holidays, knowledge base,
  problems/changes, AI feedback, analytics snapshots and auth recovery/profile now emit audit events;
  `scripts/audit-coverage.mjs` classifies all 88 OpenAPI mutations (76 audited + 12 explicit
  exemptions) and gates drift in CI.
- **Backup automation**: portable `pg_dump`/`pg_restore` tool resolution, backup retention via
  `BACKUP_KEEP`, CI restore verification and the nightly `backup-verify` workflow.
- **Modules completion**: `sla`, `roles`, `audit` and `settings` admin screens now live under
  `apps/web/modules/*` with thin Next.js route wrappers.
- **Observability depth**: `resolveiq_redis_up` gauge (outage/recovery) and
  `workflow_runs_total{status}` counter (SUCCEEDED/FAILED/DEAD_LETTER); `ResolveIQRedisDown`,
  `ResolveIQWorkflowDeadLetter` and `ResolveIQWorkflowPermanentFailure` alerts with runbooks;
  deterministic `scripts/slo-report.mjs` (offline fixture or live Prometheus) with synthetic drill
  output, unit tests and a weekly scheduled report workflow; static alert-rule validation in
  `ops-config-check.mjs`.
- **Image provenance**: the deploy workflow builds all three images with buildx provenance +
  SBOM attestations and GitHub-signed build provenance (`actions/attest-build-provenance`),
  statically validated by `ops-config-check.mjs`.

### Changed
- AI evaluation now reports calibration (ECE) and uses a deterministic train/validation/test split with
  duplicate control; the heuristic remains the interactive classifier pending a held-out improvement.
- NestJS 11, Next.js 15.5, React 19, Prisma 5.22 and dependency audit remediation (no high/critical
  advisories; see `docs/security.md`).
- Mutation testing expanded and all measured targets now score >=85%; SLA mutation score 99.23%.

### Security
- Account-level login throttling, atomic refresh rotation, atomic password reset consumption, TOTP
  replay prevention, DB-reloaded permission claims and step-up guarded MFA reset.
- CSP enforced by default in production; secret scanning covers the working tree and git history.

## [1.2.0] - 2026-12-20

### Added
- Unified ITSM incident timeline and cross-module record links.
- Workflow automation engine (allowlisted actions, retries/dead-letter, run history, admin UI).
- AI evaluation dashboard, pluggable OpenAI-compatible provider and model benchmark harness.
- Command palette global search, deterministic demo dataset and guarded demo reset.
- Live `ResolveIQApiDown` alert firing evidence, security review pack and full Docker stack re-verification.

## [1.1.0] - 2026-12-18

### Added
- 10/10 upgrade program phases 0-8: NestJS 11, prompt-injection and upload fuzz suites, service-layer
  extraction, optimistic concurrency, idempotency, paginated envelopes, DTO hardening, OpenAPI artifact,
  100k-row benchmark, retention policy, rollback drill, observability/tracing/metrics, S3 storage adapter,
  multi-instance checks and documentation/portfolio assets.

## [1.0.0] - 2026-12-17

### Added
- Initial verified enterprise ITSM platform: authentication with MFA and refresh rotation, incidents,
  service requests, changes, problems, SLA policies and holidays, knowledge base, AI classification and
  recommendations with offline fallback, assets/risks, analytics, scorecards, notifications, audit log,
  workflows, admin UI, Docker images/compose, CI, security probes, Playwright E2E and operational docs.
