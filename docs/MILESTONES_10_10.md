# ResolveIQ → 10/10 milestone tracker

Baseline: **8.8/10** (see the area scorecard in `docs/IMPLEMENTATION_STATUS.md` and the 13-area rubric in `docs/ROADMAP_TO_10.md`).
Rule: a milestone is marked complete **only** when its acceptance tests and evidence exist. External-only criteria (independent pen test, recorded demo, second host) stay `BLOCKED: external` until real evidence exists.

Status values: `TODO`, `IN PROGRESS`, `DONE`, `BLOCKED: external`.

## Progress: 1/10

| # | Milestone | Target | Status | Evidence |
|---|---|---|---|---|
| 1 | Testing and QA | 9–9.5 | **DONE (2026-12-19)** | 3-browser matrix **107 passed / 1 skipped / 0 failed** (6.4 min serial); details below |
| 2 | Docker and DevOps | 9.5–10 | TODO | Depends on a Docker engine on the host |
| 3 | Performance and scalability | 9.5–10 | TODO | Load scripts + benchmark exist; pool tuning and Redis failover still open |
| 4 | Observability and reliability | 10 | TODO | Metrics/OTel/alerts exist; a live alert firing not yet captured |
| 5 | Frontend and accessibility | 10 | TODO | Manual keyboard/SR review, bespoke admin forms, breakpoint screenshots |
| 6 | Advanced security | 10 | TODO | Redis failover + independent pen test are external |
| 7 | AI engineering | 10 | TODO | Live Ollama comparison needs capable hardware |
| 8 | Architecture completion | 10 | TODO | Remaining inline CRUD controllers |
| 9 | Documentation | 10 | TODO | Fresh-machine walkthrough |
| 10 | Professional portfolio | 10 | TODO | Demo video recording |

## Milestone 1 breakdown (Testing and QA) — DONE 2026-12-19

- [x] Install WebKit 27.2 and Firefox 162; 3-browser project matrix in `playwright.config.ts`
- [x] Chromium, Firefox and WebKit suites green: **107 passed, 1 skipped, 0 failed**
- [x] Fixed every real cross-browser failure: root cause was WebKit hydrating seconds after `load` (early clicks lost). Fix: `data-hydrated` marker in `Providers` + shared `tests/e2e/helpers.ts`; no arbitrary sleeps.
- [x] axe run on all browsers (spec now also scans `/forgot-password`, `/reset-password`)
- [x] New `tests/e2e/workflows.spec.ts` (8 scenarios): admin SLA/roles/teams/audit pages, notifications, profile + sessions, analytics/scorecards, problem/change registers, incident filters, public auth forms, logout
- [x] Real bug found and fixed by the new tests: unassociated labels on `/forgot-password` and `/reset-password`
- [x] Documented skip: WebKit does not Tab to links by default (Safari platform convention); keyboard link navigation still covered on Chromium/Firefox
- [x] Regression suite re-run: unit **404/404**, live smoke/matrix/security/idempotency/version probes all PASS
- Evidence: `docs/testing.md`; CI's e2e job installs all three browsers and runs the same config

Remaining for later milestones (not Milestone 1): registration + reset-password round trip with a real token, attachment upload/download, role/permission editing flows, cross-browser screenshots.

## Milestone 8 prep: remaining inline-logic controllers (mapped 2026-12-19)

Inline `this.db.*` calls per controller (services already extracted for the rest):

| Controller | Inline DB calls | Lines | Note |
|---|---|---|---|
| `auth.controller.ts` | 12 | 88 | login/MFA flows intentionally in place (covered by their own spec) |
| `service-catalog.controller.ts` | 12 | 78 | **first extraction target** |
| `ai.controller.ts` | 9 | 82 | thin over `AiService`; some orchestration inline |
| `service-requests.controller.ts` | 9 | 75 | PATCH logic; decision path already in the service |
| `infrastructure.controller.ts` | 8 | 39 | read-only status assembly |
| `notifications.controller.ts` | 7 | 18 | small; straightforward extraction |
| `problems.controller.ts` | 5 | 16 | small CRUD |
| `categories.controller.ts` | 4 | 14 | small CRUD |
| `priorities.controller.ts` | 4 | 14 | small CRUD |
| `permissions.controller.ts` | 2 | 12 | trivial |
| `mfa.controller.ts` | 2 | 73 | delegates to MfaService |
| `audit.controller.ts` | 1 | 10 | trivial |

Proposed order: service-catalog → notifications → problems → categories/priorities → permissions/audit → infrastructure → ai/service-requests review → auth (only if low risk).

## Per-milestone deliverables (definition of done)

1. Implementation complete.
2. Automated tests pass.
3. Existing functionality regression-tested.
4. Security implications reviewed.
5. Documentation updated.
6. Evidence report written.
7. Changes committed.
8. No unrelated unfinished work in the tree.
