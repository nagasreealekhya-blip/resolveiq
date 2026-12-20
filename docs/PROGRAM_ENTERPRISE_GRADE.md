# ResolveIQ enterprise-grade program

Living tracker for the unified upgrade program. Status values: `TODO`, `IN PROGRESS`,
`DONE` (with evidence), `BLOCKED: external` (needs something this host cannot provide),
`ACCEPTED` (limit documented and deliberately accepted).

## Product decision (2026-12-20)

**Option B - enterprise single-organization ITSM.** One company, many departments
(Teams), deep ITSM workflows, strong security and operations.

- Out of scope by decision: customer tenants, organization-level billing/plans, tenant-aware
  AI/analytics. ADR 0010 stays "not implemented"; ADR 0005 stands.
- Revisit only if a second independent organization becomes a real requirement. The
  design is already written in `docs/SAAS_ASSESSMENT.md`.

Rationale: the repository is a verified single-org ITSM; tenancy touches nearly every
query and all tests, while adding no ITSM value by itself. It can be layered later.

## Evidence rules

1. A claim needs a command, CI run or committed report another person can reproduce.
2. "Implemented but unverified" is never `DONE`.
3. External-only items stay `BLOCKED: external` until real evidence exists - they do not
   block the rest of the program.
4. Each slice is committed separately on `main` after: build + full unit suite + the
   relevant probe. Checkpoint tag before risky work.

## Scorecard (honest, 2026-12-20)

Scores are assessments, not certifications. "10" means the area's acceptance criteria are
met with reproducible evidence, not that it is perfect.

| Area | Now | What a 10 still needs |
|---|---|---|
| Architecture and design | 8.5 | Dependency rules already enforced; remaining gap is frontend module structure, not the API |
| Backend engineering | 9 | More mutation-killed assertions; no known correctness debt in transaction boundaries |
| Frontend and UX | 7.5 | Real-time updates, richer domain forms, manual screen-reader review |
| Database engineering | 8.5 | Plan review already done on 100k rows; needs periodic re-measurement |
| Authentication and security | 9 | Independent pen test (external), Redis failover (second host) |
| API design and documentation | 9 | OpenAPI drift check already in CI; contract coverage can widen |
| AI engineering | 7.5 | Priority now 67.4% overall / 61.0% held-out, category ~74% held-out; live LLM still impractical on this CPU |
| Testing and QA | 9 | Kill documented mutation survivors; keep E2E matrix green |
| Performance and scalability | 8 | Analytics p95 under load; multi-instance and Redis failover evidence |
| DevOps and CI/CD | 8.5 | Staging deploy execution (secrets), second host |
| Observability and reliability | 8.5 | Re-check the Grafana dashboard; longer SLO history |
| Documentation | 9 | Reduce drift/redundancy between the many dated reports |
| Portfolio and interview readiness | 8 | Demo video (human recording), optional live demo |

## Stages

| Stage | Objective | Status |
|---|---|---|
| 0 | Baseline audit and protect existing work | DONE - checkpoint tag `checkpoint/pre-program-2026-12-20`; unit 548/4 skipped; API build OK |
| 1 | Final architecture and product decisions | DONE - Option B recorded; ADR 0010 accepted as "not implemented" |
| 2 | Backend, database and ITSM depth | IN PROGRESS - mutation-assertion slice done (see below) |
| 3 | Frontend redesign and complete workflows | IN PROGRESS - dashboard/CRUD accessibility slice done |
| 4 | AI quality and intelligence | IN PROGRESS - priority severity pass done (dev-tuned, test-quoted) |
| 5 | Security hardening and independent validation | BLOCKED: external for the pen test; local hardening continues |
| 6 | Performance and scalability | TODO (Redis failover needs a second host) |
| 7 | DevOps, staging and production deployment | BLOCKED: external for staging secrets/host |
| 8 | Full regression and acceptance testing | TODO |
| 9 | Documentation and portfolio release | TODO (demo video is human work) |

## Completed slices

### 2026-12-20 - mutation-survivor assertion pass

Documented survivors in `changes.service.ts` / `sla.service.ts` were killed by asserting
behaviour instead of execution:

- `changeApproval.createMany` now asserted with the exact mapped rows for one and two
  approvers, plus the `user.findMany` eligibility filter (`deletedAt: null`, `isActive`).
- Approval reads asserted: `findFirst({ changeId, approverId, status: "PENDING" })` and
  `findMany({ changeId })`.
- New case distinguishing `isAdmin(u) && !mine` from `isAdmin(u) || !mine`: an admin who is
  also a pending approver still gets `PENDING_APPROVAL` while another approval is pending.
- SLA policy update asserts `resolutionMinutes` numeric coercion; recalc asserts the
  optimistic-concurrency `where: { id, version }` guard.

Verified: full unit suite **548 passed / 4 skipped** (62 suites), API build OK. Mutation
re-measured with `pnpm --filter @apps/api mutation`: overall **83.74%** (was 77.91%) -
`changes.service.ts` **87.76%** (was 78.57%), `sla.service.ts` **77.69%** (was 76.92%);
270 killed, 52 survived, 3 timeouts, 1 no-coverage. Remaining survivors are mostly
conditional expressions on allowlist/default guards (e.g. `dto.x !== undefined` replaced by
`true`), which need tests that assert the *absence* of a field - recorded as follow-up.

### 2026-12-20 - AI priority severity pass (tuned on dev only)

Priority exact accuracy **63.2% → 67.4%** overall and **59.3% → 61.0%** on the held-out
half, with severe recall **82.0% → 83.5%** (test half unchanged at 76.0%). The dominant
error was MEDIUM→HIGH, so severity now honours blast radius and failure risk
(`FAILURE_RISK` never below HIGH, `MULTI_USER` blocks downgrades, single-user/degraded
symptoms are MEDIUM). Honest caveat: dev +5.9pp vs test +1.7pp - accepted only because
the test half did not regress; no further tuning after seeing it. 5 new unit tests,
full suite **553 passed / 4 skipped**, API build OK.

## Stage 3 progress (frontend)

Done 2026-12-20 (verified: web `next build` OK, `next lint` clean, axe spec **8/8 Chromium**
against the production build + API - the full E2E matrix was not re-run):

- `Dashboard.tsx`: each chart now has an `sr-only` data table with the same numbers (the SVG
  stays `aria-hidden`).
- `Dashboard.tsx`: recent activity no longer links to `/incidents/undefined`; a row whose
  incident is gone renders "deleted incident".
- `Dashboard.tsx`: skeleton loading state and an error Retry button (was a bare spinner).
- `Crud.tsx`: `ChecksInput` load errors now offer Retry, matching `LookupInput`.

Remaining:

- No real-time updates: notification/search data is refetch-on-focus only; evaluate SSE or
  bounded polling before adding it.
- Manual screen-reader review (external/human) and a full WCAG 2.2 AA audit remain open.

## External blockers (do not fake these)

- Independent penetration test - no external reviewer available.
- Manual screen-reader (NVDA) review and full WCAG 2.2 AA audit - needs a human session.
- Redis failover - needs a second host/instance.
- Staging/production deployment - needs real host and secrets; `deploy.yml` is unexecuted.
- Real SMTP provider delivery - no credentials.
- Demo video - human recording.
