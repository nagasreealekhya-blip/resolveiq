# ResolveIQ — AI-Powered IT Service Management & Incident Resolution Platform

Enterprise ITSM platform (single-organization deployment): incidents, service requests, SLA, knowledge base, problems, changes, assets, risks, infrastructure monitoring, notifications, analytics, scorecards, audit — with AI classification/troubleshooting via local Ollama (graceful offline fallback). Multi-tenancy is **not** implemented; see `docs/SAAS_ASSESSMENT.md` for the assessed design required before serving multiple organizations.

## Features
All modules in the master spec: cookie auth + refresh rotation (reuse revokes all sessions) with DB-reloaded permissions (no stale JWT authorization), **TOTP MFA** (AES-GCM-encrypted secrets, one-time recovery codes, replay protection, step-up re-auth for sensitive admin actions), RBAC (SUPER_ADMIN/MANAGER/AGENT/EMPLOYEE server-enforced, designated-approver rules), users/teams, incidents (transitions/comments/internal-notes/attachments/history/escalation/related), service requests w/ approvals and a **service catalog** (prefill + approval routing), SLA policies+breach scheduler+holidays, KB (publish/tags/feedback/full-text), AI classify/recommend/summarize/similar/route/trends/chat/**predictive risk** (Ollama when reachable, Zod-validated heuristic fallback, accept/reject), problems, changes w/ unanimous approvals, **assets**, **risks** (server-computed inherent/residual scores), **infrastructure status monitoring** (`infrastructure:read`), in-app notifications + preferences, real-data dashboard/analytics, scorecards (+snapshots), audit logs, secure file uploads, class-validator DTOs on all write endpoints, correlation IDs + structured request logs.

## Stack
Next.js 15 + React 19 + TS + Tailwind + TanStack Query | NestJS 11 + TS + Swagger | PostgreSQL + Prisma 5.22 (migrations in `prisma/migrations/`) | Ollama optional (`qwen2.5:3b` live-verified locally; heuristic fallback otherwise) | OpenTelemetry tracing (opt-in) + Prometheus metrics | pnpm workspaces, Docker Compose, GitHub Actions.

## Architecture & structure
See `docs/architecture.md`, `docs/database-design.md`, `prisma/schema.prisma`. Monorepo: `apps/web`, `apps/api`, `packages/shared`, `prisma/`, `docs/`, `scripts/`, `tests/e2e`.

## Quick start (Windows)
```powershell
corepack pnpm install
corepack pnpm --filter @resolveiq/shared build   # required once: api/web import @resolveiq/shared from dist
copy .env.example .env   # set DATABASE_URL (local PG: postgresql://postgres:<your-pg-password>@localhost:5432/resolveiq) + JWT_SECRET; also copy to apps\api\.env
# create DB resolveiq in PostgreSQL first
corepack pnpm --filter @apps/api db:generate
corepack pnpm --filter @apps/api db:push        # existing workflow; or on a FRESH database: prisma migrate deploy --schema prisma/schema.prisma
corepack pnpm --filter @apps/api db:seed
corepack pnpm --filter @apps/api db:seed:demo   # optional: rich demo data (see scripts/demo-reset.mjs)
corepack pnpm --filter @apps/api dev:server   # compiles once, then runs dist with node --watch (http://localhost:4000/api/v1, docs: /api/docs)
# live-reload workflow: run "pnpm --filter @apps/api dev:watch" (tsc -w) in a second terminal
corepack pnpm --filter @apps/web dev:app      # http://localhost:3000
```
Docker alternative: `docker compose up -d db` then same commands. Full stack (db + api + web): `docker compose build api web`, `docker compose up -d db`, push schema + seed in a one-off api container, then `docker compose up -d api web` — see `docs/deployment.md`. Full guide: `docs/installation.md`. Troubleshooting: pnpm not found → use `corepack pnpm`; port in use → change PORT / kill node; DB auth → check pg password in DATABASE_URL.

## Demo accounts (seed)
| Email | Password | Role |
|---|---|---|
| admin@resolveiq.local | Admin@12345 | SUPER_ADMIN |
| manager@resolveiq.local | Manager@123 | MANAGER |
| agent@resolveiq.local | Agent@12345 | AGENT |
| employee@resolveiq.local | Employee@123 | EMPLOYEE |

## AI configuration
`OLLAMA_URL=http://localhost:11434`, `OLLAMA_MODEL=qwen2.5:3b` in .env (qwen3.5:9b also present locally). Alternatively set `LLM_PROVIDER=openai-compatible` with `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL` to use any OpenAI-compatible chat endpoint (OpenAI, vLLM, LM Studio, llama.cpp). Whichever backend is configured, output goes through the same Zod validation, timeout and heuristic fallback. Measured on this CPU: live classify ≈19–25s → with the shipped `AI_TIMEOUT_MS=5000` the validated heuristic fallback answers interactively; raise the timeout on faster hardware for live generation. App works fully offline. Never expose Ollama or a provider key publicly. In Docker, host Ollama must bind beyond loopback (`OLLAMA_HOST=0.0.0.0`) or the fallback stays active.

AI quality is **measured, not claimed**: on the 417-case labeled set the heuristic fallback scores category accuracy **90.9%** (macro F1 91.0%), exact priority **63.3%** (macro F1 66.6%), severe-priority recall 84.8%, with a held-out 40% test split reported separately (test half: category 89.5%, macro F1 89.8%, exact priority 54.9%) - the headline includes the tuning half, so the test number is the one to trust — see `docs/performance/ai-eval-report.md`. Treat AI output as advisory: it is Zod-validated and never executes privileged actions.

## Testing
```powershell
corepack pnpm --filter @apps/api test     # unit + AI evaluation: SLA, AI schema/fallback, email, risk, MFA, catalog, shared state, OpenAPI response schemas (current counts are generated in docs/quality/EVIDENCE.md)
corepack pnpm --filter @apps/api ai:eval  # reproducible AI report (417 labeled cases) → docs/performance/ai-eval-report.md
corepack pnpm --filter @apps/api ai:bench # classifier benchmark: heuristic vs installed Ollama models → docs/performance/ai-benchmark-report.md
corepack pnpm --filter @apps/api build    # tsc
corepack pnpm --filter @apps/web build    # next build
node scripts/security-checks.mjs          # security regression vs running API (22/22, includes MFA bypasses)
node scripts/secret-scan.mjs             # high-confidence secret scan over tracked + non-ignored files (CI gate)
node scripts/api-compat.mjs --base HEAD  # OpenAPI backward-compatibility gate (CI on PR/push)
node scripts/load-test-auth.mjs 100 300   # authenticated load @100 concurrency (0 errors measured)
node scripts/backup-db.mjs                # pg_dump backup (restore verified)
```
Playwright E2E in `tests/e2e` (Chromium, Firefox and WebKit projects; **186 tests: 149 passed / 37 skipped** on 2026-12-20 - the skips are 36 opt-in pixel baselines plus one documented WebKit platform case - including the MFA, CSP, accessibility (axe), keyboard-only, responsive, mobile-navigation, asset/risk/infrastructure/AI-risk, service-catalog, auth round-trip, attachment, RBAC-edit, SLA-admin, workflow-automation and cross-browser screenshot specs - see `docs/testing.md` and `docs/IMPLEMENTATION_STATUS.md`).

## API / Security / Deployment
Swagger: http://localhost:4000/api/docs · Security checklist: `docs/security.md` · Deployment: `docs/deployment.md`

## Documentation
Start at [`docs/PROJECT_GUIDE.md`](docs/PROJECT_GUIDE.md) — the authoritative current-state guide with a "where to read what" index.
- Install: [`docs/installation.md`](docs/installation.md) · Deploy/operate: [`docs/deployment.md`](docs/deployment.md), [`docs/observability.md`](docs/observability.md)
- Architecture & decisions: [`docs/architecture.md`](docs/architecture.md), [`docs/adr/`](docs/adr/README.md) · Data model: [`docs/database-design.md`](docs/database-design.md)
- API: [`docs/api-documentation.md`](docs/api-documentation.md), [`docs/openapi.json`](docs/openapi.json) · AI quality: [`docs/performance/ai-eval-report.md`](docs/performance/ai-eval-report.md)
- Security: [`docs/security.md`](docs/security.md), [`docs/audit/SECURITY_VALIDATION.md`](docs/audit/SECURITY_VALIDATION.md) · Performance: [`docs/performance/benchmark.md`](docs/performance/benchmark.md)
- Demo script: [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md) · Phase history: [`docs/IMPLEMENTATION_STATUS.md`](docs/IMPLEMENTATION_STATUS.md) · Release notes: [`docs/RELEASE_NOTES.md`](docs/RELEASE_NOTES.md) · Changelog: [`docs/CHANGELOG.md`](docs/CHANGELOG.md)
- Configuration reference: [`docs/configuration.md`](docs/configuration.md) (CI-gated against `.env.example`) - Generated evidence: [`docs/quality/EVIDENCE.md`](docs/quality/EVIDENCE.md) (drift-gated in CI) - Claim register: [`docs/quality/VERIFICATION_REGISTER.md`](docs/quality/VERIFICATION_REGISTER.md) - Archived historical reports: [`docs/history/README.md`](docs/history/README.md)

## Screenshots
Captured from the running app with Playwright (`node scripts/screenshots.mjs`):

| Login | Dashboard |
|---|---|
| ![Login](docs/screenshots/login.png) | ![Dashboard](docs/screenshots/dashboard.png) |

| Incidents | Incident detail (AI assistant) |
|---|---|
| ![Incidents](docs/screenshots/incidents.png) | ![Incident detail](docs/screenshots/incident-detail.png) |

| Assets | Risks |
|---|---|
| ![Assets](docs/screenshots/assets.png) | ![Risks](docs/screenshots/risks.png) |

| Infrastructure | Predictive AI risk |
|---|---|
| ![Infrastructure](docs/screenshots/infrastructure.png) | ![AI risk](docs/screenshots/ai-risk.png) |

| Analytics | Knowledge base |
|---|---|
| ![Analytics](docs/screenshots/analytics.png) | ![Knowledge base](docs/screenshots/knowledge-base.png) |

| Admin users | |
|---|---|
| ![Admin users](docs/screenshots/admin-users.png) | |

Architecture diagrams (system context, request lifecycle, domain ER, Docker deployment): [`docs/architecture.md`](docs/architecture.md) ·
Portfolio case study (problem, decisions, verification results, demo walkthrough): [`docs/PORTFOLIO_CASE_STUDY.md`](docs/PORTFOLIO_CASE_STUDY.md)

## Pre-publishing / production warnings
- Demo seed passwords below are **development-only** — change them and generate a strong `JWT_SECRET` (≥32 chars, enforced in production) before any shared deployment.
- `.env` is gitignored — never commit real secrets, SMTP credentials, or database dumps. Verified: no tracked file contains the local DB password or dev JWT secret.
- Load-test honesty: authenticated mixed-API test at 100 concurrency passed with **0 errors but p95 ≈ 2.26s** (analytics-heavy); see verification results below.

## Release verification (executed 2026-12-17, this machine) — historical snapshot in `docs/history/RELEASE_READINESS.md`
- Audit+hardening: KB-draft/internal-note leaks, approval bypasses, AI IDOR, default-password, mass-assignment fixed; DTOs everywhere; DB-reloaded permissions (demotion→403, deactivation→401 probe-verified).
- New modules verified by permission-matrix probe (33 checks): Assets, Risks, Infrastructure (`infrastructure:read`), AI Risk — incl. duplicate-serial → 400 fix.
- Database: fresh DB `migrate deploy` + existing-DB copy (`migrate resolve` + deploy) converge to identical final schema (diff empty both ways); seed idempotent ×2; backup→restore into scratch DB verified.
- Docker fresh stack (current code): build, migrate deploy, production seed guard, health/login, duplicate-serial 400 in container — all OK.
- Live Ollama classify via API: 201 in 19.1s (qwen2.5:3b). Load @100×300: 300/300 ok, 0 errors, 188.8 rps (p50 381ms/p95 1352ms; demo dataset, this host).
- Regression: unit 19/19 · security-checks 11/11 · smoke PASS · Playwright E2E 11/11 · API+web builds OK.

## Final verification results (executed 2026-12-16, this machine)
- Prisma schema valid; pushed to fresh DB `resolveiq_fresh` (pre-existing `resolveiq` DB data preserved untouched); seed OK.
- API TypeScript build ✅ · Unit tests 8/8 ✅ · Integration smoke (login→incident lifecycle→AI→KB→analytics) PASS ✅
- Web production build ✅ (39 routes) · ESLint clean ✅ · /login HTTP 200 ✅ · API `/health` database=up ✅
- Load smoke: 200 requests @25 concurrency → 200 ok, 0 errors, ~200 rps, p50 80ms / p95 184ms / p99 349ms (health endpoint; not a 100-user capacity claim).
- AI: Ollama `qwen2.5:3b` (pulled & benchmarked): warm tiny replies ~12s, full classify >60s (~1.8 tok/s CPU, sometimes enum-invalid → Zod rejects) → validated heuristic fallback active with 5s timeout (`AI_TIMEOUT_MS`, `num_predict=150`, `num_ctx=1024`). On faster hardware live generation engages automatically.
- Playwright E2E: **11/11 passed** (4-role logins, incident lifecycle+comment, KB vote, admin/RBAC nav, unauth redirect) — found & fixed label-association a11y bug + dashboard RBAC for agent/employee.
- Security regression (`scripts/security-checks.mjs`): **11/11 PASS** — incl. CSRF origin check (new), refresh-rotation reuse rejection, IDOR 403, SQLi probe.
- Email: configurable SMTP adapter (`SMTP_*` env, templates, 3-attempt retry, no-op when unconfigured) wired to password-reset + optional notification emails; unit-tested via stream transport.
- SLA holidays: `Holiday` model + `/sla/holidays` CRUD + seed; business-hours calc skips weekends **and holidays** (unit-tested).
- Authenticated load (mixed incidents/analytics/KB/notifications): 25/50/100 concurrency ×300 → **0 errors**; @100 after optimization ~111 rps, p50 558ms p95 2257ms; analytics avg 2091→1504ms after groupBy/slim-list fixes. Bottleneck remains analytics on larger datasets.
- Docker compose stack (db + api + web): built and booted successfully on alternate host ports — `/api/v1/health` 200 `database:up`, login 201, web `/login` 200 (see docs/deployment.md).
