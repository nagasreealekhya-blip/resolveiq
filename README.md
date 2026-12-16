# ResolveIQ — AI-Powered IT Service Management & Incident Resolution Platform

Enterprise ITSM SaaS: incidents, service requests, SLA, knowledge base, problems, changes, notifications, analytics, scorecards, audit — with AI classification/troubleshooting via local Ollama (graceful offline fallback).

## Features
All modules in the master spec: cookie auth + refresh rotation, RBAC (SUPER_ADMIN/MANAGER/AGENT/EMPLOYEE server-enforced), users/teams, incidents (transitions/comments/attachments/history/escalation/related), service requests w/ approvals, SLA policies+breach scheduler, KB (publish/tags/feedback/full-text), AI classify/recommend/summarize/similar/route/trends/chat (Zod-validated, accept/reject, offline heuristic), problems, changes w/ approvals, in-app notifications + preferences, real-data dashboard/analytics, scorecards (+snapshots), audit logs, secure file uploads.

## Stack
Next.js 14 + React + TS + Tailwind + TanStack Query + Recharts | NestJS 10 + TS + Swagger | PostgreSQL + Prisma 5.22 | Ollama (qwen3.5:9b tested locally) | pnpm workspaces, Docker, GitHub Actions.

## Architecture & structure
See `docs/architecture.md`, `docs/database-design.md`, `prisma/schema.prisma`. Monorepo: `apps/web`, `apps/api`, `packages/shared`, `packages/config`, `prisma/`, `docs/`, `scripts/`, `tests/e2e`.

## Quick start (Windows)
```powershell
corepack pnpm install
copy .env.example .env   # set DATABASE_URL (local PG: postgresql://postgres:<your-pg-password>@localhost:5432/resolveiq) + JWT_SECRET; also copy to apps\api\.env
# create DB resolveiq in PostgreSQL first
corepack pnpm --filter @apps/api db:generate
corepack pnpm --filter @apps/api db:push
corepack pnpm --filter @apps/api db:seed
corepack pnpm --filter @apps/api dev:server   # http://localhost:4000/api/v1 (docs: /api/docs)
corepack pnpm --filter @apps/web dev:app      # http://localhost:3000
```
Docker alternative: `docker compose up -d db` then same commands. Full guide: `docs/installation.md`. Troubleshooting: pnpm not found → use `corepack pnpm`; port in use → change PORT / kill node; DB auth → check pg password in DATABASE_URL.

## Demo accounts (seed)
| Email | Password | Role |
|---|---|---|
| admin@resolveiq.local | Admin@12345 | SUPER_ADMIN |
| manager@resolveiq.local | Manager@123 | MANAGER |
| agent@resolveiq.local | Agent@12345 | AGENT |
| employee@resolveiq.local | Employee@123 | EMPLOYEE |

## AI configuration
`OLLAMA_URL=http://localhost:11434`, `OLLAMA_MODEL=qwen3.5:9b` in .env. App works fully offline via validated heuristic fallback. Never expose Ollama publicly.

## Testing
```powershell
corepack pnpm --filter @apps/api test     # unit: SLA, AI schema/fallback, transitions
corepack pnpm --filter @apps/api build    # tsc
corepack pnpm --filter @apps/web build    # next build
node scripts/load-test.mjs                # measured load smoke (25 conc.)
```
Playwright spec in tests/e2e (requires browser download; not executed in the ₹0 sandbox build — see docs/IMPLEMENTATION_STATUS.md).

## API / Security / Deployment
Swagger: http://localhost:4000/api/docs · Security checklist: `docs/security.md` · Deployment: `docs/deployment.md`

## Screenshots
Run the app (above) — dashboard, incident detail (AI panel), analytics and admin pages are live routes. (No screenshot files committed.)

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
- Docker: see docs/deployment.md verification notes.
