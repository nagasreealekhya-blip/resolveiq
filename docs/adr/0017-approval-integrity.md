# ADR 0017: Approval integrity and server-computed risk scores

- Status: Accepted
- Date: 2026-12-22

## Context
Service requests and changes have approval workflows. If a requester can choose themselves as
approver, or a generic update endpoint can set `APPROVED`, the approval is meaningless.
Separately, asset/risk records carry numeric scores that clients could otherwise set directly,
letting a caller mark a severe risk as low.

## Decision
- Approvers must be MANAGER or SUPER_ADMIN. A requester can never designate themselves
  (enforced on create and on PATCH), and a change requires unanimous approval of its approvers.
- Approval state changes only through the dedicated approve endpoints, which are transactional
  and permission-checked (`requests:approve` for service requests). Generic PATCH can no longer
  set `APPROVED`/`REJECTED`/`PENDING_APPROVAL`.
- Approval decisions and assignment/status changes are audited; audit writes happen after the
  committed transaction (or inside the mutation transaction where history must be atomic).
- Risk scores are computed server-side only (`risk-scoring.ts`): inherent = likelihood (1-5,
  clamped) x impact (1-5, clamped), banded `>=15 CRITICAL`, `>=10 HIGH`, `>=5 MEDIUM`, else LOW;
  residual = the same function over residual likelihood/impact. Client-supplied scores are
  dropped by an allowlist, and updates recompute from stored values.
- Duplicate asset serials map to 400, not 500.

## Consequences
- A privileged workflow cannot be short-circuited by crafting a PATCH body, and self-approval is
  impossible even for an administrator (SUPER_ADMIN is excepted only from the approver-role
  rule, not from the separation-of-duties rule).
- Scoring rules are pure and unit-tested, so a formula change is one reviewed file plus tests.
- Unanimous change approval is stricter than "any approver"; a change with many approvers may
  wait longer by design.
