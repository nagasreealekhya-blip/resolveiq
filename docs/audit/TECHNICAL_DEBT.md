# ResolveIQ — Technical Debt Register (2026-12-17, updated 2026-12-18)

| # | Item | Location | Impact | Suggested path |
|---|---|---|---|---|
| D1 | ~~`dto:any` handlers~~ **RESOLVED 2026-12-17** (all write endpoints use class-validator DTOs in `common/dtos.ts`; live 400-probes pass) | — | — | — |
| D2 | Business logic inside controllers, monolith module files | `*.module.ts` each | Medium: testability; unit tests today cover pure helpers only | **Pattern established 2026-12-18**: `misc/changes` extracted to `ChangesService` (thin controller, 10 service tests). Continue one module per touch; don't big-bang refactor |
| D3 | ~~Migration baseline~~ **RESOLVED 2026-12-18**: baseline + assets migrations exist; CI now runs `migrate deploy` (not db push); push-created DB convergence documented in `docs/history/RELEASE_READINESS.md` | prisma/ | — | — |
| D4 | Analytics overview loads full ranged set into memory | analytics.module.ts | Low at ~100 users; grows linearly | SQL aggregates (`groupBy`/avg) when incident counts make it visible in load tests |
| D5 | Team workload endpoint N+1 counts | users.module.ts workload | Low (small teams) | Two groupBy queries like analytics workload |
| D6 | Scorecards computed per-agent with a query each | analytics.module.ts scorecards | Low (≤ agents count) | Single groupBy if agent count grows |
| D7 | `packages/shared` **ADOPTED** (contracts wired into both apps); `packages/config` still empty (package.json only) | packages/ | Low: confusion about intended shared surface | Remove `packages/config` or give it real content; no SDK until a genuine consumer exists |
| D8 | Permission OR-semantics footgun in `@Permissions(a,b)` | common/auth.ts | Medium: misreading as AND caused privilege creep (fixed instances) | Consider renaming/lint rule or explicit `anyOf` helper; document at definition
| D9 | ~~Access-token permission snapshot lag~~ **RESOLVED 2026-12-17**: JwtAuthGuard reloads claims from DB (15s cache), rejects inactive/deleted users; demotion→403 and deactivation→401 probe-verified | — | — | — |
| D10 | ~~In-memory auth rate limiter~~ **RESOLVED 2026-12-18**: `SharedState` uses Redis when `REDIS_URL` is set (multi-instance safe) and degrades to memory with unit tests | common/shared-state.ts | — | — |
| D11 | AI: Ollama-only provider, chat/summarize are heuristic-first on slow CPUs; `format:"json"` forces JSON envelope handling in chat | common/ai.service.ts | Low (fallback is the verified path; measured ~1.8 tok/s locally) | Provider interface when a second provider is actually configured; keep timeout+fallback |
| D12 | Upload handler has dead `dir` variable; path resolution duplicated | incidents.module.ts upload/download | Low | Single storage-root helper on next touch |
| D13 | Reference lists (roles/permissions/teams/categories/priorities/policies) return bare arrays vs `{data,meta}` elsewhere | several controllers | Low: consistent-enough via client normalisation | Standardise only with matching web changes |
| D14 | ~~E2E gap~~ **RESOLVED 2026-12-18**: 21 E2E tests cover login/RBAC/lifecycle/KB/admin + assets/risks/infrastructure/ai-risk/catalog/MFA/CSP | tests/e2e | — | — |
| D15 | ~~Raw UUID relation inputs~~ **RESOLVED 2026-12-18**: `Crud.tsx` renders searchable relationship selectors fed by `fd.lookup` list endpoints | apps/web/components/Crud.tsx | — | — |

Items deliberately **not** done: multi-tenancy/Organization model (no second tenant; Team covers departments), queues (unjustified at target scale).

Framework/dependency upgrade: **DONE 2026-12-18** as its own tested change (Next 15.5.29 + React 19, multer 2, nodemailer 10, zod 4, security overrides). Result: 0 critical / 0 high advisories; unit 194/194, E2E 21/21, security-checks 22/22 re-verified. Details in `docs/IMPLEMENTATION_STATUS.md`.
