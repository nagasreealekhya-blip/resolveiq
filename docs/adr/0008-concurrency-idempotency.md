# ADR 0008: Optimistic version guards and idempotency keys

- Status: Accepted
- Date: 2026-12-18

## Context
Two users (or a double-submitted form) can update or approve the same record concurrently. Last
write wins silently, and a retried approval can create duplicate side effects.

## Decision
- Aggregate updates read the row, then write with `where: { id, version }` and
  `version: { increment: 1 }`. A lost race is Prisma `P2025`, mapped to **409** by
  `conflictOrThrow`; no history/audit side effects fire on conflict.
- Sensitive POSTs (service request and change create/approve) accept an `Idempotency-Key` header.
  A DB-backed reservation (`userId, endpoint, key` unique) arbitrates duplicates: a completed key
  with the same payload replays the stored response without executing the handler, a different
  payload is 409, an in-progress key is 409, and a failed handler abandons the key for retry.

## Consequences
- Clients must reload and retry on 409 (UI surfaces the message).
- The web client does not send idempotency keys yet; the server API is opt-in and backwards
  compatible, so wiring buttons is a frontend follow-up.
- Verified by unit tests plus real-Postgres integration tests (`integration-db.spec.ts`).
