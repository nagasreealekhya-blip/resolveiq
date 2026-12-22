# ResolveIQ — Final Project Report (Audit + Development pass, 2026-12-17)

> **Historical snapshot (2026-12-17, archived).** Counts and statements below describe that pass only. Current state: `docs/PROJECT_GUIDE.md`, `docs/IMPLEMENTATION_STATUS.md` and the generated `docs/quality/EVIDENCE.md`. Archived under `docs/history/`; see `docs/history/README.md`.

Scope note: this report covers the 2026-12-17 audit-and-improve pass over the existing repository (which already contained a complete 20-phase implementation). It does **not** claim the whole product was rebuilt; verified pre-existing behaviour was preserved. Anything marked "not verified" was not re-run in this pass.

## 1. Original architecture (as found)
pnpm monorepo: NestJS API (`apps/api`, monolith module files + global common services), Next.js 14 web (`apps/web`, react-query, cookie auth), Prisma 5.22 + PostgreSQL (30 models pre-pass), Ollama-optional AI with heuristic fallback, Docker Compose (db/api/web), GitHub Actions CI, Playwright E2E (11 tests), probe scripts. **Assumptions in the task prompt that did not hold:** no `packages/resolveiq-sdk` (only unused `packages/shared|config`), no Organization/Department/Asset/Risk/Infrastructure models, no pre-existing `infrastructure:read` permission, no `Risk.inherentScore/riskLevel` fields, and no uncommitted Milestone-1 work (`git status` clean @3888742 on `main`; checkpoint branch `backup/pre-audit-2026-12-17` created before edits). Full detail: `docs/audit/PROJECT_AUDIT.md`, `docs/audit/ARCHITECTURE_REVIEW.md`.

## 2. Problems discovered & fixed (code changed, tests below)
Security/correctness (P1): KB draft leak (list+get+feedback); internal-comment leak to reporters (API scrub + frontend role filter replacing an `||true` filter); service-request designated-approver bypass and requester PATCH self-escalation + blanket agent read; change-approval instant-APPROVED bypass (now unanimous designated approvers, any reject rejects); AI endpoint IDOR (classify/recommendations/summarize/chat/similar/predictions/feedback incident-access checks); known default password on admin user-create (now required, min 8) + users mass-assignment allowlist + unknown-role rejection; mass-assignment allowlists (Problems, Changes, SLA policies, Categories, Priorities, KB categories); incident validation (400s instead of 500s for missing fields/bad enums/bad FK ids/bad sort); categories/priorities list permissions + create privilege-creep fix; forgot-password DTO (no dummy password needed); refresh-token reuse now revokes the whole token family, writes audit, and records `replacedById`.

## 3. New features implemented
- **Assets** (`Asset` model + `/assets` CRUD + `/assets` UI): type/status/serial/location/assignee/team/purchase/warranty; permissions `assets:read|manage`.
- **Risks** (`Risk` model + `/risks` CRUD + `/risks` UI): likelihood×impact, server-computed `inherentScore`/`riskLevel` and residual equivalents; permissions `risks:read|manage`.
- **Infrastructure monitoring** (`GET /infrastructure/status`, `infrastructure:read` MANAGER/SUPER_ADMIN only + `/infrastructure` UI, 30s auto-refresh): DB/Ollama probes, AI-fallback state, uptime/memory, operational counts incl. expiring warranties.
- **AI predictive risk** (`GET /ai/risk` + `/ai-risk` UI): deterministic, explainable ranking (labelled as such — not ML).
- DB: indexes on Incident(teamId/categoryId/[deletedAt,status]) + Asset/Risk indexes; first Prisma migration `20261217000000_add_assets_risks_indexes` generated from a verified additive-only diff (CREATE TABLE/INDEX + FK adds, no DROP/ALTER of existing columns), applied to the `resolveiq_fresh` dev DB via `db push`; the pre-existing `resolveiq` DB was not touched. Seed updated with new permission codes (idempotent upserts) and re-run successfully.

## 4. AI improvements
`ai/route` now maps category→team by keyword (returns null + reason instead of arbitrary first team); KB recommendations match top-2 keywords; chat unwraps JSON envelopes; all incident-scoped AI endpoints enforce incident access. Unchanged by design (measured earlier): Ollama generation is slow on this CPU (~1.8 tok/s), so the Zod-validated heuristic fallback remains the verified interactive path; provider abstraction beyond Ollama was not added (no second provider configured).

## 5. Verification results (all executed 2026-12-17 on this host)
| Check | Command | Result |
|---|---|---|
| Prisma schema | `prisma validate` | OK |
| API unit tests | `pnpm --filter @apps/api test` | **19/19 pass** (13 pre-existing + 6 new risk-scoring tests in `domain.spec.ts`) |
| API build | `pnpm --filter @apps/api build` | OK |
| Web build | `pnpm --filter @apps/web build` | OK (incl. new /assets /risks /infrastructure /ai-risk routes) |
| Live security script | `node scripts/security-checks.mjs` | **11/11 PASS** |
| Live smoke | `node scripts/smoke.mjs` | PASS (AI classify via fallback, dashboard, scorecards) |
| New-fix probe (21 checks: draft/internal-note leaks, validation 400s, no-default-password, asset/risk/infra permissions + scoring, ai/risk, forgot DTO, AI IDOR) | temp script vs running API | **21/21 PASS** |
| Playwright E2E | `pnpm --filter @apps/web exec playwright test` | **11/11 PASS** |
| Docker | `docker compose config` | Valid (exit 0). Full compose up/build was verified in the prior pass (IMPLEMENTATION_STATUS 2026-12-16) and **not** re-run in this pass. |
| Performance | — | Not re-measured this pass; prior measured numbers stand in IMPLEMENTATION_STATUS (health ~200rps smoke; authenticated load at 25/50/100 concurrency, 0 errors). No new performance claims made. |

Note on exit codes: several PowerShell invocations report exit 1 due to stderr redirection artefacts while Jest/Nest output shows PASS; results above are from the test output itself.

## 6. Remaining limitations / partial work (honest list)
- Technical debt register: `docs/audit/TECHNICAL_DEBT.md` (DTO-per-endpoint refactor, controller/service split, analytics in-memory aggregation, N+1s in team workload/scorecards, unused packages, OR-permission footgun, token-snapshot lag ≤15m, in-memory rate limiter, migration baselining for older DBs).
- No Organization/multi-tenancy (single-tenant; Team = department-equivalent) — deliberate, documented.
- No E2E specs yet for the four new pages; relation fields in CrudPage are raw UUID inputs (existing pattern).
- Ollama was down during live probes (`ollama:"down"`, fallback active) — live-generation path not re-verified this pass.
- Probe-created records (PROBE incidents/asset/risk/draft, one registered probe user) remain in the dev DB; harmless demo data, deletable manually.

## 7. Files created / modified
Created: `apps/api/src/domain/domain.module.ts`, `apps/api/src/domain/domain.spec.ts`, `apps/web/app/(app)/assets/page.tsx`, `.../risks/page.tsx`, `.../infrastructure/page.tsx`, `.../ai-risk/page.tsx`, `prisma/migrations/20261217000000_add_assets_risks_indexes/migration.sql`, `prisma/migrations/migration_lock.toml`, `docs/audit/{PROJECT_AUDIT,ARCHITECTURE_REVIEW,SECURITY_AUDIT,TECHNICAL_DEBT}.md`, `docs/FINAL_PROJECT_REPORT.md`.
Modified: `prisma/schema.prisma`, `prisma/seed.ts`, `apps/api/src/app.module.ts`, `auth/auth.module.ts`, `users/users.module.ts`, `incidents/incidents.module.ts`, `ops/ops.module.ts`, `misc/misc.module.ts`, `ai/ai.module.ts`, `common/ai.service.ts`, `apps/web/components/Sidebar.tsx`, `apps/web/components/IncidentDetail.tsx`, `apps/web/app/(app)/admin/users/page.tsx`, `docs/api-documentation.md`, `docs/IMPLEMENTATION_STATUS.md`.

## 8. Run / test commands
- Dev (from root): `corepack pnpm db:push` (existing DBs) or `pnpm db:migrate` (fresh DBs), `corepack pnpm db:seed`, `corepack pnpm dev` (API), `corepack pnpm dev:web`.
- Tests: `corepack pnpm --filter @apps/api test`; `corepack pnpm --filter @apps/web exec playwright test --config ../../playwright.config.ts` (needs web+api running); `node scripts/security-checks.mjs`; `node scripts/smoke.mjs` (needs API running).
- Builds: `corepack pnpm --filter @apps/api build`; `corepack pnpm --filter @apps/web build`.

## 9. Acceptance checklist (this pass)
Audited whole repo ✓ · Critical/high findings fixed ✓ · Backend modules work (build+tests+live probes) ✓ · Frontend works (build+E2E) ✓ · DB relations for new models ✓ (additive migration applied) · Auth/authz incl. new permissions ✓ probe-verified · AI fallback ✓ live-verified; AI predictive risk ✓ · Security regression ✓ 11/11 + 21/21 · Docker config ✓ (full stack not re-run this pass) · Docs ✓ (audit set + this report + API docs) · No placeholder features added ✓ · Production readiness: **not claimed beyond the verified items above** — see limitations.
