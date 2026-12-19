# ResolveIQ — Architecture Review (2026-12-17)

> **Historical snapshot.** This report describes an earlier pass; its counts and claims may be outdated. Current state: `docs/PROJECT_GUIDE.md` and `docs/IMPLEMENTATION_STATUS.md`.

## Shape
pnpm monorepo. `apps/api` (NestJS): AppModule wires Common (global Prisma/Audit/Notification/AI/Email/SLA scheduler), Auth, Users (users/roles/permissions/teams), Incidents (incidents/categories/priorities), Ops (service-requests/SLA/KB), AI, Misc (problems/changes/notifications/audit-logs), Analytics (overview/performance/scorecards/dashboard), Domain (assets/risks/infrastructure — added 2026-12-17). Global guards: JwtAuthGuard then PermissionsGuard (`@Permissions` OR-semantics, SUPER_ADMIN bypass via roles or `*`). Global prefix `api/v1`, ValidationPipe whitelist+transform, Swagger at `/api/docs`, health at `/api/v1/health` (public).
`apps/web` (Next 14 app router): `(app)` shell with Sidebar role-gated nav, react-query data layer over `lib/api.ts` (cookie credentials), config-driven `CrudPage` for admin/simple entities, bespoke pages for dashboard/incidents/KB/scorecards/analytics/infrastructure/ai-risk. API URL from `NEXT_PUBLIC_API_URL` (build-baked in Docker).
`packages/shared`, `packages/config`: present but **not imported by either app** — no `resolveiq-sdk` exists. Treat as dead scaffolding or future SDK home; do not build on them implicitly.
Database: PostgreSQL via Prisma 5.22, single schema file `prisma/schema.prisma` (32 models after 2026-12-17: +Asset, +Risk). No tenant/org column — **single-tenant deployment**; `Team` is the department-equivalent. Multi-tenancy would be a breaking schema/API change and is out of scope until a second tenant exists.

## Strengths
- Server-side authorization on every sensitive endpoint (after 2026-12-17 fixes); no frontend-only trust.
- Uniform pagination helper `{data, meta}` on list endpoints that routinely return user-generated rows; small reference lists (roles/categories/priorities) intentionally return arrays and the web client handles both (`CrudPage` normalises).
- Stateless JWT access (15m) + DB-hashed rotating refresh tokens; SLA scheduler + notification/email/audit cross-cutting services are genuinely reused.
- AI is provider-optional: Ollama when reachable, Zod-validated deterministic heuristic otherwise; predictions persisted with accept/reject; nothing privileged auto-executes.

## Weaknesses / debt (see TECHNICAL_DEBT.md)
- Controllers hold business logic in monolith files (no service/repository split per feature); `dto:any` remains in several handlers now constrained by explicit allowlists — a DTO-per-endpoint refactor is the correct long-term move.
- Permission model: OR-semantics in `@Permissions(a,b)` is easy to misread as AND (this caused the SR/Category privilege-creep findings). Guard logs/audits would help.
- Token claims are a 15-minute permission snapshot: demotion/deactivation takes effect on refresh/expiry, not instantly (bounded, documented in SECURITY_AUDIT.md).
- Analytics overview loads the ranged incident set into memory for averages/trends; fine at ~100 users, first thing to SQL-aggregate if data grows.
- No migration history before 2026-12-17 (db push workflow); fresh installs can use `migrate deploy`, existing DBs use `db push` (additive). CI still uses push+seed.
- Upload storage path logic has a dead `dir` variable (uploadRoot is what's used).

## Decisions recorded
- Preserve stack (Nest/Next/Prisma/Ollama-optional) — no framework swaps were warranted.
- Assets/Risks implemented as additive models + permission codes (`assets:*`, `risks:*`, `infrastructure:read`) seeded idempotently; Risk scores computed server-side only (client-sent inherentScore/riskLevel ignored).
- Infrastructure status is a real probe (DB ping, Ollama tags, counts) behind `infrastructure:read` (MANAGER/SUPER_ADMIN), not a mock dashboard.
- No Redis/queue added: in-process SLA scheduler + DB notifications are sufficient at target scale; compose keeps redis as an unused optional profile.
