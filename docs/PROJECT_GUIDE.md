# ResolveIQ — current-state project guide

Authoritative entry point. Everything here was true at the last verified commit on
`main` (2026-12-21). When a number conflicts with an older dated report, trust this guide and `docs/IMPLEMENTATION_STATUS.md`.

## What it is
A single-organization ITSM platform: incidents, service requests + catalog, SLA,
knowledge base, problems, changes with approvals, assets, risks, infrastructure
status, notifications, analytics, scorecards, audit, TOTP MFA, RBAC, and advisory AI
(Ollama when available, deterministic heuristic fallback otherwise).
Multi-tenancy is **not** implemented (see `docs/SAAS_ASSESSMENT.md`).

## Stack and layout
Next.js 15 + React 19 (web) · NestJS 11 + Prisma 5.22 + PostgreSQL 16 (api) ·
OpenTelemetry (opt-in) + Prometheus metrics · pnpm workspaces · Docker Compose · GitHub Actions.

```
apps/api      NestJS API (feature modules + common/ infrastructure)
apps/web      Next.js App Router frontend
packages/shared  cross-app contracts
prisma/       schema.prisma, migrations, seed
scripts/      verification, load, backup, contract, multi-instance checks
tests/e2e     Playwright specs
docs/         all documentation (this guide indexes it)
ops/          Prometheus alert rules + Grafana dashboard/provisioning
```

## Where to read what
| Need | Document |
|---|---|
| Install and run (Windows) | `docs/installation.md`, `README.md` quick start |
| How the system is structured | `docs/architecture.md` (diagrams + layering rules) |
| Why decisions were made | `docs/adr/`, `docs/DECISIONS.md` |
| API reference | `docs/api-documentation.md`, Swagger at `/api/docs`, `docs/openapi.json` |
| Data model | `docs/database-design.md`, `prisma/schema.prisma` |
| Security posture | `docs/security.md`, `docs/audit/SECURITY_VALIDATION.md`, `docs/security/THREAT_MODEL.md` |
| AI quality | `docs/performance/ai-eval-report.md` (regenerate: `pnpm --filter @apps/api ai:eval`); classifier comparison `docs/performance/ai-benchmark-report.md` (regenerate: `pnpm --filter @apps/api ai:bench`) |
| Performance | `docs/performance/benchmark.md` |
| Observability | `docs/observability.md` |
| Accessibility | `docs/ACCESSIBILITY.md` |
| Deployment/operations | `docs/deployment.md`, `docs/retention.md` |
| Transaction safety | `docs/audit/TRANSACTION_BOUNDARIES.md` |
| Portfolio/demo | `docs/PORTFOLIO_CASE_STUDY.md`, `docs/DEMO_SCRIPT.md`, `docs/screenshots/` |
| Phase history | `docs/IMPLEMENTATION_STATUS.md` |

## Verified state
- Unit/AI/integration suites: **609 passed**, 7 opt-in DB tests skipped (`pnpm --filter @apps/api test`; 67 suites).
- Playwright E2E: **186 tests: 149 passed / 37 skipped** across Chromium, Firefox and WebKit (`pnpm --filter @apps/web exec playwright test --config ../../playwright.config.ts`, servers running; skips = opt-in pixel baselines + one WebKit platform case).
- Builds: API `tsc` and web `next build` green; web `next lint` clean.
- Security: permission matrix PASS, `security-checks.mjs` 22/22, ZAP baseline 0 failures, Trivy secret scan clean, `pnpm audit` 1 dev-only moderate.
- Governance gates: API compatibility (`scripts/api-compat.mjs`, HEAD diff 297 compatible / 0 breaking) and secret scan (`scripts/secret-scan.mjs`, 401 files / 0 findings) are wired into CI; script unit tests 28/28.
- Multi-instance: shared Redis state, Redis outage/recovery, cross-instance sessions, S3 attachment storage and backup/restore verified (Phase 6 evidence).

## Run it in 6 commands
```powershell
corepack pnpm install
corepack pnpm --filter @resolveiq/shared build   # workspace contracts are consumed from dist
copy .env.example .env      # set DATABASE_URL + JWT_SECRET (and MFA_ENCRYPTION_KEY for MFA)
corepack pnpm --filter @apps/api db:push; corepack pnpm --filter @apps/api db:seed
corepack pnpm --filter @apps/api dev:server   # http://localhost:4000/api/v1
corepack pnpm --filter @apps/web dev:app      # http://localhost:3000
```
Demo accounts after seed: `admin@resolveiq.local / Admin@12345` (and manager/agent/employee variants).

## Known boundaries
Single tenant; AI generation is not interactive on slow CPUs (fallback is the verified mode); email delivery needs SMTP credentials; independent pen test and manual WCAG review are external. Full list: `docs/IMPLEMENTATION_STATUS.md` → Known limitations.
