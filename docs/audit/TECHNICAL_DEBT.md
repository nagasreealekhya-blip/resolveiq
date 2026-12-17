# ResolveIQ — Technical Debt Register (2026-12-17)

| # | Item | Location | Impact | Suggested path |
|---|---|---|---|---|
| D1 | ~~`dto:any` handlers~~ **RESOLVED 2026-12-17** (all write endpoints use class-validator DTOs in `common/dtos.ts`; live 400-probes pass) | — | — | — |
| D2 | Business logic inside controllers, monolith module files | `*.module.ts` each | Medium: testability; unit tests today cover pure helpers only | Extract services per feature when next touching that area; don't big-bang refactor |
| D3 | Migration baseline **ADDED 2026-12-17** (`20261216000000_init` + assets migration; fresh `migrate deploy` verified in Docker). Remaining: CI/dev still use db push; push-created DBs must not `migrate deploy` without `migrate resolve` | prisma/ | Low–Medium | Switch CI to migrate deploy on fresh DBs; document per-environment path (done in PRODUCTION_READINESS_REPORT §9) |
| D4 | Analytics overview loads full ranged set into memory | analytics.module.ts | Low at ~100 users; grows linearly | SQL aggregates (`groupBy`/avg) when incident counts make it visible in load tests |
| D5 | Team workload endpoint N+1 counts | users.module.ts workload | Low (small teams) | Two groupBy queries like analytics workload |
| D6 | Scorecards computed per-agent with a query each | analytics.module.ts scorecards | Low (≤ agents count) | Single groupBy if agent count grows |
| D7 | Unused `packages/shared`, `packages/config`; no SDK | packages/ | Low: confusion about intended shared surface | Either adopt for shared types or remove; don't leave ambiguous |
| D8 | Permission OR-semantics footgun in `@Permissions(a,b)` | common/auth.ts | Medium: misreading as AND caused privilege creep (fixed instances) | Consider renaming/lint rule or explicit `anyOf` helper; document at definition
| D9 | ~~Access-token permission snapshot lag~~ **RESOLVED 2026-12-17**: JwtAuthGuard reloads claims from DB (15s cache), rejects inactive/deleted users; demotion→403 and deactivation→401 probe-verified | — | — | — |
| D10 | In-memory auth rate limiter (per-process) | main.ts | Low single-instance | Shared store only if multi-instance |
| D11 | AI: Ollama-only provider, chat/summarize are heuristic-first on slow CPUs; `format:"json"` forces JSON envelope handling in chat | common/ai.service.ts | Low (fallback is the verified path; measured ~1.8 tok/s locally) | Provider interface when a second provider is actually configured; keep timeout+fallback |
| D12 | Upload handler has dead `dir` variable; path resolution duplicated | incidents.module.ts upload/download | Low | Single storage-root helper on next touch |
| D13 | Reference lists (roles/permissions/teams/categories/priorities/policies) return bare arrays vs `{data,meta}` elsewhere | several controllers | Low: consistent-enough via client normalisation | Standardise only with matching web changes |
| D14 | E2E covers login/RBAC/lifecycle/KB/admin (11 tests); no e2e for assets/risks/infrastructure/ai-risk yet | tests/e2e | Low | Add specs on next frontend touch |
| D15 | Frontend CrudPage represents relations (assignee/team/approver) as raw UUID text fields | Crud.tsx consumers | Low–Medium UX | Select widgets fed by list endpoints, per page, incrementally |

Items deliberately **not** done: multi-tenancy/Organization model (no second tenant; Team covers departments), Redis/queues (unjustified at target scale), framework upgrades (pinned stack verified working; upgrade as its own tested change).
