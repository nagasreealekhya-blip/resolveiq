# ResolveIQ — Agent Instructions

## Project
AI-Powered IT Service Management & Incident Resolution Platform. Monorepo: Next.js web (`apps/web`), NestJS API (`apps/api`), Prisma + PostgreSQL, Ollama (optional, graceful fallback).

## Rules
- Never hardcode secrets; use `.env` (see `.env.example`). Strong `JWT_SECRET` required in production.
- Auth: httpOnly cookies (`access_token`, `refresh_token` with rotation + hashing at rest). Passwords: bcrypt.
- Authorization enforced server-side via `PermissionsGuard` + `@RequirePermissions(...)`. Never trust frontend-only checks.
- All list endpoints paginate (`page`, `limit`, response `{data, meta}`). Validate DTOs with class-validator.
- Audit sensitive actions via `AuditService` (login, role/permission/user changes, assignments, status changes).
- AI output validated with Zod-equivalent schema checks; store predictions separately; never auto-execute privileged ops; app must work when Ollama offline (heuristic fallback).
- File uploads: validate type/size, random stored names, storage outside public dirs, authorization on download.
- Run tests after each phase; record results in `docs/IMPLEMENTATION_STATUS.md`. Do not claim unexecuted tests pass.
- DB: `pnpm db:migrate`, `pnpm db:seed` (from root, uses corepack pnpm on Windows if pnpm shim unavailable).

## Status
See `docs/IMPLEMENTATION_STATUS.md` and `docs/DECISIONS.md`. Resume from first incomplete phase there.
