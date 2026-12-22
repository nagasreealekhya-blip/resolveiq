# ResolveIQ — Production Readiness Report (2026-12-17)

> **Historical snapshot (2026-12-17, archived).** Current state: `docs/PROJECT_GUIDE.md`, `docs/IMPLEMENTATION_STATUS.md` and the generated `docs/quality/EVIDENCE.md`. Archived under `docs/history/`; see `docs/history/README.md`.

Classifications: **VERIFIED** = executed and observed this pass · **PARTIALLY VERIFIED** = exercised with stated limits · **NOT VERIFIED** = not run · **BLOCKED** = attempted, external blocker. "Production-ready" is **not** claimed globally; see §10.

## 1. Preserved state
**VERIFIED.** `git status` clean at pass start (@3888742); checkpoint `backup/pre-audit-2026-12-17` present; prior-pass changes intact (24 paths, untouched). Dev DB unchanged: `resolveiq_fresh` (native) — the preserved `resolveiq` DB was never written to. Migrations now: `20261216000000_init` (baseline generated from HEAD schema) + `20261217000000_add_assets_risks_indexes`.

## 2. Technical-debt reduction (code changes this pass)
**VERIFIED** (build + tests + live probes below):
- **DTO conversion:** all write endpoints now use class-validator DTOs (`apps/api/src/common/dtos.ts`) — incidents, users/roles/teams, service-requests, SLA, KB, problems, changes, notifications, assets, risks, AI, scorecard snapshot. `dto:any` handler params eliminated (remaining `any` only in internal allowlist loops/Prisma casts). Live probe: numeric priority and bad email now 400 (not 500).
- **Permission snapshot invalidation:** `JwtAuthGuard` reloads roles/permissions from DB (15s cache), rejects inactive/deleted users. Probe-verified: demoted MANAGER→EMPLOYEE loses `users:read` (403) and deactivated user gets 401, instead of stale access until token expiry.
- **Consistent errors + observability:** `AllExceptionsFilter` (`{statusCode,message,timestamp,requestId,path}`, 5xx logged with stack), `x-request-id` correlation IDs (echoed/generated, probe-verified), structured JSON request logs `{requestId,method,path,status,durationMs}` (seen in Docker logs).
- **AI client fixes:** enum-case normalization before Zod validation; chat unwraps JSON envelopes incl. array answers.

## 3. Infrastructure / Docker runtime — **VERIFIED**
Fresh project `riqverify` on alternate ports (DB 55433, API 4400, WEB 3300), volumes isolated then removed (`down -v`):
- Image build api+web OK; `db` healthy in ~5s; **fresh `prisma migrate deploy` applied both migrations OK**; seed OK (via `db:seed` in one-off container).
- API `/health` → `database:up`; web `/login` → 200; manager login 201; `/infrastructure/status` 200; dashboard shows seeded incidents (total 4).
- **Restart behaviour:** `docker compose restart api` → health OK again, login OK, seeded data persisted (pgdata volume). Logs show structured HTTP lines.
- Findings: (i) root `.env` leaks into Compose interpolation (`DATABASE_URL=localhost…`, `NODE_ENV=development`) unless overridden — production deploys must set these explicitly (documented §9); (ii) Ollama unreachable from container (`host.docker.internal` vs Ollama's localhost bind) → AI fallback active in Docker (see §5).

## 4. Security verification — **VERIFIED** (with §10 limits)
Live: `scripts/security-checks.mjs` **11/11 PASS** (unauth 401, RBAC 403, IDOR 403, transition 400, CSRF-origin 403, refresh rotation + reuse 401, wrong-password 401, SQLi probe safe). Pass-1 probe (21 checks: draft/internal leaks, approver rules, asset/risk/infra permissions) still green in substance. Pass-2 probe (28 checks): DTO 400s, snapshot invalidation, correlation IDs, error shape, full workflow + unanimous change approval + SR designated approver, KB publish/feedback, audit-trail presence, disallowed upload MIME 400. Unit 19/19, E2E 11/11 re-run green after DTO/guard changes.

## 5. Real AI integration (Ollama) — **PARTIALLY VERIFIED**
Server started (`ollama serve`), models present: `qwen2.5:3b`, `qwen3.5:9b`. Measured on this CPU:
- Direct Ollama chat (classify prompt, qwen2.5:3b): **200 in 25.2s**, semantically correct but enum case `"High"` (rejected by schema pre-fix).
- Through API with `AI_TIMEOUT_MS=60000`: `POST /ai/classify` → **201 in 19.1s, provider `ollama:qwen2.5:3b`, accepted after normalization fix**; `POST /ai/chat` → 201 in 16.5s (JSON envelope unwrapping improved after this measurement; array-answer rendering code-verified by build only).
- With the shipped `.env` timeout (5s): classify/chat use the validated heuristic fallback (~instant) — this remains the correct interactive configuration on this hardware. Summarize/recommendations/route are heuristic/KB-based by design (noted, not measured as provider calls).
- In Docker: Ollama **BLOCKED** from container reachability (host binds loopback) → fallback; remedy documented §9.

## 6. Performance / load — **VERIFIED at stated scale** (this host, dev dataset)
`node scripts/load-test-auth.mjs 100 300` (mixed incidents/analytics/KB/notifications, authenticated): **300/300 ok, 0 errors, 188.8 rps, wall 1.59s, p50 381ms, p95 1352ms, p99 1444ms.** Per-path avg: incidents 312ms, KB 313ms, notifications 420ms, **analytics/overview 906ms** (known in-memory aggregation — first optimization target if dataset grows). API RSS ~120–141MB in Docker; host CPU% not instrumented (NOT VERIFIED). DB connection count not captured (psql password prompt hung; Prisma default pool is ample here). These numbers describe this machine + tiny demo dataset, not a production capacity claim.

## 7. Reliability / backup / DR — **VERIFIED**
- Backup: `node scripts/backup-db.mjs <dir>` → 120,824-byte pg_dump custom-format archive, PASS.
- Restore: created scratch DB, `pg_restore` completed, contents verified (22 incidents, 8 users), scratch dropped. PASS.
- Health: `/api/v1/health` (public, DB ping) + `/infrastructure/status` (DB/Ollama/counts/memory/uptime) + Docker healthcheck on Postgres.

## 8. Enterprise workflow verification — **VERIFIED** (API-level, probe2)
Employee create → AI classify (fallback at 5s; live provider separately §5) → manager assign → agent comment → IN_PROGRESS → RESOLVED; SR with designated approver (non-approver 403, approver APPROVED); change with two approvers (PENDING_APPROVAL → APPROVED only after second); KB publish + feedback; scorecards/dashboard; asset/risk lifecycles (pass-1 probe); infrastructure permission matrix (manager 200, agent/employee 403). UI-level E2E (Playwright 11/11) covers login/RBAC/lifecycle/KB/admin.

## 9. Deployment notes / gotchas found
1. **Compose env leakage:** Compose auto-reads root `.env` for interpolation. In production set `DATABASE_URL`, `JWT_SECRET` (≥32 chars), `NODE_ENV=production`, `WEB_ORIGIN`, ports, and `NEXT_PUBLIC_API_URL` (build-arg) explicitly in the deployment environment; do not rely on dev `.env`. Seed demo-password guard already refuses demo passwords under `NODE_ENV=production`.
2. **Ollama in Docker:** host Ollama must bind beyond loopback (`OLLAMA_HOST=0.0.0.0 ollama serve`) for `host.docker.internal` to reach it, or run Ollama as its own compose service. Until then fallback is active (by design).
3. **Migrations:** fresh DBs → `migrate deploy` (verified). Existing push-created DBs → `db push` (additive) or baseline-resolve; do not run `migrate deploy` against a push-created DB without `migrate resolve`.
4. Rotate seed passwords after first login; change the Compose default `postgres/postgres` DB password via env.

## 10. Remaining limitations / NOT VERIFIED / BLOCKED
- Accessibility/UX audit: **NOT VERIFIED** (no a11y tooling run; UI patterns unchanged this pass).
- CPU utilisation + DB connection saturation under load: **NOT VERIFIED** (not instrumented).
- Auth rate-limit actually returning 429: **PARTIALLY** (code-reviewed; not driven to the 300/min threshold live).
- Multi-instance concerns (in-memory rate limiter + claims cache are per-process; uploads on local disk): **NOT VERIFIED** multi-instance; single-instance is the supported shape.
- Real SMTP delivery, external Ollama-in-Docker, production TLS/reverse-proxy: **NOT VERIFIED/BLOCKED** (no credentials/services here).
- Remaining debt: `docs/audit/TECHNICAL_DEBT.md` (controller/service split, analytics SQL aggregation, N+1s, unused packages, CSP). Multi-tenancy: assessed in `docs/SAAS_ASSESSMENT.md` — single-org VERIFIED suitable; multi-org NOT suitable until that proposal is implemented.
- Git: **not committed** (24+ paths pending review, per instructions).

## 11. Recommended next improvements (priority order)
1. Set explicit production env per §9 + reverse-proxy TLS; add `OLLAMA_HOST` fix or Ollama compose service.
2. SQL-aggregate `/analytics/overview` (measured slowest path) when dataset grows beyond demo scale.
3. E2E specs for assets/risks/infrastructure/ai-risk pages; a11y pass (axe) on the app shell.
4. CSP policy + shared-store rate limiting if scaling beyond one instance.
5. Multi-tenancy phase per `docs/SAAS_ASSESSMENT.md` before any second-organization onboarding.
6. Review diff → commit → tag a release; capture refreshed screenshots (login/dashboard/incidents/analytics/admin/KB + new pages).
