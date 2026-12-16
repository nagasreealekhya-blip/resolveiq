# ResolveIQ — Portfolio Project Description (honest, verified)

**Live repo:** https://github.com/nagasreealekhya-blip/resolveiq
**One-liner:** AI-powered IT Service Management (ITSM) platform — incidents, service requests, SLA, knowledge base, problems/changes, notifications, analytics — built full-stack with a local-LLM integration that gracefully falls back to a validated heuristic engine.

## What it is
ResolveIQ is a monorepo web application for IT support operations. Employees report incidents and service requests; agents work a queue with status workflows, comments/internal notes and attachments; managers see dashboards, approvals and team performance; admins manage users, roles/permissions, teams, categories, SLA policies and audit logs. An AI layer classifies incidents, suggests troubleshooting steps, summarizes, finds similar tickets and recommends routing — with every AI prediction stored, confidence-scored, and explicitly accept/reject-able by a human. AI never executes privileged operations.

## Tech stack (pinned, stable, ₹0 budget)
- **Frontend:** Next.js 14.2 (App Router), React 18, TypeScript, Tailwind CSS, TanStack Query, Recharts, Lucide icons, dark/light themes — 39 routes.
- **Backend:** NestJS 10 (TypeScript), REST under `/api/v1`, Swagger/OpenAPI at `/api/docs`, class-validator DTOs, custom JWT/permission guards.
- **Database:** PostgreSQL 16 via Prisma 5.22 — 34 models (User/Role/Permission joins, Team, Incident + comments/attachments/history, ServiceRequest + approvals, SLAPolicy/SLAEvent/Holiday, KnowledgeArticle/Feedback, AI prediction/recommendation/conversation, Notification/Preference, Problem, ChangeRequest/Approval, ServiceScorecard, AuditLog, RefreshToken, LoginHistory, PasswordResetToken), migrations via `db push`/`migrate`, idempotent seed.
- **AI:** Ollama provider abstraction (`OLLAMA_URL`, `OLLAMA_MODEL`); tested models on this 16 GB machine: `qwen3.5:9b` (present) and `qwen2.5:3b` (pulled for benchmarking). Zod-schema-validated JSON output; deterministic heuristic fallback when the LLM is unavailable/slow/invalid.
- **Infra/tooling:** pnpm workspaces, Dockerfiles + docker-compose (Postgres/Redis), GitHub Actions CI, Playwright E2E, Jest unit tests.

## Implemented features (all server-enforced, real DB data — no mock dashboards)
Auth (register/login/logout, httpOnly cookies, 15-min JWT + rotating hashed refresh tokens, forgot/reset with hashed single-use tokens, profile, change password, sessions, login history); RBAC for SUPER_ADMIN / MANAGER / AGENT / EMPLOYEE with permission guards and resource-level (IDOR) checks; user & team management; full incident lifecycle with controlled status transitions (OPEN→ASSIGNED→IN_PROGRESS→PENDING→RESOLVED→CLOSED/REOPENED), assignment, escalation, comments/internal notes, authorized file upload/download, history timeline, related incidents, search/filter/sort/pagination; service requests with approval workflow; SLA policies with response/resolution deadlines, business-hours (Mon–Fri 09:00–18:00 server TZ) **and holiday-calendar** skipping, a 60-second breach-detection scheduler, compliance reporting; knowledge base (publish lifecycle, categories/tags, helpful/unhelpful feedback, PostgreSQL full-text search endpoint); problem management (root cause, workarounds, incident linking); change management (risk, implementation/rollback plans, approvals); in-app notifications + preferences (+ optional SMTP email adapter); real-data dashboard & analytics (trends, priority/category/status distributions, workload, SLA compliance, avg response/resolution — definitions documented in the API); technician/team scorecards with persisted snapshots; audit logging.

## AI — honest measured behavior
The provider abstraction, prompts, Zod validation, token/context limits (`num_predict=150`, `num_ctx=1024`), timeout + cancellation, and fallback are implemented. **Measured on this hardware:** Ollama responds to model listing in ~3s; warm tiny replies ~12s; full classification >60s at ~1.8 tokens/s CPU, and larger-model output can be schema-invalid (correctly rejected by Zod). Therefore on this machine the **heuristic fallback is the effective classifier** (keyword/category/priority rules with confidence + explanation, exercised end-to-end in the smoke test). Live generation is expected to work on faster hardware with the same code path (`AI_TIMEOUT_MS` configurable) — this claim is explicitly **not** made for this machine.

## Security (implemented + regression-tested)
bcrypt password hashing; httpOnly SameSite cookies; refresh-token rotation with hashed storage and reuse rejection; server-side RBAC (frontend hiding is UX only); IDOR checks on incidents/requests/notifications; CSRF defense-in-depth (cross-origin mutating cookie requests → 403); helmet headers; CORS locked to `WEB_ORIGIN`; auth rate limiting; upload mime+extension allow-list, 10 MB cap, random stored filenames outside public directories, authorized downloads; parameterized full-text query; production `JWT_SECRET ≥ 32` enforced at startup; audit logs for logins/failures and administrative actions; secrets only via `.env` (gitignored; history-wide scan clean). Email adapter: nodemailer SMTP with templates and 3-attempt retry — **verified over real SMTP protocol against a local sink; external mailbox delivery not tested** (no provider credentials in this environment).

## Verified results (executed on the dev machine, 2026-12-16)
- Unit tests (SLA business-hours/holidays/weekends, AI schema+fallback, email templates, transitions): **13/13 pass**.
- Playwright E2E (Chromium): **11/11 pass** — all four role logins, employee blocked from admin UI, admin user management, incident create + comment lifecycle, agent queue, manager approvals, KB search + helpful vote, unauthenticated redirect. (Testing found and fixed a label-association a11y bug and an agent/employee dashboard RBAC flaw.)
- Security regression script: **11/11 pass** (401/403/400/IDOR/CSRF/refresh-reuse/SQLi-probe cases above).
- Integration smoke (login → create → assign → status → internal comment → AI classify → KB → analytics → scorecards): **PASS**.
- Production builds: API `tsc` ✅, web `next build` ✅ (39 routes), ESLint clean.
- Load (authenticated mixed endpoints incidents/analytics/KB/notifications, 300 requests at each level): **25 concurrency — 0 errors, ~91 rps, p95 667ms; 50 — 0 errors, ~114 rps, p95 1025ms; 100 — 0 errors, ~111 rps, p50 558ms, p95 2257ms, p99 2319ms.** Bottleneck is the analytics overview; optimized during testing (groupBy aggregates + slim list payload; analytics avg @100 improved 2091ms → 1504ms). These are measured smoke results on one laptop-class machine, not a capacity guarantee.

## Known limitations (documented, not hidden)
- **Docker:** not container-verified — this host lacks WSL2 (`wsl --status` confirms); requires admin install + reboot. Compose/Dockerfiles are committed.
- **External email:** protocol-verified locally only.
- **Live LLM generation:** too slow at interactive latency on this CPU (see AI section).
- **SLA:** holidays come from the `Holiday` table for the configured region; timezone = server TZ (set `TZ` env).
- Demo seed passwords are development-only and must be rotated for any shared deployment.

## Run it (Windows, ₹0)
```powershell
cd <repo> ; corepack pnpm install
copy .env.example .env   # DATABASE_URL -> postgresql://postgres:<password>@localhost:5432/resolveiq_fresh ; strong JWT_SECRET ; copy to apps\api\.env
corepack pnpm --filter @apps/api db:generate ; corepack pnpm --filter @apps/api db:push ; corepack pnpm --filter @apps/api db:seed
corepack pnpm --filter @apps/api dev:server   # http://localhost:4000/api/v1  (Swagger: /api/docs)
corepack pnpm --filter @apps/web dev:app      # http://localhost:3000
```
Demo (dev only): `admin@resolveiq.local/Admin@12345` (SUPER_ADMIN), `manager@…/Manager@123`, `agent@…/Agent@12345`, `employee@…/Employee@123`.

## Interview talking points
Architecture (monorepo, Nest feature modules, Prisma relations/indexes, cookie-JWT + rotating refresh); RBAC design (permission guard semantics, IDOR scoping, employee-scoped dashboard); SLA engine (business-minutes algorithm skipping nights/weekends/holidays, breach scheduler); AI integration honesty (provider abstraction, Zod validation, why a heuristic fallback is a legitimate production pattern when local inference is ~2 tok/s, measured latency); security regression testing; performance testing methodology and the analytics bottleneck/optimization; what failed during testing (a11y labels, dashboard RBAC, Docker/WSL2) and how it was diagnosed.
