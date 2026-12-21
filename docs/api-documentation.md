# API

Base path `/api/v1`. Interactive reference: **Swagger at `/api/docs`**. Machine-readable and
CI-drift-checked: **`docs/openapi.json`** (104 paths / 148 operations, regenerated with `node scripts/gen-openapi.mjs`).

Every operation declares its success response schema (148/148: 145 JSON, plus `text/plain` for
`/metrics`, `text/event-stream` for `/notifications/stream` and `*/*` binary for attachment
downloads) and a shared `default` `ErrorResponse`. The component schemas and per-`operationId`
mapping live in `apps/api/src/openapi-schemas.ts`; OpenAPI generation fails if a route has no
mapped schema or a mapping is stale. `scripts/api-contract.mjs` validates live responses against
these schemas at runtime.

## Conventions
- **Auth:** `POST /auth/login` sets httpOnly cookies (`access_token`, and `refresh_token` scoped to
  `/api/v1/auth`). Non-browser clients may send `Authorization: Bearer <access token>`.
  `POST /auth/refresh` rotates the refresh token; reuse revokes the whole family.
- **CSRF:** mutating requests authenticated by cookie are rejected (403) when the `Origin` header is
  cross-origin. `SameSite=Lax` is the primary control.
- **Errors:** consistent shape `{statusCode, message, timestamp, requestId, path}`. `requestId` is
  echoed from `x-request-id` (or generated) and, when tracing is on, responses also carry `x-trace-id`.
- **Lists:** `{data, meta:{total,page,limit,totalPages}}`. Query: `page` (default 1), `limit`
  (default 20, max 100), plus per-endpoint `search`/filters/sort.
- **Validation:** global `ValidationPipe` with `forbidNonWhitelisted` — unknown properties → 400.
- **Concurrency:** aggregate PATCHes can return **409** when the record changed since it was read.
- **Idempotency:** `Idempotency-Key` header on service-request/change create and approve; a replay
  returns the original response, a different payload with the same key → 409.
- **Rate limiting:** `/auth/*` is limited per IP (429) and per account after repeated failures.
- **Probes/metrics:** `GET /health`, `/health/live`, `/health/ready` (503 when the DB is down);
  `GET /metrics` (Prometheus, token-gated in production).

## Versioning and deprecation policy
The API is versioned in the URL (`/api/v1`). Within v1:
- **Compatible (no notice):** adding endpoints, optional request fields, response fields, or new
  enum values the client is expected to ignore; changing error messages.
- **Deprecation (at least one minor release of notice):** removing or renaming a field/endpoint,
  changing a default, tightening validation. Deprecated items are marked in Swagger with
  `@deprecated` and announced in `docs/RELEASE_NOTES.md`; both the old and new behaviour remain
  available during the window.
- **Breaking:** only in a new major version (`/api/v2`), with the previous version served in
  parallel for one release cycle.
- Clients must tolerate unknown response fields. The web client's usage is checked against the
  OpenAPI artifact on every CI run (`scripts/web-contract.mjs`), so an accidental removal is caught
  before release rather than by a user.
- **Automated compatibility gate:** `node scripts/api-compat.mjs --base <git-ref>` resolves local
  `$ref`s in both documents and classifies changes (endpoints, parameters, request bodies, response
  statuses/media types/schemas, nested fields, types, nullability, enums, constraints, security).
  Removing operations/response fields/statuses or narrowing request input is breaking and fails
  unless `info.version` moves to a new major; deprecating an operation is compatible and reported
  as a warning. CI runs it after the OpenAPI drift check against `origin/<base>` on pull requests
  and `HEAD~1` on pushes. Unit tests: `scripts/lib/api-compat.test.mjs` (14 tests, recursive
  `$ref` cycles included).

## Endpoint groups
| Group | Highlights |
|---|---|
| Auth & sessions | register, login (+MFA challenge), logout, refresh, me, sessions, forgot/reset/change password, step-up |
| MFA | status, enroll, activate, disable, recovery-codes/regenerate |
| Users, roles, teams | users CRUD (+MFA reset), roles CRUD + permissions, permissions, teams CRUD + members/workload |
| Incidents | CRUD, assign, status transitions, comments, history, escalate, related, attachments upload/download |
| Service requests & catalog | requests CRUD + approve, catalog items (admin CRUD) |
| SLA | policies CRUD, breaches, compliance, holidays CRUD, recalculate |
| Knowledge base | articles CRUD/publish, categories, feedback, full-text search |
| Problems & changes | problems CRUD; changes CRUD + approve |
| Assets, risks, infrastructure | assets CRUD, risks CRUD (server-computed scores), infrastructure/status |
| AI | classify, recommendations, summarize, chat, similar, route, trends, risk, predictions + feedback, health |
| Notifications | list, unread-count, mark read/read-all, preferences |
| Analytics & admin | analytics/overview, analytics/performance, dashboard, service-scorecards (+snapshot), audit-logs, settings |

## Domain notes (2026-12-17)
Permissions are seeded in `prisma/seed.ts`; re-run `pnpm db:seed` on existing DBs.
- Assets: `GET/POST /assets`, `GET/PATCH/DELETE /assets/:id` — `assets:read` (AGENT/MANAGER/SUPER_ADMIN), `assets:manage` (MANAGER/SUPER_ADMIN). Paginated; search matches name/serialNumber/description; status ∈ IN_USE|IN_STOCK|IN_REPAIR|RETIRED|LOST.
- Risks: `GET/POST /risks`, `GET/PATCH/DELETE /risks/:id` — `risks:read` (AGENT/MANAGER), `risks:manage` (MANAGER). Server computes `inherentScore = likelihood × impactScore` (1–5 each) and `riskLevel` (≥15 CRITICAL, ≥10 HIGH, ≥5 MEDIUM, else LOW); residual score/level likewise when residual likelihood/impact supplied. Client-sent score fields are ignored.
- Infrastructure: `GET /infrastructure/status` — `infrastructure:read` (MANAGER/SUPER_ADMIN only; AGENT/EMPLOYEE get 403). Returns DB/Ollama health, fallback state, uptime/memory, operational counts. UI: `/infrastructure` (auto-refresh 30s).
- AI predictive risk: `GET /ai/risk` — `ai:use`. Deterministic explainable ranking of open incidents (priority, SLA overdue/due-soon, reopens, unassigned, age). Employees see only their own reported incidents. UI: `/ai-risk`.

Security behaviour changes (2026-12-17): KB drafts staff-only; internal comments hidden from non-staff; SR/change approvals require the designated pending approver; AI incident-scoped endpoints enforce incident access; admin user-create requires an explicit password (no default); refresh-token reuse revokes all sessions.

2026-12-18: analytics aggregates (overview, performance, scorecards, snapshots) apply the same visibility rule as the incident list (employee own; agent own/team/untriaged; manager/admin all). AI free-text calls no longer probe an arbitrary incident when no `incidentId` is supplied.
