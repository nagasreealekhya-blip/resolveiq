# ResolveIQ - Acceptance criteria for the 13 areas

Date: 2026-12-21 (Phase 0 reconciled 2026-12-22; architecture pilots/fitness evidence 2026-12-22). These are the measurable bars for scoring an area 10. Current status uses the same
classification as `MASTER_GAP_AUDIT.md`: VERIFIED / PARTIALLY VERIFIED / NOT IMPLEMENTED /
NOT TESTED / BLOCKED BY EXTERNAL RESOURCE. **No target below is claimed as met.**

## Summary

| # | Area | Area-level target | Current status |
|---|---|---|---|
| 1 | Architecture | Modular, extensible, independently validated | PARTIALLY VERIFIED |
| 2 | Backend | Complete transactional, audit and failure guarantees | PARTIALLY VERIFIED |
| 3 | Frontend & UX | Full accessibility and usability verification | PARTIALLY VERIFIED |
| 4 | Database | HA, failover, recovery and tuning evidence | PARTIALLY VERIFIED |
| 5 | Security | Independent pen test and remediation | BLOCKED BY EXTERNAL RESOURCE |
| 6 | API & docs | Complete runtime contract verification | PARTIALLY VERIFIED |
| 7 | AI | Improved held-out quality, explainability, safety | PARTIALLY VERIFIED |
| 8 | Testing | Comprehensive coverage, mutation, stable E2E | PARTIALLY VERIFIED |
| 9 | Performance | Predictable latency and capacity | PARTIALLY VERIFIED |
| 10 | DevOps | Real staging/production deployment verification | BLOCKED BY EXTERNAL RESOURCE |
| 11 | Observability | End-to-end alert delivery and SLO evidence | PARTIALLY VERIFIED |
| 12 | Documentation | One accurate, automatically verified source of truth | PARTIALLY VERIFIED |
| 13 | Portfolio | Live demo, video, professional case study | BLOCKED BY EXTERNAL RESOURCE |

## 1. Architecture

| Criterion | Target | Verification | Status |
|---|---|---|---|
| One module template per domain | 100% of domains | Review + lint rule | PARTIALLY VERIFIED (API template documented; frontend template applied to `modules/categories` and `modules/workflows` pilots; remaining admin forms tracked in `docs/plans/ADMIN_FORMS.md`) |
| No controller touches Prisma | 0 controllers | `architecture.spec.ts` | VERIFIED |
| No circular dependencies | 0 cycles | Fitness test | VERIFIED (API cycle scan + web relative-import cycle scan in `boundary-check.mjs`; detector unit tests 6/6) |
| Cross-zone imports | 0 violations | `boundary-check.mjs` | VERIFIED (87 zone files; web graph 73 files, 0 cycles, 0 module-boundary violations; 2026-12-22) |
| Shared contracts have >=2 consumers | all | Import graph check | VERIFIED (`scripts/shared-consumers.mjs`: 14/14 exports consumed by api + web; unit tests 6/6; API + web builds pass; static import check, not runtime proof) |
| ADR for every major decision | complete | ADR index review | VERIFIED (ADRs 0001-0017 cover the major boundaries; remaining tactical choices stay in the `docs/DECISIONS.md` running list by design) |

## 2. Backend

| Criterion | Target | Verification | Status |
|---|---|---|---|
| Sensitive mutations audited | 100% | Endpoint audit matrix | VERIFIED (static matrix `scripts/audit-coverage.mjs`: 88/88 mutation operations classified, 76 mapped to audit action literals adjacent to audit writes, 12 explicit exemptions, drift-gated in CI; 2026-12-23) |
| Workflow incident mutations audited + historical | 100% | Unit + integration tests | VERIFIED (audit + history written in the same transaction; unit 20/20 + real-Postgres suite 10/10, 2026-12-22) |
| Lost updates under concurrency | 0 | Real-Postgres race tests | VERIFIED (core paths) |
| Transaction rollback leaves no partial rows | 0 | `integration-db.spec.ts` | VERIFIED |
| Retry exhaustion / dead-letter / replay | covered | Workflow tests | VERIFIED (unit + real-Postgres idempotent replay, 3-attempt `DEAD_LETTER`, one-attempt permanent `FAILED`, 2026-12-22) |
| Version conflicts under workflow actions | covered | Tests | VERIFIED (unit lost-race retry + real-Postgres concurrent dispatch race, 2026-12-22) |

## 3. Frontend & UX

| Criterion | Target | Verification | Status |
|---|---|---|---|
| Axe violations | 0 critical/serious | Playwright axe spec | VERIFIED (automated scope) |
| Manual NVDA review | pass | Recorded audit | NOT TESTED |
| WCAG 2.2 AA audit | pass | Independent report | BLOCKED BY EXTERNAL RESOURCE (auditor) |
| Keyboard-only operation of core flows | 100% | E2E keyboard specs | VERIFIED (Chromium/Firefox; WebKit platform skip) |
| Responsive 375/768/1280 | no overflow | E2E assertions | VERIFIED |
| Reduced motion / 200% zoom / high contrast | pass | Manual checks | NOT TESTED |
| Bespoke forms for workflow-heavy admin pages | 100% | Review | PARTIALLY VERIFIED (categories + workflows migrated to `apps/web/modules/*` 2026-12-22; users, teams, service catalog, priorities, permissions remain `CrudPage` per `docs/plans/ADMIN_FORMS.md`) |

## 4. Database

| Criterion | Target | Verification | Status |
|---|---|---|---|
| Migration apply + rollback | pass | `rollback-drill.mjs` | VERIFIED |
| Restore into a clean DB | row-for-row match | `restore-verify.mjs` | VERIFIED |
| Connection pool sized from measurement | documented | Load + saturation test | VERIFIED (measured 2026-12-22: 21 concurrent connections at 100 users vs default 25; guidance documented) |
| Connection exhaustion behavior | graceful | Test | VERIFIED (pool saturation → P2024 → 503 + Retry-After; unit-tested and reproduced with `pool-check.mjs`) |
| Redis restart / recovery | pass | `shared-state.spec.ts`, multi-instance check | VERIFIED |
| Redis failover | pass | Second host | BLOCKED BY EXTERNAL RESOURCE |
| Point-in-time recovery | measured | Staging PG | BLOCKED BY EXTERNAL RESOURCE |
| Backup retention + automated verification | scheduled | Cron/CI | PARTIALLY VERIFIED |
| RTO / RPO documented | measured | Drill | VERIFIED (measured 2026-12-22: backup 1 s, restore+verify 7.4 s on the dev dataset; RPO <= 24 h daily dumps, RTO target <= 30 min — `docs/operations/BACKUP_RESTORE.md`) |
| Slow queries at realistic volume | measured | 100k EXPLAIN report | VERIFIED |

## 5. Security

| Criterion | Target | Verification | Status |
|---|---|---|---|
| Independent penetration test | report | External | BLOCKED BY EXTERNAL RESOURCE |
| Critical/high findings open | 0 | Report | NOT TESTED |
| Dependency audit | 0 high/critical | `pnpm audit` in CI | VERIFIED (1 dev-only moderate) |
| Container scan | 0 fixable high/critical | Trivy in CI | VERIFIED |
| SBOM generated | yes | CI artifact | VERIFIED (CycloneDX 1.5, 1,006 components, drift gate + CI artifact) |
| Dependency provenance | yes | CI artifact | PARTIALLY VERIFIED (SBOM artifact gated; deploy workflow configured for buildx provenance+SBOM and GitHub-signed attestations per image, statically checked by `ops-config-check`; workflow not yet executed, so no attestation produced) |
| Secret scanning | yes | CI | VERIFIED (working tree + full history in CI; 0 findings 2026-12-22) |
| Edge rate limiting | configured | Edge config | PARTIALLY VERIFIED (nginx + K8s configs statically checked; `nginx -t` in CI; live enforcement not load-tested) |
| MFA / rotation / CSRF / IDOR probes | pass | `security-checks.mjs` | VERIFIED |

> ZAP baseline is not a penetration test and is not counted as one.

## 6. API & documentation

| Criterion | Target | Verification | Status |
|---|---|---|---|
| Runtime contract per OpenAPI path | 100% | New contract script | VERIFIED (138/138 auth, 60/60 GETs 0 skips with temp fixtures, request schemas on 56 DTOs, 68/68 request validations, 94/94 negative validation rejections -> 400, write-path sweep 85/85 documented mutating operations executed with success responses, 161/161 response validations, PASS 2026-12-22) |
| Response schema validation | 100% | Contract script | VERIFIED (148/148 operations declare success schemas; 70/70 live responses validated) |
| Auth/authz contract | 100% | Permission matrix | VERIFIED (live scratch DB 2026-12-23: all 138 protected operations reject unauthenticated calls with 401 in `api-contract.mjs`; `permission-matrix.mjs` covers 55 authenticated GET routes + 29 safe mutation probes across 4 roles with 722 checks / 0 failures; timeline IDOR probe covered by security checks + unit tests) |
| Backward-compatibility check | automated | Schema diff | VERIFIED (`api-compat.mjs` gate + 15 tests; pre-commit 388 compatible / 0 breaking) |
| Deprecation policy + test | documented + tested | Review + test | VERIFIED (policy documented; compat tests cover deprecation) |
| Web consumer paths documented | 0 undocumented | `web-contract.mjs` | VERIFIED |
| OpenAPI drift | 0 | CI | VERIFIED |
| CHANGELOG | maintained | Review | PARTIALLY VERIFIED (release notes) |

## 7. AI

| Criterion | Target | Verification | Status |
|---|---|---|---|
| Held-out category accuracy | >=90% | Eval CLI | NOT MET (89.5%, 0.5pp short - 2026-12-25) |
| Category macro F1 | >=0.88 | Eval CLI | VERIFIED (0.898 held-out - 2026-12-25) |
| Priority macro F1 | >=0.85 | Eval CLI | NOT MET (66.6% overall / 58.9% held-out macro F1; exact accuracy 63.3% overall / 54.9% held-out - improved 2026-12-26 via enterprise-scale + confirmed-active-threat severity wording under the held-out rule; the held-out remainder is MEDIUM/HIGH boundary judgement) |
| Severe-priority recall | >=95% | Eval CLI | NOT MET (80.8% held-out - 2026-12-25) |
| Schema-valid responses | 100% | Zod tests | VERIFIED (invalid -> fallback) |
| Privileged actions triggered by AI | 0 | Code review | VERIFIED |
| Calibration reported | yes | Report | VERIFIED (bucket table + ECE 9.1% over 417 cases in `docs/performance/ai-eval-report.md`; the 0.6-0.7 bucket is now under-confident: 65% confidence vs 87% accuracy) |
| Train/val/test + duplicate control | yes | Eval engine | VERIFIED (hash-banded 3-way split 184/71/162 and normalized-text dedupe that flags label conflicts; shipped set: 0 duplicates, 0 conflicts; `ai-eval.spec.ts` covers determinism, disjointness and the math) |
| Prompt injection suite | pass | `ai-injection.spec.ts` | VERIFIED |
| Provider outage/timeout/malformed | pass | `ai-provider.spec.ts` | VERIFIED |

Targets are engineering goals, not certified thresholds; accept a model only with confidence intervals and per-class results.

## 8. Testing

| Criterion | Target | Verification | Status |
|---|---|---|---|
| Line coverage, critical modules | >=90% | Coverage report | PARTIALLY VERIFIED |
| Mutation score, critical modules | >=85% | Stryker | VERIFIED for the mutated set (sla 99.23, sanitizer 91.30, TOTP 88.78, MFA crypto 88.57, step-up 87.76, changes 87.76, risk-scoring 87.67); the remaining gap is the unmutated auth/RBAC/approvals/incident services |
| Release-critical E2E stability | 100% over repeated runs | CI history | PARTIALLY VERIFIED |
| Unexplained skipped tests | 0 | Triage log | PARTIALLY VERIFIED (37 documented skips) |
| Security regression | pass | `security-checks.mjs` | VERIFIED |
| Real-Postgres integration | pass | `integration-db.spec.ts` | VERIFIED |
| Flake rate tracked | yes | Dashboard | VERIFIED (repeatable `scripts/e2e-flake.mjs`; measured 0 flaky/51 active after fixing the one found flake; Chromium only) |
| Fault injection | covered | Tests | NOT IMPLEMENTED |

## 9. Performance

| Criterion | Target | Verification | Status |
|---|---|---|---|
| Ordinary API p95 | <=500 ms | Load ladder | NOT MET (~2.3 s worst mix) |
| Ordinary API p99 | <=1 s | Load ladder | NOT MET |
| Error rate | <=0.1% | Load ladder | VERIFIED (0 errors in measured runs) |
| 100-user workload stable | yes | Load ladder | VERIFIED (measured, single host) |
| 200/500 users | measured | Load ladder | VERIFIED (2026-12-23: 0 errors at both levels, ~186 rps saturation, single host) |
| 30-minute soak | no leak | Soak test | VERIFIED (2026-12-26, single instance: 234,700 requests, 0 errors, no leak signal - `docs/verification/soak-30min-2026-12-26.md`; multi-instance soak pending) |
| Per-endpoint budgets | defined | Config | VERIFIED (`BUDGET_ENDPOINT_MS` + global budgets, enforced by the nightly load gate; `scripts/lib/load-budget.mjs`, 14 unit tests) |
| Analytics optimized vs baseline | improved | Benchmark | VERIFIED (p95 1769 -> 1324 ms) |

No capacity claim beyond what was measured on this host.

## 10. DevOps

| Criterion | Target | Verification | Status |
|---|---|---|---|
| Real staging deployment | executed | Deploy log | BLOCKED BY EXTERNAL RESOURCE |
| Rollback on staging | executed | Drill record | BLOCKED BY EXTERNAL RESOURCE |
| Restore on staging | executed | Drill record | BLOCKED BY EXTERNAL RESOURCE |
| DNS + TLS | configured | Staging | BLOCKED BY EXTERNAL RESOURCE |
| Secrets in a secret manager | yes | Review | NOT IMPLEMENTED |
| Health/readiness probes | working | Local + staging | VERIFIED (local) |
| Restart / reboot recovery | tested | Staging | NOT TESTED |
| Deploy-failure recovery | tested | Staging | NOT TESTED |
| Images build + scan | pass | CI | VERIFIED |
| K8s manifests render | pass | kustomize | VERIFIED (not applied) |

## 11. Observability

| Criterion | Target | Verification | Status |
|---|---|---|---|
| Metrics endpoint | working | Live | VERIFIED |
| OTel tracing | working | Live spans | VERIFIED |
| Grafana dashboard | provisioned | Local stack | PARTIALLY VERIFIED |
| Alert rules lint | pass | `promtool` | VERIFIED |
| Alert fires | verified | Recorded 2026-12-20 | VERIFIED |
| Alert delivery to a channel | verified | Staging | PARTIALLY VERIFIED (Alertmanager routes critical/warning to validated local webhook sink; real channel + live delivery in staging pending) |
| SLIs defined | yes | Config | VERIFIED (`ops/prometheus/slo-rules.yml`, `docs/operations/SLO.md`) |
| SLOs + error budget | measured | Reporting window | PARTIALLY VERIFIED (99.5% availability / 95% <3 s over 30 days defined with burn-rate alerts; `scripts/slo-report.mjs` report generator + synthetic drill executed 2026-12-23; no measured 30-day staging window yet) |
| Weekly reports | produced | Artifact | PARTIALLY VERIFIED (scheduled `.github/workflows/slo-report.yml` + `scripts/slo-report.mjs` artifact upload; not executed against a live Prometheus host yet) |
| DB/Redis/queue alerts | configured | Rules | VERIFIED (local config+unit: 8 alert rules incl. DB down, `resolveiq_redis_up == 0`, workflow dead-letter and permanent failure; `ops-config-check` + `ops-config.test` validate required fields/backing metrics; API emits `resolveiq_database_up`/`resolveiq_redis_up`/`workflow_runs_total` with unit tests. Real `promtool` on the new rules runs in CI; live cluster firing not run locally) |
| Incident runbooks + drill | done | Record | PARTIALLY VERIFIED (alert runbook in `docs/operations/SLO.md` expanded for DB/Redis/workflow; local synthetic SLO-report drill executed 2026-12-23 in `docs/verification/slo-report-drill-2026-12-23.md`; real staging incident drill + external channel still pending) |

Proposed SLOs: availability 99.9%, ordinary API p95 500 ms, critical-incident creation success 99.9% - measured over an agreed window, not inferred from one test. The currently configured SLOs are conservative starting targets (99.5% availability, 95% of requests under 3 s, 30-day rolling window) in `docs/operations/SLO.md`; measured history is still required before claiming either target.

## 12. Documentation

| Criterion | Target | Verification | Status |
|---|---|---|---|
| Single authoritative guide | yes | `PROJECT_GUIDE.md` | VERIFIED |
| Test counts correct | 100% | Automated generation | VERIFIED (generated `docs/quality/EVIDENCE.md`/`EVIDENCE.json` from the real Jest + coverage artifacts; CI drift gate) |
| Duplicate/obsolete reports removed | 0 | Review | VERIFIED (8 historical reports archived under `docs/history/` with index + banners) |
| Historical snapshots marked | 100% | Review | VERIFIED (every archived file carries an archive banner pointing at `docs/quality/`) |
| Link validation | automated | CI | VERIFIED (`docs-check.mjs`: 61 links across 64 files, 0 broken) |
| Env vars documented | 100% | `.env.example` review | VERIFIED (`docs/configuration.md` covers 45/45 variables; CI-gated by `docs-check.mjs`) |
| Threat model | present | Doc | VERIFIED |
| Runbooks | complete | Doc | PARTIALLY VERIFIED (SLO/alert runbook expanded with DB/Redis/workflow alerts; local synthetic report drill done; real incident drill not run) |
| Release notes versioned | maintained | Doc | VERIFIED |

## 13. Portfolio

| Criterion | Target | Verification | Status |
|---|---|---|---|
| Public live demo | working | URL | BLOCKED BY EXTERNAL RESOURCE |
| Domain + HTTPS | configured | URL | BLOCKED BY EXTERNAL RESOURCE |
| Restricted demo accounts + synthetic data | enforced | Permission test | NOT IMPLEMENTED (demo data exists) |
| Safe demo reset | works | `demo-reset.mjs` | VERIFIED (local) |
| 5-8 min product video | published | Link | NOT IMPLEMENTED |
| 2 min architecture video | published | Link | NOT IMPLEMENTED |
| Case study | complete | Doc | VERIFIED |
| Diagrams (architecture, ER, deployment) | present | Docs | VERIFIED |
| Screenshots of major workflows | complete | Docs | PARTIALLY VERIFIED |
| Public roadmap + release history | published | Repo | PARTIALLY VERIFIED |
| Security disclosure policy | published | `SECURITY.md` | VERIFIED |
| Implemented vs independently verified | explained | This register | PARTIALLY VERIFIED |
