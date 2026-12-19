# Transaction boundary audit

Scope: every path that performs more than one write (business row + history/audit/notification/token).
Reviewed 2026-12-18 against the code, not against the documentation.

Legend: **OK** = single transaction or a documented, harmless non-atomicity; **FIXED** = changed in this pass; **OPEN** = known debt.

| Path | Writes | Verdict |
|---|---|---|
| `AuthService.resetPassword` | claim reset token, password, revoke sessions | **OK** — one `$transaction`, conditional claim prevents double redemption |
| `AuthService.rotate` | revoke old refresh token, create new one, set `replacedById` | **OK (accepted)** — the old token is revoked atomically first; a crash afterwards leaves an unused token and an unset back-link, never a replayable token |
| `AuthService.issue` | create refresh token, set cookies | **OK (accepted)** — a lost response leaves an unused token row |
| `UsersService.update` | user row, role rows, claims invalidation | **OK** — transactional |
| `RolePermissionsService.apply` | delete + createMany role permissions, claims epoch bump | **OK** — transactional |
| `ServiceRequestsService.recordDecision` | re-read, approval row, request status | **OK** — transactional |
| `ChangesService.approve` | approval row, unanimous recompute, change status | **OK** — transactional |
| `MfaService` enroll/activate | secret/recovery codes/state | **OK** — transactional |
| `SlaScheduler.tick` | SLA event + notifications | **FIXED** — one `$transaction` under a transaction-scoped advisory lock (one instance at a time); a notification failure no longer leaves an untold breach |
| `AnalyticsService.snapshot` | N scorecard rows | **FIXED** — one `$transaction`; a partial snapshot can no longer skew history |
| `IdempotencyService.begin/complete/abandon` | reservation, stored response | **OK** — unique constraint arbitrates races; handler failure abandons the key so it can be retried |
| `RetentionService` sweep | chunked deletes per table | **OK (accepted)** — each chunk is independent and idempotent; a crash simply resumes next run |
| `IncidentsService.update/assign/changeStatus/escalate` | incident row, per-field history, notifications | **FIXED (2026-12-19)** — the guarded row write and its history rows now run in one `$transaction` (`tx()` helper); a history failure rejects the request instead of leaving a committed update without its trail. Notifications and the audit log stay after commit (recoverable losses only). Regression tests in `incidents/incidents.service.spec.ts` (slice 8: tx ordering, history-failure rejection, all four paths transactional) |
| `SlaScheduler` across instances | event creation after exists-check | **OK (fixed)** — the whole sweep runs in one transaction guarded by `pg_try_advisory_xact_lock`, so only one instance records a breach; the lock is released on commit/rollback |
| `AuditService.log` | audit row | **OK (accepted)** — deliberately after the business commit; a failure is logged with full recovery context, never failed back to the user |
| `AuthService.changePassword` | password, session revocation, audit | **OK** — password write + revoking every live refresh token run in one `$transaction` (audit stays after commit). A wrong current password writes nothing. Matches the reset-password behaviour; the current access token expires naturally (≤15m) |

New regression tests: `common/sla-scheduler.spec.ts` (event+notification in one transaction, no breach counted on failure, existing breach skipped) and the snapshot transaction test in `analytics/analytics.service.spec.ts`.
