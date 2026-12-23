# ADR 0013: Notification delivery is row-first with SSE push

- Status: Accepted
- Date: 2026-12-22

## Context
Users need in-app notifications. A push-only design loses events when the client is offline, and
a poll-only design adds latency and load. The API can also run as more than one instance (Redis
shared state), so a push sent by one instance must reach a browser connected to another.

## Decision
- The `Notification` table is the source of truth. Every event writes a row inside the caller's
  operation (optionally in its transaction); reads, unread counts and preferences come from the
  database.
- Push uses Server-Sent Events at `GET /notifications/stream` with a per-user fan-out. When
  `REDIS_URL` is set, a Redis pub/sub bridge (`resolveiq:notifications`) forwards events to
  subscribers on other API instances, tagging each message with its origin so the publishing
  instance does not deliver it twice.
- Without Redis (or when it is unavailable) delivery is process-local and the bounded web
  polling fallback covers the rest.
- Push never fires from inside a caller transaction: a row that may still roll back must not be
  announced.
- Per-user `NotificationPreference` (in-app, email) gates delivery; email is optional and no-op
  when SMTP is unconfigured.

## Consequences
- No event is lost: a missed push is recovered by the next read or poll.
- Multi-instance delivery depends on Redis being reachable; cross-instance fan-out is covered by
  unit tests but a live two-instance Redis run is still recorded as partial evidence.
- SSE consumes one long-lived connection per browser tab; the edge/proxy configuration must not
  buffer the stream.
