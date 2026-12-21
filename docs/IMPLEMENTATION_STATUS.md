# Implementation Status
Updated: 2026-12-17 — audit+development pass (docs/FINAL_PROJECT_REPORT.md) followed by production-readiness pass (docs/PRODUCTION_READINESS_REPORT.md): DTO conversion, DB-reloaded permission claims, correlation IDs/structured logs/error filter, baseline migration, Docker fresh-stack + Ollama live + load@100 + backup/restore verification. Prior 2026-12-16 status: all 20 phases complete; Phase 20 verification, hardening round and Docker compose stack verification recorded below and in README.

| Phase | Area | Status |
1 Environment inspection | Done — Node 24.18, npm 11.16, PG16 running, Ollama qwen3.5:9b present, Docker daemon off, pnpm via corepack (9.0.0 pinned)
2 Monorepo | Done — pnpm workspaces apps/web, apps/api, packages/shared (`packages/config` empty stub removed 2026-12-18, 10/10 program Phase 0)
3 Database | Done — prisma/schema.prisma (30+ models), seed.ts; migration applied via db push/migrate (verified at runtime)
4 Auth | Done — register/login/logout/refresh rotation/forgot/reset/profile/change-pw/sessions, httpOnly cookies, bcrypt
5 Users/teams/permissions | Done
6 Incidents | Done — CRUD, assign, status transitions, comments/internal, attachments, history, escalate, related, search/filter/sort/paginate
7 Service requests | Done — categories, approval workflow
8 SLA | Done — policies, deadlines, breach scheduler (60s), compliance; business-hours Mon–Fri 09–18 server TZ
9 Knowledge base | Done — CRUD, publish, categories/tags, feedback, full-text endpoint (PG tsvector raw query w/ fallback), views
10 AI | Done — Ollama classify/recommend/summarize/chat/similar/route/trends + heuristic fallback, Zod validation, accept/reject
11 Problems/changes | Done — incl. approvals, linking
12 Notifications/audit | Done
13 Dashboard/analytics | Done — real queries, definitions documented in API response
14 Scorecards | Done — computed + persisted snapshots
15 Frontend | Done — all spec routes
16 Security | Done — helmet, CORS, rate limit auth, guards, hash refresh tokens, upload validation; checklist in docs/security.md
17 Testing | Unit tests (SLA/AI/transitions). Integration verified via live API curl script. Playwright spec included (browsers not installed in this env — marked honestly)
18 Performance | Load script scripts/load-test.mjs; results recorded after run
19 Deployment | Dockerfiles, docker-compose (PG/Redis), GitHub Actions
20 Final verification | DONE (executed 2026-12-16): prisma validate OK; db push to NEW database `resolveiq_fresh` (existing `resolveiq` DB with prior app data was preserved untouched); seed OK; API tsc build OK; Jest 8/8 pass; integration smoke PASS (login→create→assign→status→comment→AI classify→KB→dashboard→scorecards); web `next build` OK (39 routes) + `next lint` clean; health publicly OK; load test measured below; web prod server serves /login HTTP 200.
Load test (scripts/load-test.mjs, GET /health, this machine): 200 req @25 concurrency, 200 ok 0 errors, ~200 rps, p50 80ms p95 184ms p99 349ms. NOT a 100-concurrent-user claim — only this smoke measured.
AI measured: Ollama server up (tags ~3s, model qwen3.5:9b present) but chat generation timed out at 120s in direct test; API classify therefore uses validated heuristic fallback after AI_TIMEOUT_MS (set 15000). Smaller/faster model recommended for live generation.

## Hardening round (2026-12-16, verified)
- Playwright Chromium installed; E2E **11/11 pass** (4 roles, lifecycle, KB, admin, RBAC). Found+fixed label a11y bug and agent/employee dashboard RBAC (guard OR-semantics + employee scoping).
- AI benchmarked: qwen2.5:3b pulled; warm tiny ~12s, classify >60s @~1.8tok/s CPU and sometimes enum-invalid (Zod rejects → fallback). Code tuned (num_predict=150, num_ctx=1024, timeout 5s env). Live generation works on faster hardware; honest local status = fallback primary.
- Email: SMTP adapter (nodemailer, templates: password-reset/incident/generic, 3-attempt retry, optional/no-op unconfigured), wired to forgot-password + notification preference emails. Unit-tested (stream transport). No real SMTP server tested (none available).
- SLA holidays: Holiday model + CRUD `/sla/holidays` + seed (IN holidays 2026-27); business-hours calc skips holidays; unit tests added (13/13 total).
- Security regression script 11/11 PASS (CSRF origin 403 new, refresh reuse 401, IDOR 403, RBAC 403, SQLi probe, transitions). Fixes: parameterized full-text query, upload ext↔mime check, prod JWT_SECRET ≥32.
- Authenticated load @25/50/100×300: 0 errors all levels; analytics optimized (avg @100: 2091→1504ms).
- Docker: attempted — **blocked, WSL2 not installed on this host** (`wsl --status` confirms); Docker Desktop backend starts but engine/CLI hang. Exact remedy + re-verification steps in docs/deployment.md. Not claimed as verified.

## Docker compose stack (2026-12-16, verified)
- Docker engine became available on this host (Docker Server 29.10.1; earlier block was missing WSL2).
- Compose stack updated: `db` (healthcheck + env parameterised), `api`, `web` services; `api` image installs `openssl` (Prisma engines on Alpine) and never auto-runs `db:push` at startup; `web` bakes `NEXT_PUBLIC_API_URL` at build time via build-arg; `.dockerignore` added at root, `apps/api`, `apps/web`.
- Verified on alternate host ports (DB 55433, API 4400, WEB 3300; native services untouched): `docker compose config` OK; `docker compose build api web` OK; `docker compose up -d db` healthy; one-off api container `db:push` + seed with `SEED_ADMIN_PASSWORD` (prod guard) OK; `docker compose up -d api web` → `/api/v1/health` 200 `database:up`; `POST /api/v1/auth/login` 201; web `/login` 200; `docker compose down -v` cleanup.

## Audit + development pass (2026-12-17, verified)
- Full audit: docs/audit/PROJECT_AUDIT.md (findings F1–F20), ARCHITECTURE_REVIEW.md, SECURITY_AUDIT.md, TECHNICAL_DEBT.md. Checkpoint branch `backup/pre-audit-2026-12-17` created before edits; tree was clean @3888742 (no uncommitted work to preserve).
- Fixed: KB draft leak, internal-note leak (API+frontend), SR designated-approver bypass + requester PATCH escalation, Change unanimous-approver rule, AI-endpoint IDOR, admin-create default password removed, mass-assignment allowlists, incident 400-validation + sort allowlist, categories/priorities permissions, forgot-password DTO, refresh-reuse family revoke.
- Added: Asset + Risk models (server-computed inherentScore/riskLevel/residual), /assets /risks /infrastructure /ai-risk (API+UI), permissions assets:*/risks:*/infrastructure:read (seeded), Incident indexes, first Prisma migration `20261217000000_add_assets_risks_indexes` (additive-only diff verified; applied to dev `resolveiq_fresh` via db push; preserved `resolveiq` DB untouched).
- Verified 2026-12-17: prisma validate OK; API tests 19/19 (6 new risk-scoring tests); API+web builds OK; security-checks 11/11; smoke PASS; new-fix probe 21/21; Playwright E2E 11/11; `docker compose config` valid (full compose stack not re-run this pass). Ollama was down during probes — heuristic fallback verified live. Details: docs/FINAL_PROJECT_REPORT.md.

## Production-readiness pass (2026-12-17, verified — see docs/PRODUCTION_READINESS_REPORT.md)
- DTOs: class-validator DTOs for all write endpoints (common/dtos.ts); dto:any handler params eliminated. Guard: JwtAuthGuard reloads fresh claims from DB (15s cache), rejects inactive/deleted — demotion→403 / deactivation→401 probe-verified. Observability: x-request-id correlation (echoed), structured JSON request logs, AllExceptionsFilter consistent error shape.
- Baseline migration `20261216000000_init` added (fresh `migrate deploy` verified). Docker fresh stack (project riqverify, ports 55433/4400/3300): build OK, db healthy, migrate+seed OK, health/login/infra/dashboard OK, API restart persistence OK, logs structured; cleaned up (down -v). Gotcha: root .env leaks into compose interpolation — override DATABASE_URL/JWT_SECRET/NODE_ENV explicitly in prod.
- Ollama live: qwen2.5:3b classify via API 201 in 19.1s (after enum-case normalization fix; direct 25.2s). Shipped 5s timeout → heuristic fallback remains correct interactive mode on this CPU. Ollama unreachable from Docker container (loopback bind) → fallback; fix = OLLAMA_HOST=0.0.0.0 or compose service.
- Load @100 concurrency ×300 (scripts/load-test-auth.mjs): 300/300 ok, 0 errors, 188.8 rps, p50 381ms p95 1352ms p99 1444ms; analytics/overview slowest (~906ms avg, known aggregation).
- Backup/restore: pg_dump 120,824 bytes → pg_restore into scratch DB (22 incidents restored) → scratch dropped. PASS.
- Regression: unit 19/19, security-checks 11/11, smoke PASS, Playwright E2E 11/11, API build OK (web unchanged this pass; last web build green). SaaS: single-org VERIFIED suitable; multi-org NOT suitable — see docs/SAAS_ASSESSMENT.md (design only, no tenant schema changes made). Changes NOT committed.

## Final release review (2026-12-17, verified — see docs/RELEASE_READINESS.md)
- Diff/secrets review clean (scans + .gitignore verified); one bug found & fixed: duplicate asset serialNumber 500 → 400.
- DB convergence proven: fresh DB (migrate deploy) and copy of push-created existing DB (restore → migrate resolve ×2 → deploy no-pending) both diff-empty vs final schema; seed idempotent ×2; FK orphans 0.
- Quality: prisma validate OK, unit 19/19, API+web builds OK, security-checks 11/11, smoke PASS, permission-matrix probe 33/33 (new modules × 4 roles), Playwright 11/11 + new pages 200, Docker rebuilt/current-code fresh stack verified (prod seed guard, dup-serial 400) then torn down.
- README updated for release accuracy. **NOT committed** — awaiting approval for commit `feat: complete ResolveIQ enterprise ITSM platform` + tag `v1.0.0` (see RELEASE_READINESS §7).

## External-review fixes (2026-12-17, verified — based on public-repo source review)
- Seed guard: production now requires **all four** SEED_*_PASSWORD vars (≥12 chars, distinct, non-demo) — proven fail/pass runs.
- Approval integrity: requesters cannot designate themselves approver (SR + Change, create and PATCH); approvers must be MANAGER/SUPER_ADMIN; generic PATCH can no longer set APPROVED/REJECTED/PENDING_APPROVAL on SRs or Changes (approve endpoints only, now transactional); SR approve narrowed to `requests:approve`.
- SLA findPolicy: sequential-await fallback chain (Promise-truthiness bug) + 5 unit tests; live probe confirms deadlines on fallback.
- Incident creation: employees' assigneeId/teamId stripped (staff-only assignment; staff team-assignment validated against TeamMember).
- Team isolation: agents see own / own-team / untriaged incidents only (detail + list + AI helper); `GET /ai/trends` now requires `analytics:read`.
- Docker: no default JWT_SECRET/POSTGRES_PASSWORD (compose fails fast, verified), DATABASE_URL built from parts, all ports loopback-bound. CI now runs `migrate deploy` instead of db push.
- Regression: unit 24/24 · probe4 (18 checks, findings) PASS · probe2 workflow 28/28 PASS · security-checks 11/11 · smoke PASS (script limit fix) · Playwright 11/11. **Not committed yet** — awaiting approval (separate from v1.0.0 tag, which is untouched).

## MFA completion + dev/CI hardening (2026-12-17, verified)
- MFA end-to-end is complete: backend (TOTP, encrypted secret, recovery codes, challenge login, step-up), frontend (settings enrollment, login challenge, admin reset prompt), and regressions.
- Config: `MFA_ENCRYPTION_KEY` added to `.env.example` and the local env files (enrollment fails without it); `MFA_CHALLENGE_TTL`/`STEP_UP_TTL` documented.
- **Bug fixed:** `dev:server` used `tsx watch`, and tsx/esbuild does not emit TypeScript decorator metadata, so NestJS injected **no constructor dependencies** (controllers ran with `this.db` undefined → 500s). The script now compiles with tsc and runs `node --watch dist/main.js`; `dev:watch` runs `tsc -w` for live-reload workflows.
- CI: new `e2e` job wires `migrate deploy` + seed + API-from-dist + web build + `security-checks.mjs` + Playwright (previously the documented gap).
- `next.config.js`: `distDir` overridable via `NEXT_DIST_DIR`, so verification builds never clobber the `.next` a running `next start` serves.
- Step-up UI: `components/StepUp.tsx` re-auth modal, `CrudPage` row actions, admin user "Reset MFA" action (`x-step-up-token`).
- Verified on an isolated stack (`resolveiq_verify` DB, API :4002, web :3101): unit **149/149**; security-checks **22/22** (11 new MFA bypass checks); Playwright **15/15** (new `mfa.spec.ts`: enroll → activate → challenge → TOTP login → recovery login → step-up admin reset → cleanup); API and web builds OK. Scratch services stopped and DB dropped; ports 3000/4000 untouched. Not committed.

## Dependency security remediation (2026-12-18, verified)
- Baseline re-measured on the current lockfile: `pnpm audit` = 84 advisories (3 critical / 30 high / 46 moderate / 5 low) — the 3 criticals were Next.js RCEs in apps/web.
- Upgraded `next` 14.2.35 → **15.5.29**, `react`/`react-dom` 18 → **19**, `eslint-config-next` to match, `@types/react(-dom)` 19; migrated the two dynamic pages to async `params` (incident detail: server component `await params`; KB article: client component `useParams`).
- Upgraded `multer` 1.x → **2.1** (direct dep + workspace override), `nodemailer` 6 → **10**, `zod` 3 → **4**; added pnpm overrides for `lodash`, `js-yaml`, `postcss`, `body-parser`, `qs`.
- Final audit: **0 critical, 0 high, 4 moderate** (2× `file-type` via @nestjs/common, `@nestjs/core`, dev-only `glob`) — rationale recorded in `docs/security.md`.
- Process: CI `build` job now runs `pnpm audit --audit-level=high`; `.github/dependabot.yml` (npm, GitHub Actions, Docker); new `SECURITY.md` disclosure policy.
- Verified after the upgrade: shared build OK; API build OK; web `next build` OK (all routes); web `next lint` clean; unit **194/194** (24 suites); coverage **88.09 / 73.77 / 72.94 / 92.89** (stmts/branches/funcs/lines) above the 86/69/70/91 thresholds; Next 15 prod server `/login` → 200; **Playwright E2E 21/21** and **security-checks 22/22** against the upgraded stack (API from `dist` on :4000, web on :3000, existing dev DB; services stopped afterwards). The Docker stack was not re-run in this pass. **Not committed.**

## Accessibility audit (2026-12-18, verified)
- Added an automated axe-core (WCAG 2.x A/AA) Playwright spec covering public auth pages and six authenticated core pages (dev dep `@axe-core/playwright`).
- First run found: missing `<title>` on every page (serious), unlabeled filter selects (critical), low-contrast secondary text, links distinguished only by color, and chart SVGs without alt text.
- Fixed at the source: root-layout metadata; `aria-label` on dashboard/incident/KB filters; darker secondary text and underlined inline links; charts marked decorative (headings already name them) with Recharts pie `rootTabIndex=-1` so hidden content is not focusable.
- Result: **a11y 2/2 specs pass, zero violations**; full E2E **23/23** pass. This is automated evidence, not a full manual WCAG 2.2 AA audit (manual keyboard/screen-reader review remains open). **Not committed.**

## Backend refactor: changes module (2026-12-18, verified)
- Extracted all business rules out of `ChangesController` into `misc/changes.service.ts` (approver eligibility, separation of duties, transactional unanimous-approval recompute, audit-after-commit, lifecycle guard). The controller now only maps HTTP to service calls.
- Existing approval-authorization spec repointed to the service (`changes.service.spec.ts`, 10 tests); provider registered in `MiscModule`.
- Verified: API build OK; full suite **194/194** (24 suites); coverage 88.03 / 73.77 / 72.94 / 91.59 (above 86/69/70/91). E2E unaffected (no API contract change). **Not committed.**

## Backend refactor: auth password lifecycle (2026-12-18, verified)
- Moved `forgot-password`, `reset-password` and `change-password` logic from `AuthController` into `AuthService` (`requestPasswordReset`, `resetPassword`, `changePassword`); the controller now delegates. Email delivery moved with it (injected `EmailService`). Login/MFA flows were intentionally left in place (already covered by their own spec) to keep this slice low-risk.
- Added 7 service tests: no account enumeration, hashed 1-hour single-use token, raw token hidden in production, invalid/used/expired rejection, session revocation on reset, wrong current password, audited password change.
- Verified: API build OK; full suite **201/201** (24 suites); coverage 89.36/76.33/73.25/93.27; live security-checks **ALL PASS** and MFA E2E spec **1/1** against the running stack (stopped afterwards). **Not committed.**

## Security correctness + documentation reconciliation (2026-12-18, verified)
- **Atomic password-reset consumption:** `AuthService.resetPassword` now hashes outside the transaction, then inside one transaction performs a conditional claim (`updateMany where {id, usedAt:null, expiresAt > now}`), the password write and session revocation. A concurrent second redemption gets `count 0` and is rejected without writing anything. Unit test added for the losing race; auth spec 19/19.
- **Docs reconciled with the current stack:** `architecture.md` (Next.js 15, React 19; Redis-backed `SharedState` instead of "Redis unused"), `DECISIONS.md`, `PORTFOLIO.md`, `PORTFOLIO_CASE_STUDY.md`. Dated historical reports were intentionally left as snapshots.
- Verified: API build OK; full suite **202/202** (24 suites); coverage 89.38 / 76.38 / 73.35 / 93.29. **Not committed.**

## Account-level login throttling (2026-12-18, verified)
- `AuthService.assertLoginAllowed(email)` rejects login with **429** after 10 failed attempts for that account in 15 minutes, counted from `LoginHistory` (no schema change). It complements the IP rate limiter against password spraying and gives the same message whether or not the account exists (no enumeration). Called at the start of `POST /auth/login`.
- Tests: below-threshold allowed, threshold rejected with a 429 and a windowed failure query. Auth specs 26/26.
- Verified: API build OK; full suite **204/204** (24 suites); coverage 89.42 / 76.43 / 73.46 / 93.32; live security-checks ALL PASS. **Not committed.** (Account lockout itself is a deliberate trade-off: a windowed throttle limits both spraying and lockout abuse; a permanent lockout was not used.)

## Concurrency hardening + permission semantics (2026-12-18, verified)
- **Atomic refresh rotation:** `AuthService.rotate` now claims the stored token with `updateMany where {id, revokedAt:null}`. Only one concurrent rotation can win; a loser is treated as token reuse (family revoked + audited) instead of minting a second session. The web client already single-flights refresh (`lib/api.ts`), so legitimate double-submits are not expected. Test added for the losing race.
- **Permission OR semantics made explicit:** JSDoc on `@Permissions` states any-of semantics (there is no AND combinator), the guard variable is `requiredAnyOf`, and the 403 message says "(any of)". Existing OR/wildcard/SUPER_ADMIN tests still cover the behavior.
- Verified: API build OK; full suite **205/205** (24 suites); coverage 89.4 / 76.32 / 73.46 / 93.35; live security-checks ALL PASS (includes refresh rotation + reuse). **Not committed.**

## Deployment path fix (2026-12-18, statically verified)
- Found a real regression from the shared-contracts change: both Dockerfiles copied only `packages/shared/package.json`, so a fresh image had neither `dist/` nor the fallback root `index.ts`. Proven locally by hiding both: `pnpm --filter @apps/api build` → `TS2307 Cannot find module '@resolveiq/shared'`, exit 2 (restored afterwards).
- Fixed `apps/api/Dockerfile` and `apps/web/Dockerfile`: copy the whole `packages/shared` and run `pnpm --filter @resolveiq/shared build` before the app build.
- `docker compose config` is VALID once the intentionally-required `POSTGRES_PASSWORD`/`JWT_SECRET` are supplied (the fail-fast refusal is by design). The Docker engine could not be run on this host (daemon not running; Docker Desktop executable not found), so image builds and the full compose stack remain NOT re-verified in this pass. **Not committed.**

## 10/10 program — Phase 0: documentation reconciliation (2026-12-18)
- README test counts corrected (205/205 unit, 23/23 E2E); DECISIONS corrected (AI timeout is `AI_TIMEOUT_MS` env-driven; SLA holidays *are* modeled via `Holiday` + CRUD).
- Empty `packages/config` stub deleted; both Dockerfiles no longer copy it; lockfile regenerated. Nothing imported it (grep-verified).
- Dated reports (`FINAL_PROJECT_REPORT`, `PRODUCTION_READINESS_REPORT`, `RELEASE_READINESS`) banner-marked as historical snapshots.
- Branch: `upgrade/program-10-10`. Verified: API build + unit suite re-run after the change (docs/Dockerfile-only + package removal). **Committed on the upgrade branch.**

## 10/10 program — Phase 1 (part 1): NestJS 11 upgrade (2026-12-18, verified)
- `@nestjs/common|core|platform-express|testing` 10.4.15 → **11.2.14**, `@nestjs/swagger` 8 → **11.4.8** (`apps/api/package.json` + lockfile).
- `pnpm audit`: 4 moderate → **1 moderate** (dev-only `glob` via Jest). The `@nestjs/core` injection and both `file-type` advisories are gone. CI's `audit --audit-level=high` gate unaffected (still passing).
- Verified on the Nest 11 build: `tsc` build OK; unit **205/205** (24 suites); `prisma validate` OK; live boot on :4499 — `/api/v1/health` 200 `database:up`, `/api/docs` 200; `scripts/security-checks.mjs` **22/22 ALL PASS** (incl. all MFA bypass probes). Scratch server stopped; :3000/:4000 untouched.
- Docs updated: README/architecture/PORTFOLIO stack version, DECISIONS, `docs/security.md` dependency section, ROADMAP checkbox. **Committed on the upgrade branch.**

## 10/10 program — Phase 1 (part 2): prompt-injection + upload-fuzz suites; upload extraction (2026-12-18, verified)
- New `src/ai/ai-injection.spec.ts` (12 tests): 6 injection payloads stay schema-valid with no payload echo in explanations; instruction suffix cannot downgrade a CRITICAL outage; schema-violating/non-JSON provider output falls back to heuristic (nothing raw stored); chat performs no writes beyond its two conversation rows; summarize returns exactly the input sentences.
- New `src/incidents/incident-upload.spec.ts` (9 tests): missing file, disallowed mimes (exe/php/html/svg…), extension↔mime spoofing, all allow-listed pairings, traversal stored-names cannot escape `UPLOAD_DIR`, allow-list/extension-map sync.
- Extraction (Phase 2 pattern): validation moved from `IncidentsController.upload` into `validateUploadFile`/`storedNameFor`/`ALLOWED_UPLOAD_MIMES`/`UPLOAD_EXTENSIONS` in `incident-upload.ts`; controller delegates — behaviour and error messages unchanged. (First attempt imported the controller in tests, dragging uncovered lines into global coverage below CI thresholds; extraction restored coverage *and* is the architectural fix.)
- Verified: API build OK; **226/226 tests (26 suites)**; coverage **89.53 / 76.66 / 73.76 / 93.44** (thresholds 86/69/70/91, exit 0); live boot + security-checks **22/22 ALL PASS** on the rebuilt dist. **Committed on the upgrade branch.**

## 10/10 program — Phase 2 (part 1): Assets + Risks service extraction (2026-12-18, verified)
- All business logic moved from `AssetsController`/`RisksController` into new `domain/assets.service.ts` + `domain/risks.service.ts` (status allow-list, P2002→400 serial mapping, server-computed risk scores with owner defaulting + recompute-from-stored on update, audit-after-write). Controllers are now ≤20-line HTTP delegates; `DomainModule` registers both providers (Prisma/Audit come from the global `CommonModule`).
- New `domain/domain-services.spec.ts` (9 tests): pagination/filter pass-through, name/status/title validation, duplicate-serial 400 vs propagated errors, client-supplied scores ignored (4×4→16 CRITICAL), update recompute from stored base (stored impact 3 × new likelihood 5 = 15), 404s, audit action order.
- Verified: API build OK; **235/235 tests (27 suites)**; coverage **88.96 / 75.24 / 74.82 / 92.98** (thresholds met, exit 0); live boot — security-checks **22/22 ALL PASS** + permission-matrix **PASS** (assets/risks rows included). **Committed on the upgrade branch.**

## 10/10 program — Phase 2 (part 2): Users service extraction (2026-12-18, verified)
- All user-administration logic moved from `UsersController` into `users/users.service.ts` (list/get, no-default-password create with role validation, allowlisted transactional update with claims-cache invalidation, self-deactivation ban, admin MFA reset with session revocation). Controller is now a 20-line HTTP delegate (step-up annotation preserved); `UsersModule` registers `UsersService`.
- New `users/users.service.spec.ts` (8 tests): identity/password requirements, duplicate-email + unknown-role rejection, EMPLOYEE default role, bcrypt hashing, mass-assignment allowlist (deletedAt/id/passwordHash dropped), email-clash detection, transactional role replacement, self-deactivation ban, MFA-reset wipe + audit, 404s.
- Verified: API build OK; **243/243 tests (28 suites)**; coverage **88.87 / 75.83 / 75.51 / 92.65** (thresholds met, exit 0); live boot — security-checks **22/22**, permission-matrix **PASS**. README count updated. **Committed on the upgrade branch.**

## 10/10 program — Phase 2 (part 3): Incidents service extraction (2026-12-18, verified)
- All incident logic moved from the 156-line `IncidentsController` into `incidents/incidents.service.ts`: visibility-scoped list (employee own / agent own+team+untriaged / manager all, `mine=true`), enum + sort allow-lists, create with staff-only assignment stripping, referential checks (category/team/assignee/team-membership), SLA policy+deadline computation, allowlisted update with per-field history, assign/status transitions (timestamps, reopen counter, deduped notifications skipping the actor), escalation cap, comments with staff-only internal notes, attachments, soft delete. Download containment/existence checks moved to `resolveDownload()` returning `{path, fileName}`; the controller only calls `res.download`. Behaviour and error messages unchanged (verbatim move).
- New `incidents/incidents.service.spec.ts` (**23 tests**, grouped by slice: read scoping/get-scrubbing/related/history → create stripping+validation+notification → update allow-list/history/forbidden-agent → assign status behaviour → transition matrix/timestamps/escalate cap → comment rules → upload/download containment/delete).
- Verified: API build OK; **266/266 tests (29 suites)**; coverage **89.46 / 76.65 / 77.52 / 93.49** (thresholds met, exit 0); live boot — security-checks **22/22 ALL PASS** + permission-matrix **PASS** (assets/risks rows included). **Committed on the upgrade branch.**

## 10/10 program — Phase 2 (part 4): SLA + KB service extraction (2026-12-18, verified)
- `SlaController` → `ops/sla.service.ts` (policies CRUD with numeric coercion/defaults, breaches, compliance math, holidays with `SLA_REGION` default, recalc via shared business-hours calculator). `KbController` → `ops/knowledge-base.service.ts` (staff-only drafts in list *and* detail, view increments, feedback one-vote counter moves, publish timestamps, tsvector full-text with contains fallback). Controllers are thin delegates; `OpsModule` registers both providers. Behaviour unchanged (verbatim moves).
- New `ops/sla.service.spec.ts` (6 tests) + `ops/kb.service.spec.ts` (13 tests): draft-leak matrix, feedback duplicate/switch/new counter behaviour, compliance 66.67%/100%, recalc 404/400/deadlines, region defaulting, fulltext fallback.
- Verified: API build OK; **285/285 tests (31 suites)**; coverage **89.5 / 77.79 / 77.27 / 93.33** (thresholds met, exit 0); live boot — security-checks **22/22**, permission-matrix **PASS**, smoke **PASS**. **Committed on the upgrade branch.**

## 10/10 program — Phase 2 (part 5): optimistic concurrency (2026-12-18, verified)
- Schema: `version Int @default(1)` added to Incident, ServiceRequest, ChangeRequest, Asset, Risk. Migration `20261218120000_add_version_columns` (additive, existing rows backfill to 1); applied to dev DB `resolveiq_fresh` via `migrate deploy` (`migrate status`: up to date, 5 migrations).
- Guard: every read-then-write update now writes `where: {id, version: <readVersion>}` with `version: {increment: 1}` — incidents (update/assign/status/escalate/soft-delete), SLA recalc, assets + risks (update also loads first: missing asset now 404 instead of Prisma 500), changes (update + transactional approve), service requests (controller PATCH + transactional `recordDecision` re-reads inside the tx). Helpers `versionWhere()`/`conflictOrThrow()` in `common/helpers.ts`: a lost race surfaces as Prisma P2025 → **409 Conflict** (

## 10/10 program — Phase 1 (part 1): NestJS 11 upgrade (2026-12-18, verified)
- `@nestjs/common|core|platform-express|testing` 10.4.15 → **11.2.14**, `@nestjs/swagger` 8 → **11.4.8** (`apps/api/package.json` + lockfile).
- `pnpm audit`: 4 moderate → **1 moderate** (dev-only `glob` via Jest). The `@nestjs/core` injection and both `file-type` advisories are gone. CI's `audit --audit-level=high` gate unaffected (still passing).
- Verified on the Nest 11 build: `tsc` build OK; unit **205/205** (24 suites); `prisma validate` OK; live boot on :4499 — `/api/v1/health` 200 `database:up`, `/api/docs` 200; `scripts/security-checks.mjs` **22/22 ALL PASS** (incl. all MFA bypass probes). Scratch server stopped; :3000/:4000 untouched.
- Docs updated: README/architecture/PORTFOLIO stack version, DECISIONS, `docs/security.md` dependency section, ROADMAP checkbox. **Committed on the upgrade branch.**

## 10/10 program — Phase 1 (part 2): prompt-injection + upload-fuzz suites; upload extraction (2026-12-18, verified)
- New `src/ai/ai-injection.spec.ts` (12 tests): 6 injection payloads stay schema-valid with no payload echo in explanations; instruction suffix cannot downgrade a CRITICAL outage; schema-violating/non-JSON provider output falls back to heuristic (nothing raw stored); chat performs no writes beyond its two conversation rows; summarize returns exactly the input sentences.
- New `src/incidents/incident-upload.spec.ts` (9 tests): missing file, disallowed mimes (exe/php/html/svg…), extension↔mime spoofing, all allow-listed pairings, traversal stored-names cannot escape `UPLOAD_DIR`, allow-list/extension-map sync.
- Extraction (Phase 2 pattern): validation moved from `IncidentsController.upload` into `validateUploadFile`/`storedNameFor`/`ALLOWED_UPLOAD_MIMES`/`UPLOAD_EXTENSIONS` in `incident-upload.ts`; controller delegates — behaviour and error messages unchanged. (First attempt imported the controller in tests, dragging uncovered lines into global coverage below CI thresholds; extraction restored coverage *and* is the architectural fix.)
- Verified: API build OK; **226/226 tests (26 suites)**; coverage **89.53 / 76.66 / 73.76 / 93.44** (thresholds 86/69/70/91, exit 0); live boot + security-checks **22/22 ALL PASS** on the rebuilt dist. **Committed on the upgrade branch.**

## 10/10 program — Phase 2 (part 1): Assets + Risks service extraction (2026-12-18, verified)
- All business logic moved from `AssetsController`/`RisksController` into new `domain/assets.service.ts` + `domain/risks.service.ts` (status allow-list, P2002→400 serial mapping, server-computed risk scores with owner defaulting + recompute-from-stored on update, audit-after-write). Controllers are now ≤20-line HTTP delegates; `DomainModule` registers both providers (Prisma/Audit come from the global `CommonModule`).
- New `domain/domain-services.spec.ts` (9 tests): pagination/filter pass-through, name/status/title validation, duplicate-serial 400 vs propagated errors, client-supplied scores ignored (4×4→16 CRITICAL), update recompute from stored base (stored impact 3 × new likelihood 5 = 15), 404s, audit action order.
- Verified: API build OK; **235/235 tests (27 suites)**; coverage **88.96 / 75.24 / 74.82 / 92.98** (thresholds met, exit 0); live boot on :4499 — security-checks **22/22 ALL PASS** + permission-matrix **PASS** (assets/risks rows included). Behaviour/API contract unchanged. **Committed on the upgrade branch.**

## 10/10 program — Phase 2 (part 2): Users service extraction (2026-12-18, verified)
- All user-administration logic moved from `UsersController` into `users/users.service.ts` (list/get, no-default-password create with role validation, allowlisted transactional update with claims-cache invalidation, self-deactivation ban, admin MFA reset with session revocation). Controller is now a 20-line HTTP delegate (step-up annotation preserved); `UsersModule` registers `UsersService`.
- New `users/users.service.spec.ts` (8 tests): identity/password requirements, duplicate-email + unknown-role rejection, EMPLOYEE default role, bcrypt hashing, mass-assignment allowlist (deletedAt/id/passwordHash dropped), email-clash detection, transactional role replacement, self-deactivation ban, MFA-reset wipe + audit, 404s.
- Verified: API build OK; **243/243 tests (28 suites)**; coverage **88.87 / 75.83 / 75.51 / 92.65** (thresholds met, exit 0); live boot — security-checks **22/22**, permission-matrix **PASS**. README count updated. **Committed on the upgrade branch.**

## 10/10 program — Phase 2 (part 3): Incidents service extraction (2026-12-18, verified)
- All incident logic moved from the 156-line `IncidentsController` into `incidents/incidents.service.ts`: visibility-scoped list (employee own / agent own+team+untriaged / manager all, `mine=true`), enum + sort allow-lists, create with staff-only assignment stripping, referential checks (category/team/assignee/team-membership), SLA policy+deadline computation, allowlisted update with per-field history, assign/status transitions (timestamps, reopen counter, deduped notifications skipping the actor), escalation cap, comments with staff-only internal notes, attachments, soft delete. Download containment/existence checks moved to `resolveDownload()` returning `{path, fileName}`; the controller only calls `res.download`. Behaviour and error messages unchanged (verbatim move).
- New `incidents/incidents.service.spec.ts` (**23 tests**, grouped by slice: read scoping/get-scrubbing/related/history → create stripping+validation+notification → update allow-list/history/forbidden-agent → assign status behaviour → transition matrix/timestamps/escalate cap → comment rules → upload/download containment/delete).
- Verified: API build OK; **266/266 tests (29 suites)**; coverage **89.46 / 76.65 / 77.52 / 93.49** (thresholds met, exit 0); live boot — security-checks **22/22**, permission-matrix **PASS**, smoke **PASS** (login→incident lifecycle→AI→KB→analytics). README count updated. **Committed on the upgrade branch.**

## 10/10 program — Phase 2 (part 4): SLA + KB service extraction (2026-12-18, verified)
- `SlaController` → `ops/sla.service.ts` (policies CRUD with numeric coercion/defaults, breaches, compliance math, holidays with `SLA_REGION` default, recalc via shared business-hours calculator). `KbController` → `ops/knowledge-base.service.ts` (staff-only drafts in list *and* detail, view increments, feedback one-vote counter moves, publish timestamps, tsvector full-text with contains fallback). Controllers are thin delegates; `OpsModule` registers both providers. Behaviour unchanged (verbatim moves).
- New `ops/sla.service.spec.ts` (6 tests) + `ops/kb.service.spec.ts` (13 tests): draft-leak matrix, feedback duplicate/switch/new counter behaviour, compliance 66.67%/100%, recalc 404/400/deadlines, region defaulting, fulltext fallback.
- Analytics already had a service layer (`analytics.service.ts`), so the roadmap's named extraction list is now complete; remaining inline-logic controllers are small CRUD (problems/notifications/audit/catalog/categories/priorities/teams/roles) — recorded as debt in ROADMAP §1.
- Verified: API build OK; **285/285 tests (31 suites)**; coverage **89.5 / 77.79 / 77.27 / 93.33** (thresholds met, exit 0); live boot — security-checks **22/22**, permission-matrix **PASS**, smoke **PASS**. **Committed on the upgrade branch.**

## 10/10 program — Phase 2 (part 5): optimistic concurrency (2026-12-18, verified)
- Schema: `version Int @default(1)` added to Incident, ServiceRequest, ChangeRequest, Asset, Risk. Migration `20261218120000_add_version_columns` (additive, existing rows backfill to 1); applied to dev DB `resolveiq_fresh` via `migrate deploy` (`migrate status`: up to date, 5 migrations).
- Guard: every read-then-write update now writes `where: {id, version: <readVersion>}` with `version: {increment: 1}` — incidents (update/assign/status/escalate/soft-delete), SLA recalc, assets + risks (update also loads first: missing asset now 404 instead of Prisma 500), changes (update + transactional approve), service requests (controller PATCH + transactional `recordDecision` re-reads inside the tx). Helpers `versionWhere()`/`conflictOrThrow()` in `common/helpers.ts`: a lost race surfaces as Prisma P2025 → **409 Conflict** ("modified concurrently — reload and retry"), never 500, and no history/audit side effects fire on conflict. Clients do not send a version; atomicity comes from the server-side read→guarded-write, so two concurrent requests cannot both win. Rows without a version (legacy mocks) omit the guard rather than fail.
- Evidence: `scripts/version-probe.mjs` against real Postgres — new row v1 → guarded update v2 → stale replay P2025 → row unchanged (**PASS**, throwaway row cleaned up); unit tests: helper contract (4), incident guard+conflict-no-side-effects+status guard (3), asset/risk guard+404 (3), SR decision guard assertion. Deliberate-bug check: breaking the guard makes the P2025-mapping tests fail.
- Verified: API build OK; **295/295 tests (32 suites)**; coverage **89.16 / 77.83 / 77.4 / 92.87** (thresholds met, exit 0); live boot — security-checks **22/22**, permission-matrix **PASS**, smoke **PASS**. **Committed on the upgrade branch.**

## 10/10 program — Phase 2 (part 6): idempotency keys for sensitive POSTs (2026-12-18, verified)
- Schema: `IdempotencyKey` model (userId/endpoint/key unique, payload hash, PENDING→COMPLETED, JSON response, 24h `expiresAt` + index); migration `20261218130000_add_idempotency_keys` applied via `migrate deploy`.
- Mechanism: `IdempotencyService.begin/complete/abandon` — the unique constraint arbitrates concurrent duplicates (P2002 loser re-reads the winner); COMPLETED+same-hash replays the stored response **without executing the handler** (no duplicate rows/notifications/audit entries); same key + different payload → 409; PENDING → 409 in-progress; handler failure abandons the reservation so the same key can retry; expired rows swept opportunistically on each begin. `IdempotencyInterceptor` + `@Idempotent()` opt-in per handler via the `Idempotency-Key` header (stable sorted-key payload hash over params+query+body); no header = unchanged behaviour. Applied to **POST /service-requests, POST /service-requests/:id/approve, POST /changes, POST /changes/:id/approve**. Registered/exported from the global `CommonModule`.
- Evidence: `common/idempotency.spec.ts` (10 tests: reservation/replay/409s/race/abandon/TTL-sweep/stable-hash + interceptor passthrough/proceed/replay-no-execute/abandon-on-error); live `scripts/idempotency-probe.mjs` — first create 201 → replay **same id** → different payload **409** → no-key executes normally (**PASS**, cleanup done).
- Verified: API build OK; **305/305 tests (33 suites)**; coverage **89.36 / 77.83 / 77.36 / 92.99** (thresholds met, exit 0); live boot — idempotency probe PASS, security-checks **22/22**, permission-matrix **PASS**, smoke **PASS**, version-probe **PASS**. Client note: the web client does not yet send keys (server-side opt-in is backwards compatible); wiring approve buttons to generate keys is a frontend follow-up. **Committed on the upgrade branch.**

## 10/10 program — Phase 2 (part 7) + §6: envelope standardization, DTO hardening, OpenAPI artifact (2026-12-18, verified)
- **Envelope:** the 11 remaining bare-array lists now paginate `{data, meta}` — GET /permissions, /roles, /teams (now name-ordered), /categories, /priorities, /sla/policies, /sla/holidays, /knowledge-base/categories, /ai/predictions (was fixed take-50), /auth/sessions, /incidents/related/:id (fixed top-5, enveloped). Web consumers updated to unwrap + `?limit=100` for dropdowns (roles/permissions page, dashboard team filter, incident create/detail, KB page, profile sessions); `CrudPage`/`LookupInput` already tolerated both shapes. Scripts only assert status codes (unaffected).
- **DTO hardening:** `@IsUUID` on all id fields (incl. each-element arrays), `@IsDateString` on date fields, generous `@MaxLength` caps on every string field, `@Min/@Max` ranges on minutes/levels/scores/days, array size caps — applied across `common/dtos.ts`, `auth/dto.ts`, `mfa/dto.ts` (80+ targeted constraints, zero pattern misses). Global ValidationPipe now **`forbidNonWhitelisted: true`** (unknown properties → 400 instead of silent strip). New `common/dtos.spec.ts` (7 tests) pins UUID acceptance/rejection, length/date/range rejection, and unknown-property rejection.
- **OpenAPI:** document builder extracted to `apps/api/src/openapi.ts` (shared by main.ts and `scripts/gen-openapi.mjs`); committed `docs/openapi.json` (95 paths, deterministic — verified identical across two generations). CI build job regenerates it, fails on `git diff` drift, and uploads it as an artifact.
- Verified: API build OK; **312/312 tests (34 suites)**; coverage **89.23 / 77.65 / 78.79 / 92.87** (exit 0); web `next build` OK; live API on :4499 — security-checks **22/22**, permission-matrix **PASS**, smoke **PASS**, idempotency + version probes **PASS** (all under `forbidNonWhitelisted`); **Playwright E2E 23/23 PASS** against web :3100 + API :4000 with matching `WEB_ORIGIN` (the first attempt's login timeouts were a test-env CORS/CSRF origin mismatch — API `WEB_ORIGIN` :3000 vs web :3100 — not a code defect; rerun with aligned origin passed in 16.7s). **Committed on the upgrade branch.**

## 10/10 program — Phase 3 (part 1): 100k dataset, EXPLAIN review, SQL aggregation (2026-12-18, verified)
- **Dataset:** `scripts/gen-dataset.mjs` (seeded RNG, refuses non-`resolveiq_perf*` DBs, resumable counts) generated 100,000 incidents + 251 users/8 teams/8 categories/4 SLA policies into scratch DB `resolveiq_perf` in ~49s.
- **EXPLAIN findings** (`scripts/explain-hot-queries.mjs`, full report `docs/performance/benchmark.md`): existing indexes are used well — incident list page 1 = **0.07ms** (Index Scan Backward on createdAt), 30d range = Bitmap Index Scan, workload groupBy correctly seq-scans (61% selectivity). The real cost was **row transfer**: old `overview()` loaded all 21k (30d) / 100k (365d) in-range incidents into Node; old `scorecards()` ran one findMany per agent.
- **Rewrite:** `overview()` = one `FILTER`-aggregate query (counts/compliance/overdue/averages) + one `date_trunc('day')` trend query; `scorecards()` = one `GROUP BY assigneeId` aggregate for all agents. Measured in-process on 100k rows: aggregate ~59ms, scorecards ~62–84ms (51 cards), full overview ~0.83s (30d) / ~1.2s (365d) including the pre-existing groupBys. **No new Incident indexes justified** (documented in benchmark); added `SLAEvent(type, createdAt)` + `IncidentHistory(createdAt)` (migration `20261218140000_add_perf_indexes`, applied to both dev and perf DBs) for growing-table list shapes.
- **Correctness catch:** raw-SQL date params are cast through the session TZ, shifting boundaries vs ORM semantics (20,930 vs 21,028 rows) — found by cross-check count, fixed with `AT TIME ZONE 'UTC'` casts (pattern now documented in code + benchmark), cross-check matches exactly. Pinned by new `analytics.service.spec.ts` (6 tests: aggregate math, employee SQL scoping with no all-rows fetch, filter parameterization, zeroed cards for idle agents).
- Verified: API build OK; **318/318 tests (35 suites)**; coverage **89.12 / 77.46 / 78.02 / 92.83** (exit 0); OpenAPI regeneration drift-clean; live boot — security-checks **22/22**, permission-matrix **PASS**, smoke **PASS**, idempotency + version probes **PASS**. **Committed on the upgrade branch.** Remaining Phase-3 items: none (rollback drill + retention policy delivered — see the new Phase 3 section).

## 10/10 program — Phase 3 (part 2): retention policy + migration rollback drill (2026-12-18, verified)
- **Retention policy:** new `apps/api/src/common/retention.service.ts` (`RetentionService`; policy in new `docs/retention.md`). Daily in-process sweep (first run 60s after boot, then every 24h; `RETENTION_DISABLED=1` opts out) deleting in bounded chunks (≤1000 rows/table/run, ≤10 rounds): expired `RefreshToken`/`PasswordResetToken` (expiresAt+30d), `LoginHistory` (180d), read `Notification`s (readAt+90d; unread kept), `AIConversation` (180d), non-ACCEPTED `AIPrediction`s (180d; ACCEPTED kept as decision record), `SLAEvent` (365d), `IncidentHistory` of soft-deleted incidents (soft-deleted +365d), expired `IdempotencyKey` rows (also swept by `IdempotencyService.begin`). `AuditLog` is never auto-deleted (compliance record; archive via dump). Registered in the global `CommonModule` (provider + export).
- **Tests:** new `apps/api/src/common/retention.service.spec.ts` (5 tests: sweep+counts, per-table thresholds incl. Prisma client property naming `sLAEvent`/`aIPrediction`, unaccepted-only AI predictions, chunking at 1000, empty tables). Fixed a mock key mismatch (`slaEvent` → `sLAEvent`, matching existing code usage).
- **Rollback drill:** new `scripts/rollback-drill.mjs` (safety: refuses DBs not matching `^resolveiq_(rollback|perf)`). Against scratch `resolveiq_rollback` (applied via `prisma migrate deploy` first): 40 tables/7 migrations at head → all DOWNs (reverse chronological) applied → schema empty (0 tables) → re-deploy restores 40 tables/7 migrations. **PASS**. Usage: `DATABASE_URL=postgresql://.../resolveiq_rollback node scripts/rollback-drill.mjs`.
- **Repo cleanup (this pass):** restored `.github/workflows/ci.yml`, `package.json`, `pnpm-lock.yaml` to committed versions (an in-progress edit had gutted the CI postgres/e2e jobs and added a root `typecheck` script with no root tsconfig); removed debug/lint-experiment junk (`_dbg.ts`, `.eslintrc.json`, `.prettierrc`, `.husky/`).
- Verified: prisma validate OK; API build OK; unit **323/323 tests (36 suites)**; coverage **88.93 / 77.13 / 77.86 / 92.66** (thresholds 86/69/70/91, exit 0); web `next build` OK (39 routes); rollback drill **PASS**. Not committed.

## 10/10 program — Phase 3 (part 2): retention policy + migration rollback drill (2026-12-18, verified)
- **Retention:** `RetentionService` (`common/retention.service.ts`, registered in `CommonModule`) runs a daily in-process sweep (first run 60s after boot, `RETENTION_DISABLED=1` to disable): expired refresh/reset tokens, 180d login history, 90d read notifications (unread kept), 180d AI conversations and unaccepted predictions (ACCEPTED kept as decision record), 365d SLA events, incident history of incidents soft-deleted >365d ago, and expired idempotency reservations. Deletes in bounded chunks (1000/round/table, ≤10 rounds); `AuditLog` is never touched. Policy + operator notes in `docs/retention.md`; 5 tests (`retention.service.spec.ts`) pin thresholds, chunking, accepted-prediction exclusion and that no deletions happen on empty tables.
- **Rollback drill:** `scripts/rollback-drill.mjs` refuses non-scratch DBs (`^resolveiq_(rollback|perf)`), applies reviewed reverse DDL for all 7 migrations newest-first, asserts an empty schema, then `prisma migrate deploy` and asserts table/migration-history counts match. Run on `resolveiq_rollback`: **ROLLBACK DRILL PASS** (40 tables / 7 migrations → 0 → 40 / 7).
- Verified: full monorepo build OK (shared + API + web, all routes); **323/323 tests (36 suites)**; coverage **88.85 / 77.04 / 77.86 / 92.66** (thresholds met, exit 0). **Not committed.**

## 10/10 program — Phase 4: frontend UX hardening (2026-12-18, verified)
- `LookupInput` (relationship selector in the config-driven CRUD pages) no longer degrades to a raw-ID text box when its lookup fails: it renders an inline error with a **Retry** button (`q.refetch`, disabled while retrying), so users can never silently submit a guessed UUID.
- New shared `Skeleton` (animated placeholder rows) and `ConfirmDialog` components in `components/ui.tsx`; list loading now shows skeletons in `CrudPage` and the incident list, and the CRUD delete action opens a styled confirmation that names the record and shows a busy state (replacing the native `window.confirm`).
- Updated the MFA E2E cleanup step to confirm through the dialog instead of a native dialog handler.
- Verified: web `next build` OK; `next lint` clean; **Playwright E2E 23/23 PASS** against API :4000 + web :3000. Manual keyboard walkthrough and 3-breakpoint responsive checks remain open. **Not committed.**

## Employee dashboard data-exposure fix (2026-12-18, verified)
- External review found that `AnalyticsService.overview()` applied the employee self-scope only to the headline aggregate and groupBy charts: **agent workload, team workload and recent activity were queried globally**, so an employee with `incidents:read` could see other users' workload figures, every team's incident counts, and recent incident titles/actors.
- Fix: `selfScoped(u)` is now the single source of the rule, and every dashboard query obeys it — workload groupBys filter `reporterId`, team workload is computed only from the employee's own incidents (teams with none are omitted), recent history is restricted to `incident: { reporterId }`, and agents with no incidents of theirs are hidden.
- Regression tests added (3): all groupBy calls carry the owner filter, history/team queries are scoped, staff dashboards remain unscoped, and zero-count agents are hidden.
- Verified: API build OK; **326/326 tests (36 suites)**; coverage **88.91 / 77.47 / 78.08 / 92.7** (thresholds met, exit 0). **Not committed.**

## AI provenance + audit-failure visibility (2026-12-18, verified)
- **AI provenance:** every AI response now says where it came from via `source` (`ollama` | `heuristic` | `rule-based` | `extractive`), and `aiGenerated` is true only for model output. Classify/chat report `ollama` or `heuristic`; recommendations/route/trends are `rule-based`; summarize is `extractive`. Deterministic output is no longer labeled as AI-generated.
- **Category validation:** `ClassificationSchema.category` is now `z.enum(CLASSIFICATION_CATEGORIES)` (Network/Software/Hardware/Access/Email/Security) instead of any string, so an out-of-set model category is rejected and falls back to the heuristic.
- **Audit failures:** `AuditService.log` still never fails the business action, but a failed audit write is now logged with recovery context (action, resource, id, actor, metadata, error) instead of being silently swallowed.
- Tests: schema rejects an unknown category; classify/chat/summarize/recommendations pin their provenance fields; AuditService writes and logs-on-failure (2 tests).
- Verified: API build OK; **329/329 tests (36 suites)**; coverage **89.06 / 77.43 / 78.58 / 92.85** (thresholds met, exit 0); Playwright **E2E 23/23** against the rebuilt stack. **Not committed.**

## CSP enforcement by default (2026-12-18, verified)
- The policy was previously Report-Only pending attribution of two unreproducible inline reports. Re-verified under `CSP_ENFORCE=true` on the full E2E suite: **23/23 pass** and the enforcing server produced **no violation reports** (the single report in the log carried `"disposition":"report"` from a stale port-3101 page, which cannot come from an enforcing response).
- `middleware.ts` now enforces in production by default (`CSP_ENFORCE=false` opts back into report-only); development stays report-only because the Next dev overlay needs inline/eval. Re-verified with the default (no env var): header is `Content-Security-Policy`, E2E **23/23**, web build + lint clean.
- Remaining documented exception: `style-src 'unsafe-inline'`.

## Observability: metrics, probes, graceful shutdown (2026-12-18, verified)
- **Metrics:** dependency-free `MetricsRegistry` (`common/metrics.ts`) exposing Prometheus text format 0.0.4 at `GET /api/v1/metrics`: `http_requests_total{method,route,status}`, `http_request_duration_ms` histogram, `http_server_errors_total`, `resolveiq_database_up`, `process_uptime_seconds`, `process_resident_memory_bytes`, `nodejs_heap_used_bytes`. HTTP labels use the Express route **template** (bounded cardinality), never the concrete URL.
- **Access rule** (`metricsAuthorized`): with `METRICS_TOKEN` set the caller must present it (Bearer or `?token=`); without a token the endpoint is open in development and **404 in production**. Verified live: no token → 404, `Bearer probe-token` → 200.
- **Probes:** `GET /health` (backwards compatible), `GET /health/live` (process only), `GET /health/ready` (database check, **503** when unavailable so a load balancer stops routing).
- **Graceful shutdown:** `app.enableShutdownHooks()` → SIGTERM/SIGINT run module teardown (Prisma disconnect, SLA/retention timers cleared).
- Tests: 9 (`metrics.spec.ts`) for counter/gauge/histogram exposition, label sorting/escaping, per-series separation, `reset`, and the access rule.
- Verified: API build OK; **338/338 tests (37 suites)**; coverage **89.27 / 77.54 / 79.27 / 93.02** (thresholds met, exit 0); OpenAPI regenerated (98 paths, drift-clean); live probes and metrics endpoint checked. **Not committed.**

## DTO validation gap closure (2026-12-18, verified)
- Audited every DTO for fields that were effectively unconstrained after `forbidNonWhitelisted`:
  - `Risk.status` and `Risk.category` are now enums (`OPEN|MITIGATING|ACCEPTED|CLOSED`, `OPERATIONAL|SECURITY|COMPLIANCE|FINANCIAL|TECHNICAL`) matching the UI options, instead of free strings.
  - `AssignIncidentDto.teamId` and `OptIdDto.id` are `@IsUUID()` (were generic strings).
  - `AddTeamMemberDto.roleInTeam` (≤64) and `CreatePermissionDto.resource` (≤100) are length-capped.
  - `UpdateNotificationPrefsDto.preferences` is `@IsObject()` instead of `@Allow()` (any value).
- Tests: 3 new cases in `dtos.spec.ts` (enum rejection, UUID/length rejection, object preference).
- Verified: API build OK; **341/341 tests (37 suites)**; coverage **89.28 / 77.54 / 79.27 / 93.03** (thresholds met, exit 0); Playwright **E2E 23/23** against the rebuilt stack. **Not committed.**

## Real-Postgres integration tests: concurrency + rollback (2026-12-18, verified)
- New opt-in `integration-db.spec.ts`: runs against a real Postgres (skipped by default), refusing any DB whose name has no `integration` segment unless `CI=true` (so the dev DB can never be touched locally).
- Cases (4, all PASS on a migrated `resolveiq_integration`): two concurrent updates at the same `version` → exactly one wins and the loser is P2025 mapped to 409 by `conflictOrThrow`; a stale version can never overwrite a newer write; a transaction that throws leaves **no partial writes** (both rows absent); concurrent idempotency-key inserts → one wins, the loser gets P2002.
- CI: the build job runs it after `migrate deploy` + seed against the throwaway service DB.
- Verified: API build OK; integration **4/4 PASS**; default suite **341 passed / 4 skipped**; coverage unchanged **89.28 / 77.54 / 79.27 / 93.03** (thresholds met, exit 0). **Not committed.**

## Analytics visibility gate (2026-12-18, verified)
- **Gap found in review:** `AnalyticsService` applied the self-scope only to employees; agents and the `performance()` endpoint (which passed an empty user) could see global workload, team totals and recent activity, inconsistent with the incident list rule (agent = own/team/untriaged, manager = all).
- **Fix:** one async `visibility(u)` helper is now the single source of the rule for `overview`, `performance`, `scorecards`, `snapshot` and the `dashboard` alias. It is translated to both raw SQL (`visibilitySql`) and Prisma `where` (`visibilityWhere`), so the headline aggregate, trend, priority/status/category charts, agent workload, team workload, recent activity, scorecard cards and saved snapshots all obey it. Controllers now pass `@CurrentUser()` to `performance` and `scorecards`.
- **Tests (7 new, analytics 19/19):** agent scope includes own/team/untriaged with a user from another team excluded; an agent with no teams never emits `IN ()`; managers/admins stay unscoped; `performance()` forwards the caller; scorecards restrict cards to self/team members and rows/snapshots to visible incidents; snapshot reuses the scoped scorecards.
- Verified: API build OK; full suite **348/348 (37 suites)**, 4 opt-in DB tests skipped.

## AI engineering completion (2026-12-18, verified)
- **Dataset:** expanded from 100 to **304 labeled cases** across all six categories (≥30 each), with subcategory tags on the expansion set. Subcategory is an evaluation grouping, not a model output (the classifier taxonomy has no subcategory field).
- **Evaluation engine:** new pure `ai/ai-eval.ts` computes per-class precision/recall/F1, macro + weighted F1, the full confusion matrix, exact priority accuracy, priority-within-one-level (ordinal), severe recall, per-subcategory category accuracy and latency. Pinned by metric-math tests (perfect predictions, an exact confusion case, subcategory grouping).
- **Reproducible report:** `pnpm --filter @apps/api ai:eval` (`ai-eval.cli.ts`) writes `docs/performance/ai-eval-report.md` and `ai-eval-results.json` (dataset hash, metrics, optional provider comparison). `AI_EVAL_OLLAMA=1` runs the real Ollama comparison (valid answers, fallbacks, average generation latency); Ollama was unreachable during this run, so the committed report states that honestly instead of inventing numbers.
- **Measured heuristic baseline:** category **70.1%**, macro F1 **71.5%**, exact priority **45.1%**, within one level **91.8%**, severe recall **65.4%**. One principled matching improvement was made (word-boundary matching, "Wi-Fi"→wifi normalization, specificity weighting, no `drive`/`driver` collisions) and then measurement stopped to avoid tuning on the eval set. Floors in `ai-eval.spec.ts` sit below the measured baseline.
- **KB grounding:** recommendations query only `PUBLISHED` articles (drafts can never be suggested), rank by matched terms, expose `matchedTerms` + `groundedInKnowledgeBase`, and drop zero-match rows. Tested for draft exclusion, ranking and no-match behavior.
- **Explainability:** heuristic explanations now name the matched signals and severity, and state that the output is not a model output. Provider parsing was extracted to `parseClassification` (enum-case normalization, schema enforcement, null instead of throw) and the prompt to `classifyPrompt`, both tested.
- **AI endpoint authorization fix:** incident access is now asserted only when a request references a stored incident. Previously `assertAccess(db, u, undefined)` ran on free-text classify/chat/summarize/similar and on `GET /ai/predictions` without an incidentId, where Prisma ignores the undefined id and checks an arbitrary incident (wrong 403s for employees, or an unnecessary 404 on an empty DB).
- **Feedback outcomes:** `PATCH /ai/predictions/:id/feedback` accept/reject is covered by a new controller spec (owner, other employee denied, manager/admin override, 404) together with prediction-history scoping (non-staff only their own, staff all).
- **Safety:** existing injection suite plus new tests for timeout→fallback (abort after `AI_TIMEOUT_MS`), malformed/non-JSON/schema-invalid provider output, and the no-automatic-execution disclaimer.
- Verified: API build OK; full suite **365/365 (38 suites)**, 4 opt-in DB tests skipped.

## DevOps and deployment workstream (2026-12-18, verified locally)
- **Multi-stage production images.** Both Dockerfiles split into `deps` → `build` → `runner` with `--frozen-lockfile`, `pnpm deploy --prod` for a self-contained runtime (API 624 MB vs 2.16 GB), non-root `node` user, and `HEALTHCHECK`s. The web image uses Next `standalone` output (474 MB vs 2.2 GB), enabled only in Docker (`NEXT_STANDALONE=1`) because standalone symlinks fail on Windows without symlink privileges.
- **Prisma in the runtime image:** the generated client is pinned in the build stage and copied over the production postinstall stub (the prod image carries no Prisma CLI).
- **Production compose** (`docker-compose.prod.yml`): restart policies, API/web healthchecks, web waits for a healthy API, and one-off `migrate`/`seed` tools that use the Dockerfile build stage. `SEED_*` passwords are not demanded by ordinary compose commands; the seed script enforces them in production.
- **CI/CD:** CI now builds both images, scans them with Trivy (HIGH/CRITICAL, fixable), and validates the merged compose config. New `deploy.yml` publishes `api`/`web`/`migrate` images to GHCR, runs `prisma migrate deploy`, deploys over SSH, verifies readiness and rolls back to the previous tag on failure (gated by `DEPLOY_ENABLED`; never run here — no staging host).
- **Runbook:** image builds, compose stack, required deploy secrets, and the forward-only migration/rollback procedure are documented in `docs/deployment.md`.
- Evidence from the isolated `riqphase2` stack: fresh DB → 7 migrations → production seed guard → api+web healthy → web `/login` 200; rollback drill PASS; security-checks 22/22 against the containerized API. Not verified locally: Trivy scan and the deploy workflow.

## Frontend UX and accessibility workstream (2026-12-18, verified)
- **Dialog focus management was missing despite the comment claiming it.** `Modal` now: is labelled by its title (`aria-labelledby`), moves focus in (first form control, or the previous `autoFocus`), traps Tab/Shift+Tab, closes on Escape and backdrop click, restores focus to the trigger, and keeps a ref to `onClose` so re-renders while typing cannot steal focus. `ConfirmDialog` focuses Cancel first.
- **Form labelling:** `Field` binds one `label` to the control (`htmlFor`/`id`), announces errors with `aria-describedby` + `role="alert"`, and renders the required marker outside the label so the accessible name stays exactly "Title". `LookupInput` forwards `id`/`aria-*` to its select. `ErrorBox` is `role="alert"`, the search input has an `aria-label`, and `Sidebar` navigation is named.
- **List states:** `CrudPage` now distinguishes loading (skeleton), error (message + Retry) and empty, instead of showing "empty" on a failed request.
- **Responsive fixes (real overflow found at 375px):** the dashboard filter row was 121px too wide and the KB search row 122px too wide; both now wrap (`flex-wrap` + `max-w-full`).
- **Contrast/name fixes from the expanded axe run:** `service-requests` status select got an accessible name; secondary text on `notifications` and `settings` was darkened to pass 4.5:1.
- **Tests:** new `tests/e2e/ux.spec.ts` (5): keyboard-only sign-in → sidebar link → incident search; dialog focus-in/trap/Escape/restore; responsive checks at 375/768/1280 with horizontal-overflow assertions and drawer-vs-sidebar behaviour. The axe spec now covers 14 authenticated routes (was 6) plus the public auth pages.
- Verified: web build OK, `next lint` clean, full Playwright suite **27/27 PASS**.
- Remaining (not claimed): a manual keyboard/screen-reader walkthrough and screenshots per breakpoint; many admin pages still use the generic config-driven `CrudPage` form rather than bespoke domain forms.

## Observability and reliability workstream (2026-12-18, verified)
- **OpenTelemetry tracing (opt-in):** `tracing.ts` registers a Node provider with OTLP/HTTP export (or console export for local demos), parent-based ratio sampling, and HTTP/Express instrumentation. `tracing-bootstrap.ts` is the **first import** of `main.ts` so instrumentation patches the HTTP stack before it is loaded (a late start was observed to produce parentless DB spans and no HTTP span). Env: `OTEL_ENABLED`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_CONSOLE`, `OTEL_SERVICE_NAME`, `OTEL_TRACES_SAMPLER_ARG`.
- **API→DB correlation:** every Prisma operation is a child span (`prisma.<Model>.<action>`) with `db.system`/`db.operation.name`/`db.collection.name`/`db.duration_ms` only (no query values), plus a `db_query_duration_ms` histogram. Request and error logs carry `traceId`/`spanId`; responses expose `x-request-id`/`x-trace-id`. Live console trace observed: `POST /api/v1/auth/login` → `request handler` → `middleware - jsonParser` → `prisma.User.findUnique`, `prisma.LoginHistory.count`, `prisma.RefreshToken.create` under one trace.
- **Two real bugs found by running it, not by unit tests:** OTel 2.x removed `addSpanProcessor` (processors must be constructor options), and setting `x-trace-id` inside the response `finish` handler crashed the process (`ERR_HTTP_HEADERS_SENT`) — the header is now set before the response is sent.
- **Metrics improvements:** `http_requests_in_flight` gauge, `db_query_duration_ms` histogram with DB-specific buckets, `sla_breaches_total` counter in the SLA scheduler.
- **Alerts/dashboards:** `ops/prometheus/alerts.yml` (5 rules; `promtool check rules` → SUCCESS), `ops/prometheus/prometheus.yml` (`promtool check config` passes), `ops/grafana/dashboards/resolveiq-api.json` (9 panels) + provisioning, runnable via the new `observability` compose profile. Docs: `docs/observability.md`.
- **Reliability:** `shared-state.spec.ts` (Redis outage → memory fallback → recovery, expiry/cap); `shutdown.spec.ts` (retention interval+boot timeout, SLA interval cleared, Prisma disconnect).
- Verified: API build OK; full suite **378/378 (42 suites)**, 4 opt-in DB tests skipped; coverage thresholds met; compose config valid with the observability profile. Not executed: a live alert firing end-to-end in a running Prometheus/Grafana stack.

## Service-layer completion + architecture evidence (2026-12-18, verified)
- **ADRs:** `docs/adr/0001-0009` (monorepo, NestJS/Prisma/Postgres, cookie auth + rotation, DB-reloaded any-of permissions, single-organization boundary, controller→service ownership, advisory AI with fallback, optimistic concurrency + idempotency, observability). Index in `docs/adr/README.md`.
- **Extractions:** `TeamsController` → `TeamsService` (workload now two grouped queries instead of per-agent counts; missing team update → 404 not a Prisma 500; guarded delete maps P2025/P2003) and `RolesController` → `RolesService` (validated create, 404-checked permission update, assigned-role refusal + concurrent-assignment 409). Controllers are HTTP delegates again. New specs: teams 7, roles service 11; the controller spec keeps only the permission metadata.
- **Transaction boundary audit** (`docs/audit/TRANSACTION_BOUNDARIES.md`): two real fixes — the SLA breach event and its notifications are now one `$transaction` (a notification failure no longer loses the notice forever), and scorecard snapshots are written in one transaction (no partial history). The incident update→history non-atomicity and the cross-instance SLA-event race are documented as open debt with recommended fixes.
- **Consumer-driven contract:** `scripts/web-contract.mjs` extracts every `api/post/patch/del` path used by the web client and matches it against `docs/openapi.json` (dynamic segments as wildcards, `/api/v1` prefix normalized). Result: **61 distinct paths, 0 undocumented**. Wired into CI after the producer-side drift check.
- **Dependency rules enforced:** `architecture.spec.ts` (4 tests) asserts services never import controllers, `common/` never imports a feature module, and only modules wire controllers; `docs/architecture.md` documents the layering.
- Verified: API build OK; full suite **393/393 (46 suites)**, 4 opt-in DB tests skipped; coverage thresholds met.

## Scalability and production readiness workstream (2026-12-18, verified)
- **Distributed SLA scheduler:** the whole breach sweep now runs in one `$transaction` guarded by `pg_try_advisory_xact_lock` (transaction-scoped, safe with a connection pool, released on commit/rollback), so only one API instance records a breach at a time; metrics increment after commit. 4 scheduler tests (lock held elsewhere → no work, failure → no metric, existing breach skipped, event+notification atomic).
- **S3-compatible attachment storage:** new `attachment-storage.ts` abstraction — local filesystem default (unchanged behaviour and containment checks), S3 path-style object storage when `S3_BUCKET` is set, with an injected client for tests. Uploads go through `put`, downloads stream from `open` (the controller handles both). 7 tests; **live-verified against an S3 server in Docker**: upload via the API → stored as an object → download streamed back with identical content. Env documented in `.env.example` and compose.
- **Multi-instance verification** (`scripts/multi-instance-check.mjs`, two API containers + Redis): both instances healthy; the auth rate-limit window is shared via Redis (6th request **429** on either instance); the API stays up during a Redis outage and recovers; a session and incident created on instance A are readable on instance B; without Redis each instance keeps its own window (10 × 401 contrast). All checks PASS.
- **Load ladder** (`scripts/load-test-auth.mjs`, 300 mixed authenticated requests): 25/50/100 concurrency → 0 errors at every level, 69.6/82.9/97.7 rps, p95 916/1466/2276ms; analytics/overview remains the slowest path. Recorded in `docs/performance/benchmark.md` (single host, not a capacity promise).
- **Backup/restore:** pg_dump custom format → pg_restore into a scratch DB → 80 incidents and 41 users match the source; scratch DB dropped.
- Not done: Redis *failover* (needs a replica/second host) and explicit DB pool-size tuning (the load ladder exercised the default pool with zero errors).

## Documentation and portfolio workstream (2026-12-18)
- **One authoritative entry point:** `docs/PROJECT_GUIDE.md` (stack, layout, "where to read what" index, verified state, 5-command run, known boundaries). The README now has a Documentation section linking it and the key docs.
- **Fresh-machine walkthrough:** `docs/installation.md` rewritten (Node 20+ requirement corrected for Nest 11, pnpm via corepack, DB creation, `.env` in both locations incl. `MFA_ENCRYPTION_KEY`, schema/seed, verification commands, Docker path, Ollama, troubleshooting table).
- **API reference:** `docs/api-documentation.md` expanded with the cross-cutting conventions (cookie/bearer auth, CSRF, error shape, `{data,meta}`, validation, 409 concurrency, idempotency, rate limiting, probes/metrics) and an endpoint-group table; Swagger at `/api/docs` and the committed `docs/openapi.json` remain the generated sources.
- **Database documentation:** `docs/database-design.md` expanded with the storage conventions and a Mermaid ER diagram plus key-entity attributes verified against `schema.prisma`, a 40-model inventory by domain, and migration/backup notes.
- **Demo asset:** `docs/DEMO_SCRIPT.md` (timed 3–5 minute walkthrough + recording checklist). The video itself is not recorded here.
- Existing portfolio assets verified in place: 11 screenshots embedded in the README, case study, AI evaluation report, performance benchmark, security validation report, threat model.
- Verified: every local Markdown link in the guide/README/API/DB/demo docs resolves (script check); docs-only change after the last green runs (unit 401/401, E2E 27/27).

## Incident write-path atomicity (2026-12-19, verified)
- Closed the last OPEN row of `docs/audit/TRANSACTION_BOUNDARIES.md`: `IncidentsService.update/assign/setStatus/escalate` committed the guarded incident row before writing history (a history failure returned 500 with a committed update and a lost audit trail).
- The guarded row write and its history rows now run in one `$transaction` (`IncidentsService.tx()`); notifications and `AuditService.log` stay after commit by the same rule used elsewhere. The P2025→409 mapping still happens outside the transaction, so a lost race has no side effects.
- Tests: 3 new in `incidents/incidents.service.spec.ts` (tx ordering begin→update→history→commit; history failure rejects and skips audit; assign/status/escalate each transactional). Full suite **404/404** (47 suites + 1 skipped, 4 opt-in DB tests skipped), coverage thresholds met (exit 0); API build OK; live probes re-run (smoke, security-checks 22/22, idempotency, version).

## Review remediation: backend correctness + CI config (2026-12-19, verified)
- **SLA sweep starvation:** the breach query now filters `slaEvents: { none: { type: "RESOLUTION_BREACH" } }` and orders by `resolutionDueAt, id`, so the `take: 50` batch can never re-read the same incidents forever. The advisory-lock transaction is unchanged. Tests: query shape + a 120-incident multi-tick simulation asserting exactly one breach per incident.
- **Notification preferences:** the fallback now applies to the awaited row (`await findUnique(...) ?? default`) instead of the always-truthy Promise. New spec: stored row and default row.
- **AI trends:** the category aggregation now also filters `deletedAt: null`, matching the 30-day counts. Spec asserts the filter on both counts and the groupBy.
- **SLA compliance:** computed with one SQL aggregate (`count(*) FILTER`) instead of loading every resolved incident into Node. Spec asserts the raw query is used and `findMany` is not.
- **CI config:** the E2E job installs `chromium firefox webkit` (the three configured Playwright projects); root `engines.node` corrected to `>=20`.
- Verified locally: full API suite **409 passed / 4 skipped** (48 suites passed + 1 skipped), coverage thresholds met on Node 24 and Node 22 (`test:coverage` exit 0; statements 88.82, branches 74.64, functions 80.58, lines 93.36); API build OK. Playwright E2E not run here. GitHub run #89's coverage-step log is admin-only; the failure was not reproducible locally and needs a CI re-run.

## Cross-browser E2E matrix (Milestone 1, 2026-12-19, verified)
- Playwright now runs **Chromium + Firefox + WebKit** (`playwright.config.ts` projects; CI already installs all three). Full suite serial: **107 passed, 1 skipped, 0 failed** in 6.4 min against API :4000 + web :3000.
- Root cause of the initial 24 WebKit failures (60s timeouts): WebKit hydrates several seconds after `load` on this host and clicks before hydration are silently dropped. Fixed with a `data-hydrated` marker set in `Providers` and a shared `tests/e2e/helpers.ts` that waits for it (no arbitrary sleeps).
- New `tests/e2e/workflows.spec.ts` (8 scenarios): admin SLA/roles/teams/audit-log pages, notifications, profile + active sessions, analytics/scorecards, problem/change registers, incident status/priority filters, public auth forms, logout. It caught a real a11y bug: unassociated labels on `/forgot-password` and `/reset-password` (fixed with `htmlFor`/`id`; both pages added to the axe scan).
- One documented skip: WebKit does not Tab to links by default (Safari convention unless Full Keyboard Access is enabled); the link-navigation keyboard test runs on Chromium/Firefox.
- Tracker for the remaining 10/10 program milestones: `docs/MILESTONES_10_10.md`.

## CI coverage failure root cause (2026-12-19, verified)
- CI had been red at `test:coverage` since run 65 (~17 s into the step, not a full-suite failure). Reproduced under Linux Node 22 (WSL): `attachment-storage.spec.ts` failed only on POSIX. `"..\\escape.txt"` is an ordinary in-root filename on Linux, so the containment check accepted it and `open` threw `ENOENT` instead of `AttachmentPathError`; on Windows the backslash is a separator and the test passed.
- `LocalAttachmentStorage.resolve` now normalizes backslashes to separators before the containment check, so traversal is rejected identically on Windows and POSIX.
- Verified: targeted spec **7/7 on Windows and 7/7 on Linux** (WSL, Node 22); full suite **409 passed / 4 skipped**, coverage thresholds met (exit 0). The CI coverage step now tees its output to `api-test.log` and uploads it as an artifact on failure, since GitHub job logs require admin access.

## Green CI pipeline (2026-12-19, verified)
- **Run #104 (`58f91ec`) is fully green**: `build` (coverage thresholds), `docker` (both images built + Trivy HIGH/CRITICAL gate), `e2e` (Playwright Chromium/Firefox/WebKit matrix). Run: `https://github.com/nagasreealekhya-blip/resolveiq/actions/runs/50487166135`.
- Blockers removed to get there: POSIX backslash traversal in attachment storage (the 17 s coverage failure), an unresolvable `trivy-action@0.28.0` tag, a post-login navigation race in the E2E helpers, and a 768px knowledge-base overflow.

## Frontend accessibility pass (2026-12-19, partial)
- Shared primitives fixed: `Button` forwards ARIA props; CRUD tables gained a caption and `scope="col"` headers; row actions are named per record; submit errors render inside the dialog (they were announced behind the overlay); the lookup-selector error uses `role="alert"`.
- `docs/ACCESSIBILITY.md` records the automated evidence (axe on public + 14 authenticated routes, keyboard-only flows, dialog focus trap/restore, 375/768/1280 overflow) and the remaining gaps.
- Verified: web `next build` OK. Not done: manual screen-reader review, bespoke admin forms, full WCAG 2.2 AA audit.

## AI classifier severity rules (2026-12-19, verified)
- The documented heuristic now recognises outage/scope language ("no internet", "all staff", "dirty shutdown", "disk is full"…), security-compromise events (malware, leaked credentials, stolen data, critical CVE, public bucket…) and business-critical asset failures (RAID, SMART, server room, power supply, POS…).
- A nuisance rule likewise covers single-user, non-blocking issues (cosmetic or degraded, user keeps working).
- Re-ran the 304-case evaluation (`pnpm ai:eval`, floors pass): **CRITICAL recall 27.0% → 100% (37/37)**, precision 90.9% → 97.4%; **LOW recall 17.2% → 72.4%**; priority exact **45.1% → 62.8%**, within one level **91.8% → 97.7%**, severe recall **65.4% → 75.9%**. Category metrics unchanged (70.1% accuracy, 71.5% macro F1).
- Full API suite **409 passed / 4 skipped**; report regenerated at `docs/performance/ai-eval-report.md`.

## Notifications service extraction (2026-12-19, verified)
- `NotificationsController` (18 lines, 7 DB calls) now delegates to `NotificationsService` (list, unread count, mark read/all, preferences, delete); the module provides it and the spec targets the service (2 preference tests). API build OK; misc + architecture specs **16/16**.

## Three-browser E2E green in CI (2026-12-19, verified)
- Run #115 (`d496c11`) is fully green: `build` (409 unit tests + coverage gate), `e2e` (the full Playwright Chromium/Firefox/WebKit matrix), and `docker` (both images built + Trivy HIGH/CRITICAL gate). The E2E failures in runs 107-112 were two locators that the accessible-name improvements had made ambiguous; both were fixed and verified locally before the green run.

## Service-catalog extraction + controller/Prisma ratchet (2026-12-19, verified)
- `ServiceCatalogController` (12 inline DB calls) now delegates to `ServiceCatalogService`; the permission-metadata spec stays on the controller and the behaviour tests moved to the service spec.
- `architecture.spec.ts` gained a ratchet rule: controllers may not call `this.db` unless listed in an explicit debt ledger (10 remaining after this extraction). A new controller fails immediately; the ledger can only shrink.
- API build OK; service-catalog + architecture specs **14/14**.

## Architecture completion: controller/Prisma ratchet (2026-12-19, verified)
- Every controller now delegates to a service: notifications, problems, service-catalog, categories, priorities, permissions, audit-log reads, infrastructure, service-request flows, AI endpoints and MFA guards were extracted, and finally the auth flows (register, login, MFA verify, logout, profile, sessions) moved into `AuthService`.
- `architecture.spec.ts` fails if any controller calls `this.db`; the allowlist is now **empty**.
- Each extraction was built and tested locally before push; CI runs #120, #123 and #124 were green.

## Hardening pass: password-change revocation + atomic TOTP replay (2026-12-19, verified)
- `AuthService.changePassword` now writes the new password and revokes every live refresh token in one `$transaction` (bcrypt runs outside it), matching reset-password; a wrong current password writes nothing. Auth tests updated: revocation asserted, no refresh-token write on failure.
- `MfaService.verify` now claims the TOTP counter with a conditional `updateMany` (`lastUsedCounter` null or `< counter`): of two concurrent submissions of one code exactly one succeeds and the loser is rejected as a replay instead of both minting a session. New race test.
- Doc drift fixed: README/PROJECT_GUIDE test counts, the stale CSP comment in `apps/web/middleware.ts`, and the `changePassword` row in `docs/audit/TRANSACTION_BOUNDARIES.md`.
- Verified: targeted specs 40/40; full suite **440 passed / 4 skipped** (59 suites); coverage **88.3 / 73.17 / 81.58 / 92.03** (thresholds met, exit 0); API build OK.

## E2E coverage completion (2026-12-19, verified)
- New specs close the Milestone 1 remaining list: `auth-roundtrip.spec.ts` (register → forgot-password → reset with the dev token → old password rejected → new password login → cleanup), `attachments.spec.ts` (upload a text file to an incident, download it and compare bytes), `rbac-edit.spec.ts` (admin creates a role, grants a permission in the grouped picker, reopens to confirm persistence, deletes it via the API), `visual.spec.ts` (cross-browser screenshots at 375/768/1280 attached under `test-results/`).
- **Real bug found and fixed:** the forgot-password page posted `{email,password:"x"}` while `ForgotDto` accepts only `email`; with `forbidNonWhitelisted` the API answered 400, so resetting a password from the UI never worked. The page now sends `{email}` and the round-trip spec proves the whole flow.
- Verified: final full matrix run **exit 0** (126 tests: 122 passed + 3 retried-green, 1 skipped). Across repeated runs this host produced only 60-second timeout flakes (WebKit hydration, an axe scan, navigation/screenshot); every failed test passed on rerun and no assertion failed. Unit suite unchanged (440 passed / 4 skipped).

## Admin forms + accessibility coverage (2026-12-19, verified)
- `/admin/sla` is now bespoke instead of the generic CRUD form: grouped fieldsets (Basics / Targets / Applies to), business-hours help text, inline validation (required name, whole-number minutes, resolution ≥ response), explicit nulls so clearing an optional field works, per-record action names and confirm-on-delete for policies and holidays.
- Firefox's axe run caught a real issue: the horizontally scrollable audit-log table had no keyboard access. `Card` now forwards extra props (the same class of fix as `Button`), and the audit region is `role="region"` + `aria-label` + `tabIndex=0`, with a caption and `scope="col"` headers.
- A contrast violation on the new SLA page (`slate-500` at 4.34:1 on the app background) was fixed by darkening the secondary text.
- `a11y.spec.ts` now also scans 8 admin back-office routes (with a 180s budget for many-page scans); `sla-admin.spec.ts` covers policy/holiday CRUD, inline validation and clearing an optional field.
- Verified: a11y 3/3 specs × 3 browsers; SLA spec 3/3 browsers; full matrix exit 0 (132 tests: 129 passed + 2 retried-green timeouts, 1 skipped). Web build OK.

## Nightly load gate (2026-12-19, verified locally)
- `scripts/load-test-auth.mjs` now accepts `BUDGET_P50_MS` / `BUDGET_P95_MS` / `BUDGET_P99_MS` / `MAX_ERROR_RATE`. On a breach it prints `BUDGET FAIL` and exits non-zero; without budgets the output is unchanged. It sets `process.exitCode` instead of calling `process.exit`, because exiting with open fetch handles aborts inside libuv on Windows (`Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)`), which would mask the real exit code.
- New `.github/workflows/load-nightly.yml`: daily at 03:00 UTC (or manual dispatch with concurrency/request inputs) against a seeded Postgres service and the compiled API, uploading the JSON report as an artifact.
- Verified locally against the running API: generous budgets → `BUDGET PASS`, exit 0; a 1 ms p50 budget → `BUDGET FAIL: p50 … > 1ms`, exit 1.
- Budget rationale recorded in `docs/performance/benchmark.md` (single-runner regression ceilings, not capacity promises).

## Fresh-clone setup verification (2026-12-20, verified)
- Ran the documented walkthrough from a clean tree instead of the long-lived dev checkout: a detached git worktree with no `node_modules`/`dist`, a brand-new `resolveiq_installcheck` database, and a minimal `.env` in both documented locations.
- Steps: `pnpm install --frozen-lockfile` (41s) → `db:generate` → `prisma migrate deploy` (all 7 migrations) → `db:seed` → API build → boot. `/health` returned `database:up` and an admin login returned 201.
- **Gap found and fixed:** the per-app quick start never built `@resolveiq/shared`, so a fresh clone failed at runtime with `Cannot find module ...shared/dist/index.js` even though `tsc` had succeeded. README, PROJECT_GUIDE and installation.md now include the shared build step.
- Cleanup: the scratch database was dropped and the worktree removed. This is a clean-clone run on this host, not a different physical machine.

## Completion pass (2026-12-20, verified)
- Baseline on branch `complete/final-pass` from clean `3997486`, recorded in `docs/verification/baseline-2026-12-20.md`: build OK, lint clean, unit 440 passed / 4 skipped, coverage 88.3/73.17/81.58/92.03, security-checks 22/22, Playwright 131 passed / 1 skipped across 3 browsers, smoke PASS, health 200.
- Real-Postgres integration suite executed (not skipped) against scratch DB `resolveiq_integration` (7 migrations deployed): 4/4 PASS - concurrency winner + P2025, stale-version rejection, transaction rollback, idempotency-key race.
- Coverage gaps closed: `notifications.service.ts` 40.9% -> 100%, `service-requests.service.ts` 58.3% -> 100%, `changes.service.ts` 65.8% -> 96.2%, `sla.service.ts` 75.5% -> 98.1%, `email.service.ts` branches 47.8% -> 91.3%, `ai.controller.ts` branches 26.3% -> 89.5%, `attachment-storage.ts` branches 31.3% -> 100%. Global coverage 88.3/73.17/81.58/92.03 -> **91.95/80.69/85.43/95.31** (491 tests passed, 4 opt-in skipped; thresholds 86/69/70/91, exit 0).
- Architecture: the documented "remaining inline-logic controllers" debt is resolved - `grep this.db this.prisma` across all controllers returns nothing (each module is controller -> service; `architecture.spec.ts` ledger empty).
- AI methodology: `splitDataset` (deterministic, hash-keyed, order-independent) added to `ai-eval.ts`; the report now also quotes a held-out test half (n=118: category 69.5%, macro F1 69.7%, exact priority 60.2%) so future heuristic tuning is measured on dev only. 9/9 eval tests.
- AI comparison recorded: Ollama was started on this host and `AI_EVAL_OLLAMA=1` ran with qwen2.5:3b (3 cases, AI_TIMEOUT_MS=120000): 3/3 valid answers, 0 fallbacks, average generation **45.5 s** - real evidence for why interactive use falls back to the heuristic here. Small sample, so no quality claim beyond latency/fallback.
- Frontend: the web API client sends an `Idempotency-Key` on POSTs (one key per call, reused by the internal 401-refresh replay; non-opt-in routes ignore it), and approve/reject buttons disable while a decision is in flight (SR list, changes, manager approvals).
- AI tuning attempt under the new protocol: a batch of domain-term additions plus richer morphology raised the **dev** half 70.4% -> 91.4%, but the untouched **test** half dropped 69.5% -> 67.8%; morphology alone also dropped test to 67.8%. Per the held-out rule nothing was shipped - the heuristic is unchanged. (The huge dev jump vs a test regression is the overfitting signal the split exists to catch; with 118 test cases small deltas are noisy, so only changes that do not regress test are accepted.)
- Load regression gate re-run on the final build (25 concurrency x 200 mixed requests, budgets 2000/5000/8000 ms + 1% error rate): **BUDGET PASS** - 0 errors, p50 169 ms, p95 1769 ms, p99 2325 ms, 61.9 rps; `/analytics/overview` slowest (742 ms avg). Local single-runner smoke, not a capacity claim.
- Docker: engine unavailable on this host (Docker Desktop not installed) - stack not run; `docker compose config` validates with the required envs. Recorded honestly, not claimed as verified.
- Live probes against the running API (in addition to security-checks/smoke/E2E): permission-matrix **PASS** (role x endpoint), version-probe **PASS** (guarded update increments, stale replay P2025 -> HTTP 409, row unchanged), idempotency-probe **PASS** (same key replays the response, same key + different payload 409, no key executes normally), web-contract **PASS** (69 API paths used by the web client, all 98 documented, 0 undocumented).

## Bundle A hardening (2026-12-20, verified)
- **Performance:** `/analytics/overview` now caches its payload in shared state (Redis when `REDIS_URL` is set, else in-memory) for `ANALYTICS_CACHE_TTL_MS` (default 15000, `0` disables). The key includes caller id, sorted roles and every filter (`from/to/days/teamId/priority/status`) so one user's scoped result can never be served to another; staleness is TTL-bounded by design (no cross-service invalidation). Measured on `load-test-auth.mjs 25 200` (one run each): p95 1769 -> **1324 ms**, p99 2325 -> **2067 ms**, 0 errors (p50 moved 169 -> 287 ms in these single runs - variance, not a claim). 5 cache tests added (hit, per-user isolation, role/filter keying, disable, corrupt entry); analytics suite 22/22. Numbers in `docs/performance/benchmark.md`.
- **Frontend:** new `tests/e2e/visual-regression.spec.ts` asserts pixel baselines (`toHaveScreenshot`) for the four static public auth pages at 375/768/1280 (12 baselines, chromium only). Opt-in via `VISUAL_REGRESSION=1` because baselines are renderer/OS specific (Playwright platform-suffixes them), so a Windows-generated set must not gate the Linux CI job; authenticated pages stay attached-evidence because they render live data. Generated and re-verified: **12/12 pass** on a second run.
- **Ops:** `ops/k8s/` adds Kubernetes manifests (namespace, ConfigMap, Secret template, API/web Deployments with `/health/live` + `/health/ready` probes and hardened securityContexts, Services, Ingress, HPAs, PDBs, RWX uploads PVC, kustomization + README). Static validation: `kubectl kustomize ops/k8s` renders **12 resources** (no cluster on this host, so a real apply is not verified); merged `docker-compose.yml + docker-compose.prod.yml` config is valid with the required envs.
- **Testing (mutation):** Stryker + Jest runner added (`apps/api/stryker.config.json`, scripts `mutation` / `mutation:dry`, nightly/manual `.github/workflows/mutation-nightly.yml` with a JSON report artifact). Full run over `sla.service.ts` + `changes.service.ts`: **mutation score 62.27%** (203 killed, 118 survived, 5 no coverage, 0 timeouts/errors, 13.5 min) - `sla.service` 70.00%, `changes.service` 57.14%. The survivors exposed weak assertions (e.g. the recalc test never asserted the `where`/`version` it sends), so those were strengthened: `sla.service` re-ran at **75.38%**, and after the same treatment `changes.service` re-ran at **78.57%** (154 killed, 42 survived, 0 no coverage). Remaining survivors are mostly equivalent mutants on mocked call arguments - recorded as follow-up, not claimed as done.
- **Docs reconciliation (external review, Priority 4):** `architecture.md` no longer claims the SLA scheduler needs coordination (it already runs each sweep under `pg_try_advisory_xact_lock`); ADR 0006 no longer permits inline CRUD controllers (the architecture-test ledger is empty); README states the measured AI quality (70.1% category / 62.8% exact priority) instead of feature names only; `PROJECT_GUIDE`, `testing.md` and `PORTFOLIO_CASE_STUDY` counts refreshed to 496 unit / 132 E2E / coverage 91.99-80.7-85.45-95.33; dated reports remain banner-marked snapshots.

## AI benchmark harness (2026-12-20, verified)
- New `apps/api/src/ai/ai-benchmark.ts` (pure: `percentile`, `summarizeLatency`, `fromReport`, `rankModels`, `benchmarkTable`) + `ai-benchmark.cli.ts` (`corepack pnpm --filter @apps/api ai:bench`). It compares the heuristic with every installed Ollama model on the **same deterministic held-out test subset**, driving the shipped `ollamaChat`/`parseClassification` path, and records category accuracy, macro F1, priority exact/within-one-level/severe recall, latency p50/p95/max and resident model memory (`/api/ps`), unloading each model after measurement. Timeout or schema-invalid answers are scored as the heuristic fallback the user would actually see.
- Selection rule is encoded, not eyeballed: usable models first (a model that never produced a valid answer is scored entirely as the fallback, so it can never be called "best"), then highest macro F1, then lower p95, then lower memory; unavailable models always rank last, and the report states whether the best model's p95 meets the **5 s interactive budget**. Reports: `docs/performance/ai-benchmark-report.md` + `ai-benchmark-results.json`.
- Tests: `ai-benchmark.spec.ts` **13/13** (percentile edge cases/clamping, latency summary, report mapping, ranking + tie-breaks + unavailable-last + zero-valid-unusable + no input mutation, table rendering incl. "not installed" instead of fake 0% rows).
- Verified: API build OK; full suite **513 passed / 4 skipped** (exit 0). Measured on this host (Ollama 0.40.22, 10 held-out cases):
  - heuristic: macro F1 100%, <1 ms.
  - `qwen2.5:3b`: macro F1 95.5%, 7/10 valid, p95 **15.7 s**, 1957 MB.
  - `qwen2.5:1.5b`: macro F1 53.3%, 7/10 valid, p95 **8.3 s**, 1032 MB.
  - `qwen2.5:0.5b`: **0/10 valid** (every answer fell back), p95 2.0 s, 425 MB - fast but unusable.
  - Ollama offline: the harness exits 0 and writes an honest heuristic-only report.
- Conclusion: no model is both usable and within the **5 s** interactive budget on this CPU, so the heuristic remains the interactive path - evidence rather than an assumption. Re-run the harness on faster hardware before switching models.

## Extended accessibility coverage (2026-12-20, verified)
- `a11y.spec.ts` extended beyond the original 26 route scans: manager/agent/employee role pages, `/admin/dashboard`, `/admin/settings`, `/infrastructure`, `/ai-risk`, `/service-scorecards`, `/incidents/new`, `/my-incidents`, `/`, and the incident + KB article detail pages (detail ids resolved via the API with the session cookie, since KB articles expand inline with no list link). **8/8 specs pass in Chromium, zero violations.**
- Real findings fixed: `text-slate-500` on the slate-100 app background was 4.34:1 → `text-slate-600 dark:text-slate-400`; `text-slate-400` on white cards was 2.56:1 → `text-slate-500` on light surfaces (the sidebar keeps slate-400 because its background is dark); the unread badge was 3.05:1 → `bg-red-600 text-white`; incident detail had **critical** unlabeled controls (attachment file input, priority/category selects) now named.
- Still open (documented in `docs/ACCESSIBILITY.md`): manual screen-reader review (NVDA) and a full WCAG 2.2 AA audit - axe cannot judge focus order or announcement quality.

## AI model sweep for interactive latency (2026-12-20, measured)
- `ai:bench` on 12 held-out cases for `qwen2.5:0.5b/1.5b/3b`: 0.5b p95 ~2.5 s but only 1-2/12 schema-valid answers (fast because it mostly falls back); 1.5b ~7.0-7.9 s at 8-9/12 valid; 3b p50 ~14.9-15.1 s at 7-8/12 valid. The heuristic is 100% valid and sub-millisecond.
- Ranking rule hardened: a model must answer **≥50%** of cases with schema-valid output before its metrics count as model quality (`isUsable` in `ai-benchmark.ts`, 3 new tests). A 1/12-valid model with a perfect score is the fallback's score, not the model's.
- **No model is both usable and within the 5 s p95 budget**, so the heuristic remains the interactive path. Report: `docs/performance/ai-benchmark-report.md`.
- Run-to-run variance is documented rather than hidden: 3b p95 was 17.5 s in one run and 607 s in another (a single outlier). A direct probe with `AI_TIMEOUT_MS=2000` returned in 2015 ms, so the abort does bound a call; the outlier is host variance from a run spanning idle periods, and no conclusion depends on it.

## Demo environment + multi-tenancy spike (2026-12-20, verified)
- **Demo dataset:** `prisma/seed-demo.ts` (script `db:seed:demo`) layers a deterministic dataset on the base seed: 120 incidents across 120 days in every status/priority, comments, internal notes, history, notifications, 14 assets, 8 risks (scores from the shipped `scoreRisk`), 6 service requests and 5 published KB articles. It adds extra demo users (`nina.ops`, `sam.employee`, `raj.employee`, `linda.manager`) with a dev-only default password (`SEED_DEMO_PASSWORD` overrides it). The seeded PRNG and `DEMO_BASE_DATE` (default: today 00:00 UTC) make it reproducible; an existing `DEMO-` asset marker makes a second run a no-op.
- **One-command reset:** `scripts/demo-reset.mjs` loads `.env`, refuses `NODE_ENV=production` and any database whose name contains `prod`, requires the database name to contain `demo` unless `--force`, then runs `prisma migrate reset --force --skip-seed` + base seed + demo seed.
- **Verified on scratch DB `resolveiq_demo`:** two consecutive resets produced an identical fingerprint - 120 incidents, 14 assets, 8 risks, 88 comments, 311 history rows, incident-content hash `fbd8cb9f5c50af68` both times. The database was left in place for the demo walkthrough.
- **Multi-tenancy spike:** `docs/adr/0010-multi-tenancy.md` records the proposed shared-DB/RLS design, the rejected alternatives and the revisit triggers. Design only - no production code or schema changed (ADR 0005 still stands).

## Mutation testing depth (2026-12-20, measured)
- `pnpm --filter @apps/api mutation` (Stryker, 2 services, 326 mutants, 13m51s): **77.91%** overall - `changes.service.ts` **78.57%**, `sla.service.ts` **76.92%** (250 killed, 70 survived, 4 timeouts, 2 no-coverage; break threshold 60 passes).
- Most survivors are equivalent or near-equivalent mutants on mocked Prisma call arguments (e.g. `select`/`include` shapes that the mock ignores). The meaningful non-equivalent survivors are recorded as follow-up: no assertion that `changeApproval.createMany` receives the mapped approver rows, no assertion of the `where` clauses on approval reads, a surviving `isAdmin(u) && !mine` → `||` mutant, and missing coverage of `resolutionMinutes` coercion on SLA policy update.
- Not claimed: a higher score. Killing those survivors requires the assertion-strengthening pass and a re-run.

## Mutation re-measurement after the assertion pass (2026-12-20, measured)
- Strengthened `changes.service.spec.ts` / `sla.service.spec.ts`: exact `changeApproval.createMany` rows (one and two approvers), approver eligibility filter, approval read scopes, an admin-with-a-pending-row case (distinguishes `isAdmin && !mine` from `||`), SLA `resolutionMinutes` coercion and the recalc version guard.
- Re-run (`stryker run --concurrency 4`): **83.74% overall** (was 77.91%) - `changes.service.ts` **87.76%** (was 78.57%), `sla.service.ts` **77.69%** (was 76.92%); 270 killed, 52 survived, 3 timeouts, 1 no coverage. Full unit suite 548 passed / 4 skipped afterwards.
- Remaining survivors are mostly `ConditionalExpression` mutants on allowlist/default guards (`if (dto.x !== undefined)` → `true`, `if (q.status)` → `true`), which need assertions on the *absence* of a field. Recorded as follow-up; no higher score is claimed than the measured one.

## AI priority severity pass, tuned on dev only (2026-12-20, verified)
- **Motivation:** exact priority was 63.2% with a one-sided error - MEDIUM predicted as HIGH (33 dev cases; HIGH→MEDIUM 10). Severity came from category base + keyword hit, so a single-user degraded symptom scored like a service outage.
- **Change:** three documented signals now adjust severity after the keyword rules: `FAILURE_RISK` (hardware-death / data-loss / exfiltration wording is never below HIGH), `MULTI_USER` (blocks the single-user downgrade), and `SINGLE_USER`/`DEGRADED` (a one-person, workable symptom is MEDIUM unless widespread or already CRITICAL). No learned weights; the rule table is unchanged.
- **Protocol:** tuning used the dev half only (186 cases). After stopping, the untouched test half was quoted: overall exact priority **63.2% → 67.4%**, within one level 97.0% (unchanged), severe recall **82.0% → 83.5%**; dev **65.6% → 71.5%**; held-out test **59.3% → 61.0%**, within one 97.5%, severe 76.0% (unchanged). Category accuracy unchanged (82.2%).
- **Honest caveat:** dev rose 5.9pp while test rose 1.7pp - the overfitting signal the split exists to catch. The change is kept only because the rule was "accept iff test does not regress"; no further tuning was done after seeing the test number. 5 new unit tests pin the severity behaviour; full suite **553 passed / 4 skipped**, API build OK. Report regenerated in `docs/performance/ai-eval-report.md` (+ `.json`).

## Workflow executor retry semantics (2026-12-20, verified)
- Found and fixed: retry attempts were cumulative across a rule's actions (a successful retry earlier could make a later failure look exhausted), and the `FAILED` status was unreachable because even permanent configuration errors were retried three times.
- `PermanentActionError` now covers missing incident context, unknown actions, invalid params and missing manager targets: one attempt, run status `FAILED`. Transient DB/email failures still retry `MAX_ATTEMPTS` and end `DEAD_LETTER`. 2 new tests (permanent error, and per-action status after an earlier retry); workflow suite 16/16; full suite **555 passed / 4 skipped**; API build OK.

## Real-Postgres integration tests run locally (2026-12-20, verified)
- The four opt-in tests in `common/integration-db.spec.ts` had always shown as skipped on this host. Against the migrated scratch DB `resolveiq_integration` they now run: **4/4 pass** (concurrent version race → exactly one winner + P2025→409, stale write rejected, transaction rollback leaves no partial writes, idempotency-key insert race).

## Fresh-DB E2E matrix + mobile accessible-name fix (2026-12-20, verified in subsets)
- Full three-browser matrix on a freshly migrated + seeded `resolveiq_e2e` DB: **139 passed / 37 skipped / 13 failed**. The failures were diagnosed rather than accepted.
- **Real bug fixed:** the command-palette trigger hid its text below `sm` while the icon is `aria-hidden`, so on mobile widths the button had **no accessible name** (axe at desktop width cannot catch it). `CommandPalette.tsx` now always renders "Search"; the 9 mobile tests pass **9/9** on chromium/firefox/webkit afterwards.
- 3 of the remaining 4 failures passed on targeted re-run. `mfa.spec.ts` passes serially in ~46 s but exceeded Playwright's 60 s default under parallel workers; the spec now sets a 120 s budget and passes again.
- Clean re-run after the fixes (fresh DB, 3 workers): **149 passed / 37 skipped / 3 failed** (8.3 min). The 3 failures were hydration/render timeouts (no assertion failures) and passed serially on re-run (**10/10**, 32.6 s). Honest caveat: the suite is timing-sensitive on this host under parallel load; 37 skips are the opt-in pixel baselines plus the documented WebKit Tab-to-links case.

## Automated restore verification (2026-12-20, verified)
- New `scripts/restore-verify.mjs` (`pnpm db:restore-verify`): dumps the configured database with `pg_dump`, restores it into a scratch `resolveiq_restore_*` database (name-guarded, dropped afterwards), and compares row counts for 15 key tables. It never prints credentials and refuses any non-scratch target.
- Verified on `resolveiq_fresh`: 767 KB dump restored, 15/15 tables identical (e.g. `Incident` 182, `AuditLog` 5073), **RESTORE VERIFY PASS**.

## Verification hardening: cross-zone boundaries + full authorization matrix (2026-12-20, verified)
- `scripts/boundary-check.mjs` (wired into the CI build job): fails if the web app imports API source, `packages/shared` depends on an app, or E2E tests import API internals. Three injected violations were caught and then removed; the clean run scans 516 files. It caught its own first gap too (side-effect imports), which was fixed.
- `scripts/permission-matrix.mjs` extended from 20 to 32 GET endpoints × 4 roles, adding the v1.0 surfaces (timeline, workflows, workflow runs, AI evaluation) and the SLA, scorecard, performance, dashboard, sessions, KB-category and prediction routes, plus unauthenticated checks for the new endpoints and a dynamic **timeline IDOR probe** (admin 200, employee 403 on another user's incident).
- Two initial "failures" were my wrong expectation, not a defect: the SLA GETs are any-of `sla:read`/`incidents:read`, so every role that can read incidents is allowed by design - the matrix now documents that.
- Result: **PERMISSION MATRIX PASS**, exit 0.

## Observability default hardening (2026-12-20, verified)
- Grafana's admin password no longer falls back to `admin`: `GRAFANA_PASSWORD` is now required by compose interpolation, so a misconfigured observability stack cannot come up with a known password.
- Verified: `docker compose config` exits 0 with it and fails fast naming the missing variable without it; CI's compose validation supplies it.

## Command palette / global search (2026-12-20, verified)
- The header search box is now a **Ctrl+K / Cmd+K command palette**: role-filtered page navigation (reusing the sidebar nav list) plus debounced incident and knowledge-base results from the existing permission-scoped endpoints - deliberately no second authorization path. Arrow keys + Enter, focus-trapped dialog, combobox/listbox/option semantics.
- The axe run caught a real issue in the new trigger: its visible text was not part of its accessible name (`label-content-name-mismatch`). Fixed by deriving the name from the content instead of an `aria-label`.
- The shared E2E login helper now waits on the palette trigger (the old search input is gone), and the keyboard-only spec drives the palette end to end.
- Verified: web build + lint clean; `ux.spec` 6/6 and `a11y.spec` 8/8 on Chromium; the affected specs (`visual`, `resolveiq`, `ux`) **23/23** serially. A parallel full-matrix run produced 15 **timeout-only** flakes (hydration/page setup, no assertion failures) - the documented host-timing class - and the serial rerun passed.

## AI Intelligence 2.0: evaluation dashboard (2026-12-20, verified)
- `GET /ai/evaluation` serves the same pure engine as `ai:eval` and the Jest floors: the full 304-case set plus the deterministic dev/test split (overall / dev / held-out test), with per-class P/R/F1, confusion matrix, priority ordinal metrics, severe recall and latency. Allowed with `ai:use` or `analytics:read`.
- New `/ai-evaluation` page renders the three summaries, the per-class table, the confusion matrix and the top misclassified examples (tables have captions and column/row scopes).
- Verified: ai.service spec 21/21; API + web builds OK; web lint clean; E2E workflows spec 9/9 on Chromium (the page loads for an admin); OpenAPI regenerated (103 paths, drift-clean).

## Workflow automation engine + admin UI (2026-12-20, verified)
- **Models:** `WorkflowRule` (allowlisted trigger/conditions/actions JSON, enabled, version) and `WorkflowRun` (status, attempts, depth, unique idempotency key, per-action log, error). Migration `20261220170000_add_workflows` (9 migrations at head).
- **Engine:** no user code - actions are a fixed switch over 8 allowlisted types (`assign_team`, `set_priority`, `notify_manager`, `escalate_incident`, `create_approval_task`, `recommend_kb`, `send_email`, `audit_event`). Per-event idempotency (unique key), per-action retries (3) ending in `DEAD_LETTER`, depth cap 3, and `dispatch` never throws into the triggering request. Hooks: incident created / priority changed / status changed.
- **API:** `/workflows` CRUD + `/workflows/runs` (`workflows:read` for MANAGER, `workflows:manage` for admins).
- **UI:** `/admin/workflows` - create a rule (trigger, optional condition, one action with type-specific params), enable/disable, delete, and recent runs.
- **Verified:** workflows + incidents specs 51/51; full unit suite **545 passed / 4 skipped** (61 suites); API + web builds OK; web lint clean; full E2E matrix **186 tests: 149 passed / 37 skipped / 0 failed** (the new admin automation spec creates and deletes a rule); OpenAPI regenerated (102 paths, drift-clean).
- **Honest scope:** `create_approval_task` creates an approval *notification*, not an approval entity; the UI supports one action per rule (the API accepts up to 10); `service_request.created` and `sla.breached` are in the trigger allowlist but only incident triggers are wired so far.

## Unified ITSM timeline + cross-module incident links (2026-12-20, verified)
- **Schema:** `Incident` now links to `ChangeRequest`, `ServiceRequest`, `Asset` and `KnowledgeArticle` (nullable FKs, `ON DELETE SET NULL`, indexed). Migration `20261220160000_add_incident_links` applied with `migrate deploy` (8 migrations at head).
- **API:** `GET /incidents/:id/timeline` merges created/history/comments/internal notes/attachments/SLA events/AI predictions and the linked problem/change/request/asset/KB article into one access-checked, newest-first feed (`limit` 1-500; internal notes hidden from non-staff as in the detail endpoint). `UpdateIncidentDto` accepts the four link ids, and a bad id is a **400** checked before the write instead of a foreign-key 500.
- **Web:** the incident detail "Timeline" card renders the unified feed and linked records, and refreshes after mutations.
- **Verified:** incidents service spec 34/34; E2E `resolveiq.spec.ts` 17/17 on Chromium (the lifecycle test now asserts the `INCIDENT_CREATED` and `COMMENT` timeline events); API + web builds OK; OpenAPI regenerated (99 paths, drift-clean); full unit suite **528 passed / 4 skipped**.

## Independent security review pack (2026-12-20, prepared)
- `docs/security/PEN_TEST_PACK.md`: scope and out-of-scope, staging/test-account setup, high-value entry points, rules of engagement, existing evidence, severity rubric with remediation targets, and report/remediation-log templates. Linked from `SECURITY.md`.
- This unblocks an external reviewer; **no independent review has been performed**. Also corrected a stale `SECURITY.md` line that still described CSP as report-only by default (it is enforced in production since 2026-12-18).

## Pluggable AI provider (2026-12-20, verified)
- `LLM_PROVIDER=openai-compatible` (with `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`) routes generation to any OpenAI-compatible chat endpoint (OpenAI, vLLM, LM Studio, llama.cpp); Ollama remains the default and the benchmark harness still targets Ollama directly.
- The safety path is unchanged: same `AI_TIMEOUT_MS` abort, same `parseClassification` Zod validation and heuristic fallback. `source` now reports `openai-compatible`, and `aiGenerated` stays true only for real model output.
- Tests: 8 new (`ai-provider.spec.ts`) for provider selection, request shape/bearer, missing config, non-2xx, malformed/missing content and timeout → null. Full suite **523 passed / 4 skipped**; API build OK.
- Live check against a local mock endpoint: classify returned `source=openai-compatible provider=openai-compatible:mock-model confidence=0.8` (the mock log showed `Authorization: Bearer test-key`); after stopping the endpoint the same call returned `source=heuristic provider=heuristic-fallback`.

## AI heuristic vocabulary completion (2026-12-20, measured)
- The eval error profile showed unambiguous domain terms missing from the rule set (`wireless`, `connectivity`, `subnet`, `bgp` → Network; `ransomware` → Security), so those cases fell through to the Software default. Only those five terms were added.
- 304-case set: category **70.1% → 72.0%**, macro F1 **71.5% → 73.1%**, severe recall **75.9% → 78.2%**; exact priority unchanged (62.8%), within one level unchanged (97.7%).
- Held-out half: test category **69.5% → 72.9%**, macro F1 **69.7% → 72.9%**, exact priority 60.2% → 59.3% (one case), within one level 97.7% → 97.5%. The category gain reproduces on the untouched half; the one-case priority delta is recorded, not hidden.
- An earlier candidate (half-weighting `password`/`account`/`credential`) was measured and **reverted**: category unchanged, macro F1 -0.1.
- AI suites 71/71 pass; the eval floors hold.

## Full Docker stack re-verified with current images (2026-12-20, verified)
- Docker engine became available on this host, so both production images were rebuilt from the current tree with the merged dev+prod compose (`resolveiq-api:latest`, `resolveiq-web:latest`).
- Isolated project `riqfinal` (DB `55433`, API `4000`, web `3000`): `db` healthy → `migrate deploy` applied all 7 migrations → production seed with explicit `SEED_*` passwords → `api` and `web` both healthy.
- Checks: `/api/v1/health` 200 `database:up`, `/health/ready` `ready`, admin login **201**, web `/login` **200**.
- The production seed guard was re-confirmed inside the container: supplying a demo password failed with "Demo seed password detected in production env".
- Stack and volume removed afterwards. Still not verified: execution of `deploy.yml` on a staging host.

## Live alert firing (2026-12-20, verified)
- Docker engine became available on this host, so the previously unverified alert path was exercised: the API ran natively on :4000 with the real `ops/prometheus/alerts.yml` loaded by a Prometheus container scraping `/api/v1/metrics` (target `health=up`). After the API was stopped, **`ResolveIQApiDown` transitioned pending → firing** (`for: 2m`, `activeAt 09:36:20Z`, observed firing at `09:38:56Z`); the other four rules stayed inactive and all rules reported `health: ok`.
- Evidence: `docs/verification/alert-firing-2026-12-20.md` + `alert-firing-2026-12-20.json`. Not proven: delivery to Alertmanager or a notification channel (not configured).

## Final regression and v1.0.0 tag (2026-12-20, verified)
- Full Playwright matrix (Chromium, Firefox, WebKit) against the built API on :4000 and `next start` on :3000: **146 passed / 37 skipped / 0 failed** in 3.5 min. The 37 skips are expected: 36 opt-in pixel-baseline tests (`VISUAL_REGRESSION` unset; baselines are renderer-specific) and the documented WebKit Tab-to-links platform skip.
- Live probes on the same stack: `security-checks` **ALL PASS**, `permission-matrix` **PASS**, `smoke` **PASS**, `version-probe` **PASS** (stale replay → 409, row unchanged), `idempotency-probe` **PASS** (replay same id, different payload 409), `web-contract` **PASS** (69 paths used, 98 documented, 0 undocumented).
- Same tree: unit **513 passed / 4 skipped**, API + web builds OK, web lint clean.
- Release tags already exist: **v1.0.0** (`40502af`) and **v1.1.0** (`ae3f11d`). This final regression is on `main` (`25b137f`) and is not tagged; no published tag was moved.

## AI vocabulary expansion under the held-out rule (2026-12-20, verified)
- Added domain terms to the heuristic rule table (Email mail-flow: outbox/IMAP/SPF/DKIM/transport rule/ActiveSync…; Access identity: authenticator/recovery code/Kerberos/smart card/session…; Hardware devices: RAM/UPS/RAID/headset/scanner/boot…; Network telephony: SIP/VoIP/jitter/load balancer…; Security threats: trojan/CVE/DLP/password spray…). Tuning used **dev-half misses only**.
- Result (`pnpm --filter @apps/api ai:eval`): overall category **72.0% → 82.2%** (macro F1 73.1% → 82.3%), exact priority 62.8% → 63.2%, severe recall 78.2% → 82.0%. Held-out test half: category **72.9% → 73.7%**, macro F1 72.9% → 73.1%, priority and within-one-level unchanged (59.3% / 97.5%).
- **Honest caveat:** dev rose ~16pp while test rose ~1pp (one case) - the overfitting signal the split exists to catch. The change is kept only because the project rule is "accept iff test does not regress"; the test number is the trustworthy one and no further tuning was done after seeing it. AI suites 80/80 pass.

## Production-mode run on this host (2026-12-20, verified)
- Full production build (shared + API + web) booted without Docker: API from `dist` with `NODE_ENV=production` on :4000, web via `next start` on :3000. Health/live/ready 200, `/login` 200, metrics 404 without token (production rule), `smoke.mjs` PASS and `security-checks.mjs` ALL PASS against it. Evidence: `docs/verification/production-mode-local-2026-12-20.md`.
- Still NOT a real deployment: no remote host, registry, TLS or secrets; the SSH deploy workflow remains unexecuted, and the Docker images could not be re-verified (engine unavailable on this host).

## Workflow automation: version guards + incident history (2026-12-21, verified)
- Closed the workflow gaps recorded in the correctness blueprint. `WorkflowRule` updates now claim the row with `updateMany where {id, version}` (409 on a concurrent admin edit, no audit entry written on the losing side), and incident-mutating actions (`assign_team`, `set_priority`, `escalate_incident`) no longer issue a blind `incident.update`.
- New `WorkflowsService.mutateIncident` runs the guarded write (`where {id, version}`, `version: {increment:1}`) and its `IncidentHistory` row in one `$transaction`, like the interactive incident path. A lost race throws a retryable error, so the executor re-reads and retries; a persistent conflict ends in `DEAD_LETTER` with no history side effects.
- Tests: 5 new/updated in `workflows.service.spec.ts` (guarded write + history payload, retry after a lost race, dead-letter without history, guarded rule update, 409 on a concurrent rule edit). Workflow suite **19/19**.

## Learned classifier experiment: no held-out improvement (2026-12-21, measured)
- Blueprint item C asked for a real classifier attempt, not a nicer-looking AI. Implemented `ai/ai-learned.ts` (pure): word unigram+bigram tokenization, multinomial Naive Bayes with Laplace smoothing and hapax pruning, TF-IDF nearest centroid as a second family, a heuristic-fallback combinator, and deterministic k-fold cross-validation.
- **Protocol:** the same 304-case dataset and the same hash-keyed 40% test split. Model selection is 5-fold CV **inside dev only** (186 cases); the best-CV candidate is quoted once on the untouched test half (118 cases).
- **Result:** best CV candidate was TF-IDF centroid (minDoc 1) at **58.6%** CV category accuracy; on test it scored **66.1%** vs the heuristic's **73.7%** (macro F1 65.8% vs 73.1%). Naive Bayes fitted on all of dev and scored on dev shows ~96%, which is pure leakage (every case was in its own training set) - its CV score is 56.5%.
- **Decision:** per the acceptance rule, no learned model is promoted; the heuristic remains the production default. The experiment is reproducible via `pnpm --filter @apps/api ai:eval` and is recorded in `docs/performance/ai-eval-report.md` (+ `.json`). 14 new tests (`ai-learned.spec.ts`) pin tokenization, smoothing, determinism, CV math and split stability.

## Real-time notifications (SSE) + workflow/AI follow-ups (2026-12-21, verified)
- `GET /api/v1/notifications/stream` (`@Sse`, `notifications:read`) pushes per-user Server-Sent Events via `NotificationStream` (in-process Subject per connection, 25s keep-alive ping, cleanup on disconnect; `takeUntil` shutdown signal completes clients and releases heartbeat timers).
- `NotificationService.create` publishes only after a standalone write, never inside a caller transaction (the row could still roll back); disabled in-app notifications are not pushed.
- Web `Sidebar` subscribes through `useNotificationStream`: EventSource with credentials, fallback to bounded polling after 3 consecutive errors (stopped when the stream reopens, or immediately when `EventSource` is unavailable), refreshing unread count and the notifications query. Multi-instance caveat: push reaches clients on the same API instance only; polling covers the rest (Redis pub/sub is the extension point).
- Verification fixes: constructor property/method name collision (`stream`) in `NotificationsService`, and shutdown previously completed only the subject while the heartbeat interval kept running (hung Jest + leaked timer).
- Verified: API build OK; full unit suite **582 passed / 4 skipped** (63 suites passed, 1 skipped); web `next build` + `next lint` clean; OpenAPI regenerated (104 paths, now includes `/api/v1/notifications/stream`). E2E not re-run in this pass.

## Real-time notifications over SSE (2026-12-21, verified)
- New `common/notification-stream.ts`: per-user fan-out (a Subject per connected client) with a 25s keep-alive, clean unsubscribe, and shutdown that also releases the heartbeat timer (`takeUntil`). `NotificationService.create` publishes after a **standalone** write only - inside a caller's transaction the row may still roll back, so nothing is announced early.
- Exposed at `GET /api/v1/notifications/stream` (`@Sse`, the same `notifications:read` permission) through `NotificationsService.stream`.
- Web: `lib/useNotificationStream.ts` subscribes with `EventSource(..., {withCredentials})` and refreshes the unread badge + invalidates the notifications query. `EventSource` reconnects itself; after three consecutive errors the hook also polls every 30s (bounded fallback) until `onopen` stops it, and polls only when EventSource is unavailable. An expired access token cannot be refreshed by EventSource itself, so the polling path (which uses the refreshing `api()`) keeps the badge correct until the next page load. The notifications page query key is now the shared `["notifs"]` so the invalidate reaches it.
- Scope, stated honestly: the fan-out is in-process. With several API instances a client may miss a push from another instance, which the polling fallback covers; a Redis pub/sub adapter is the documented extension point.
- Verified: API build OK; `notification-stream` + `notifications.service` + architecture specs **25/25**; a live authenticated request to the stream returned **200** with `Content-Type: text/event-stream`, keep-alive and credentialed CORS (route mapped on boot); web build + lint OK; OpenAPI regenerated (104 paths); full suite **582 passed / 4 skipped**, coverage thresholds met (exit 0).

## Workflow audit atomicity + concurrency evidence (2026-12-21, verified)
- The workflow executor's incident mutations now write the **audit entry inside the same transaction** as the version-guarded row write and the history row. Unlike the interactive path's best-effort audit, a failed audit here rolls the mutation back - the retry loop then either succeeds or dead-letters with the incident untouched, so a privileged automation change can never exist without both its history and its audit trail. Metadata records rule id/name/trigger, the workflow action, field and old/new values.
- Unit tests (`workflows.service.spec.ts`, 20/20): audit payload, invocation order updateMany -> history -> audit, persistent audit failure -> 3 attempts -> `DEAD_LETTER`.
- Real-Postgres integration tests (`integration-db.spec.ts`, run against `resolveiq_integration`, 7/7): atomic commit of row+history+audit; a late FK failure rolls **everything** back (version and priority unchanged, no history/audit rows); two concurrent dispatches never lose a write (version delta and row counts equal the succeeded runs).
- Verified: API build OK; full suite **583 passed / 7 skipped** (the 7 skips are the opt-in DB tests), exit 0.

## Architecture fitness: cycle detection + module ledger (2026-12-21, verified)
- `architecture.spec.ts` now builds the relative-import graph of the API sources and fails on **any import cycle**; a self-test injects a synthetic `a -> b -> c -> a` graph to prove the detector can fail.
- Feature-to-feature Nest module imports are now an explicit **allow-listed ledger** instead of an undocumented reality. The audit found two: `incidents -> workflows` (automation hooks) and `auth -> mfa` (login challenge/step-up) - the second was not documented anywhere.
- `docs/architecture.md` corrected: it claimed feature modules never depend on each other's providers, which was false. It now states the actual rule, lists the reviewed edges, documents the module template and ownership model, and records the no-cycle rule.
- Verified: API build OK; architecture spec **8/8**; full suite **586 passed / 7 skipped** (the 7 are opt-in DB tests), exit 0.

## Runtime API contract (2026-12-21, verified)
- New `scripts/api-contract.mjs`, wired into CI's e2e job. It reads `docs/openapi.json` and checks the running API against it: **138/138** documented protected operations answer **401** unauthenticated (the 10 public ones are an explicit list mirroring `@Public()`), and **58/58** documented GET operations answer 2xx for an admin with a JSON payload (path ids resolved from real seeded rows). It also enforces the envelope policy: no bare arrays, and any `{data:[...]}` response must carry numeric `meta{total,page,limit,totalPages}`. The SSE stream is checked headers-only (`200 text/event-stream`) because it never ends, and every request has a 20 s abort.
- **The contract test found three real violations** of the project's own envelope policy: `GET /incidents/:id/history`, `GET /knowledge-base/search/fulltext` and `GET /ai/similar` returned bare arrays. All three now return the envelope (web consumer updated for `/ai/similar`), and a second real bug surfaced while fixing them: `paged(..., 0)` produced `totalPages: NaN` -> `null` for an empty list; both call sites now use `Math.max(1, rows.length)` with regression tests.
- **Honest limit:** the OpenAPI artifact declares **0 response schemas across 148 operations**, so response-schema validation is not possible yet (the script reports this instead of pretending). Annotating response DTOs is recorded as the next API task.
- Two GETs are skipped with a reason (no seeded attachment / no workflow rule exists): the script never invents a fixture.
- Verified: API build OK; affected specs **63/63**; `API CONTRACT PASS` against the running seeded API.

## Connection-pool failure semantics (2026-12-21, verified)
- `AllExceptionsFilter` now maps infrastructure failures to their real HTTP semantics instead of a generic 500: Prisma **P2024** (pool timeout) and **P1001 / PrismaClientInitializationError** (database unreachable) become **503** with `Retry-After: 5` and explicit messages, so clients and load balancers treat them as retryable (the same contract as `/health/ready`). Internal errors still never leak their message in production.
- New `scripts/pool-check.mjs` (scratch DBs only) measures the behaviour: with `connection_limit=1&pool_timeout=1` a 5x400 ms burst produced **2 P2024** (3 succeeded); with `connection_limit=5` the same burst was **5/5 with zero timeouts**. Numbers and the sizing formula (`instances * connection_limit + reserved < max_connections`, Prisma default `2*CPU+1`) are recorded in `docs/performance/benchmark.md`. No pool size was changed: the 100-user ladder already ran at 0 errors with the default, so a change would not be measurement-driven.
- Verified: API build OK; `http.spec.ts` 5/5; `POOL CHECK PASS` on `resolveiq_integration`.

## Mutation breadth + targeting finding (2026-12-21, measured)
- Expanded the Stryker target set beyond the two services: `src/mfa/totp.ts` measured at **88.78% mutation score** (98 mutants, ~18.6 tests per mutant, above the 85 high threshold). Survivors are `EqualityOperator`/`BitwiseOperator`/`ConditionalExpression`/`ArithmeticOperator` mutants in the TOTP window math - recorded as follow-up, not claimed as killed.
- **Attempted `src/common/auth.ts` and removed it**: because it is imported by nearly every suite, `enableFindRelatedTests` dragged the whole test suite into each mutant. The run reached only 20% after ~46 minutes with **100 timeouts** and an ETA of ~3 more hours, then crashed. File-level mutation targeting is unsuitable for globally-imported modules with this runner config; a per-mutant test-scope strategy would be needed first.
- The `sla.service.ts` / `changes.service.ts` scores from the earlier assertion pass (77.69% / 87.76%) still stand; the config keeps the three measured targets (`sla`, `changes`, `totp`).
- Not done in this pass: the E2E determinism work (flake tracking needs repeated full-matrix runs, which compete with mutation for this host's CPU).

## Known limitations
- Email: adapter verified over **real SMTP protocol against a local sink** (`scripts/smtp-sink-test.mjs` PASS: envelope, template subject + reset link captured); external provider delivery unverified (no credentials available), unconfigured = safe no-op.
- Portfolio: screenshots captured via Playwright into `docs/screenshots/` (login/dashboard/incidents/analytics/admin-users/knowledge-base) and embedded in README; tracked-files secrets scan clean (both `.env` ignored).
- Business-hours SLA uses server local timezone (set TZ env); Holiday table covers configured region only.
- Docker Desktop from user-local install; daemon startup may be slow/fail on this Windows host (recorded in deployment.md).
- AI live generation not viable at interactive latency on this CPU (measured); fallback path is the verified local behavior.
