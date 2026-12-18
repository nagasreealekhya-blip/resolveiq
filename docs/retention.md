# Data Retention Policy (10/10 Phase 3)

Enforced by `RetentionService` (`apps/api/src/common/retention.service.ts`):
a daily in-process sweep (first run 60s after boot) deleting aged rows in
bounded chunks (≤1000 rows/table/run, ≤10 rounds). Disable with
`RETENTION_DISABLED=1`. All periods are relative to row timestamps below.

| Data | Retention | Action | Rationale |
|---|---|---|---|
| `RefreshToken` | expiresAt + 30d | delete | Rotated tokens are dead weight; reuse detection only needs live/recent rows |
| `PasswordResetToken` | expiresAt + 30d | delete | Single-use, 1h life; 30d tail covers dispute windows |
| `LoginHistory` | 180d | delete | Throttling window is 15min; 180d is ample for security review |
| `Notification` | readAt + 90d | delete (unread kept) | Read notifications have no operational value after a quarter |
| `AIConversation` | 180d | delete | Chat transcripts; no compliance need beyond review window |
| `AIPrediction` | 180d for PENDING/REJECTED; ACCEPTED kept | delete (unaccepted only) | Accepted predictions are part of the decision record |
| `SLAEvent` | 365d | delete | Breach history needed for annual compliance reporting |
| `IncidentHistory` | incident soft-deleted + 365d | delete | History of live incidents is retained with the incident |
| `IdempotencyKey` | `expiresAt` (24h TTL) | delete (also swept in `begin()`) | Reservations/replay window |
| `AuditLog` | **never auto-deleted** | archive manually | Compliance record (see below) |

## Deliberate exceptions

- **AuditLog** is append-only by policy: retention is an organisational
  decision (e.g. annual `pg_dump` archive + detach). The sweep never touches
  it, so accidental mass-deletion of the audit trail cannot happen via the app.
- **Incidents / service requests / changes / KB** are business records with no
  auto-deletion; soft-deleted incidents remain recoverable by an operator.
- **Uploaded attachments** follow their incident (`IncidentAttachment` rows are
  cascade-deleted with the incident row only by direct DB action).

## Operator notes

- Tune periods via `RETENTION_DAYS` in `retention.service.ts` (code change +
  redeploy) — intentionally not env-configurable per-deployment to keep the
  policy reviewable in one place.
- The sweep logs one structured line per run with per-table counts
  (`Retention` logger): alert if a table grows unboundedly run-over-run.
- Multi-replica: like the SLA scheduler, the daily sweep is per-process;
  concurrent sweeps are safe (deletes are idempotent by id), just duplicated
  work. Coordinate with an advisory lock if replica count grows (Phase 7).
