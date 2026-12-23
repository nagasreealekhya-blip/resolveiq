# Decisions
Architecture decisions live in `docs/adr/` (0001-0017). This file is the running list of tactical choices that do not need an ADR.

- pnpm 9.0.0 via `corepack pnpm` (global shim enable needs admin on this machine).
- Prisma 5.22 + Next 15.5 + React 19 + Nest 11 pinned versions compatible with Node 22/24 (verified by install/build/test; Next was upgraded from 14.2 for the 2026-12 security advisories; Nest 10 → 11 on 2026-12-18 cleared the `@nestjs/core` + `file-type` moderates, audit now 1 dev-only moderate).
- API uses httpOnly cookie JWT (15m) + rotating refresh token stored hashed (SHA-256) in DB.
- SUPER_ADMIN bypass in PermissionsGuard; all other roles permission-checked server-side.
- AI: Ollama (`OLLAMA_URL`, model qwen2.5:3b/qwen3.5:9b) with `AI_TIMEOUT_MS` env timeout (5s interactive default in Docker; 15s in `.env.example`), Zod-validated JSON; deterministic heuristic fallback so app works offline. Predictions stored, accept/reject workflow; no privileged automation.
- Attachments stored under `apps/api/storage/uploads` (outside Next public/), random filenames, mime allow-list, 10MB, authorized download.
- KB full-text: PostgreSQL `to_tsvector` raw query endpoint with contains-search fallback (works without extra migration).
- SLA business hours: Mon–Fri 09:00–18:00 server TZ (set TZ env); `Holiday` model + `/sla/holidays` CRUD added 2026-12-16 — business-hours calc skips weekends and configured holidays (region via `SLA_REGION`).
- Scorecards show raw metrics + workload to avoid unfair normalization claims.
- PostgreSQL local instance (service postgresql-x64-16) used; Docker compose provided for reproducibility.

- 2026-12-17 audit pass: single-tenant (Team = department-equivalent; no Organization model until a second tenant exists).
- 2026-12-17: Risk scores computed server-side only (inherent = likelihood x impact, 1-5; bands >=15 CRITICAL, >=10 HIGH, >=5 MEDIUM).
- 2026-12-17: designated-approver rule for service requests/changes (SUPER_ADMIN excepted); internal comments staff-only at API layer.
- 2026-12-17: migrations introduced additively; existing push-created DBs continue with db push, fresh DBs may use migrate deploy (see `docs/history/FINAL_PROJECT_REPORT.md`).


- 2026-12-17: JwtAuthGuard reloads roles/permissions from DB (15s cache) instead of trusting JWT snapshot; inactive/deleted rejected. Demotion lag bounded to ~15s.
- 2026-12-17: baseline migration added (20261216000000_init); fresh DBs use migrate deploy (verified in Docker), push-created DBs use db push / migrate resolve.
- 2026-12-17: x-request-id correlation + structured HTTP request logs + AllExceptionsFilter consistent error shape.
- 2026-12-17: AI_TIMEOUT_MS=5000 retained for interactive paths on slow CPUs (measured live classify 19-25s); fallback is primary interactive mode, provider accepted when timeout raised + enum normalization.
- 2026-12-17: multi-tenancy deferred — single-org only until SAAS_ASSESSMENT proposal is implemented (no tenant schema changes made).
- 2026-12-18: every list endpoint returns the `{data, meta}` envelope (reference-data lists paginate too; web dropdowns request `?limit=100`). DTOs carry UUID/date/length/range constraints and the global ValidationPipe forbids non-whitelisted properties. OpenAPI artifact (`docs/openapi.json`) is generated from `dist` and drift-checked in CI.
- 2026-12-21: workflow automation writes incidents through the same version guard + transactional history as the interactive path, and rule edits are version-guarded (409 on a concurrent edit).
- 2026-12-21: no learned classifier is shipped. Naive Bayes / TF-IDF centroid were trained on the dev half of the 304-case set and selected by 5-fold CV inside dev; the best candidate scored 58.6% CV and 66.1% on the held-out test half vs the heuristic's 73.7%. The heuristic remains the production default; the experiment is reproducible via `ai:eval`.
- 2026-12-21: notification push uses Server-Sent Events (`GET /notifications/stream`) with a per-user fan-out. Local delivery is immediate; when `REDIS_URL` is set a Redis pub/sub bridge (`resolveiq:notifications`) forwards events to subscribers on other API instances, tagging each message with its origin so the publishing instance does not deliver twice. Without Redis (or if it is unavailable) delivery is process-local and the bounded web polling fallback covers the rest; rows remain the source of truth. Push never fires from inside a caller transaction.
- 2026-12-21: every OpenAPI operation declares its response schema through a central explicit `operationId` mapping (`apps/api/src/openapi-schemas.ts`, applied in `openapi.ts`) rather than per-controller Swagger decorators; generation fails on unmapped routes, stale mappings or component collisions. Response components are also validated at runtime by the dependency-free subset validator in `scripts/lib/schema-validate.mjs` (wired into `api-contract.mjs` and CI). Non-JSON responses are typed by media type (`text/plain` metrics, `text/event-stream` SSE, `*/*` binary download) and every operation also declares the shared `ErrorResponse` default.
- 2026-12-21: API responses never carry credential fields. User relations use explicit safe selects (`publicUserSelect`) and a global `SanitizeResponseInterceptor` strips `passwordHash`/MFA secret/token-hash keys as defense-in-depth; verified by unit tests and a live response probe.
- 2026-12-21: backward compatibility is enforced automatically against the committed OpenAPI contract: `scripts/api-compat.mjs` classifies changes vs a base git ref and fails on breaking changes unless `info.version` bumps to a new major; deprecating an operation is compatible and warns. The classifier resolves local `$ref`s with a cycle guard and lives in `scripts/lib/api-compat.mjs` with unit tests.
- 2026-12-21: secret scanning is a repeatable CI gate (`scripts/secret-scan.mjs`) over Git-tracked plus non-ignored untracked working-tree files with eight high-confidence token rules (private keys, AWS, GitHub, Slack, Google, Stripe, OpenAI, npm) and an inline `secret-scan:allow` marker for documentation examples. Ignored files (e.g. a local `.env`) and full git history are out of scope; findings are redacted and binary/>2MB files are skipped and counted.
- 2026-12-22: web domain screens live in `apps/web/modules/<domain>/` with a public `index.ts`; Next route files are thin wrappers. Cross-app vocabulary (workflow triggers/conditions/actions, statuses, priorities, roles, envelopes) lives in `packages/shared` and every export must be consumed by both apps (`scripts/shared-consumers.mjs`). `scripts/boundary-check.mjs` rejects web import cycles and cross-module imports that bypass a public index. Pilot migrations: categories and workflows; remaining admin forms in `docs/plans/ADMIN_FORMS.md` (ADR 0011).

