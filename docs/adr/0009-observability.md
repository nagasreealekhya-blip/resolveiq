# ADR 0009: Prometheus metrics plus opt-in OpenTelemetry tracing

- Status: Accepted
- Date: 2026-12-18

## Context
Operators need to know whether the API is healthy, slow or failing, and a support engineer needs to
follow one request into its database work. Running a tracing backend must not be a requirement for
development or tests.

## Decision
- A dependency-free Prometheus registry exposes counters/gauges/histograms at
  `/api/v1/metrics` (token-gated in production), with bounded-cardinality labels (route templates,
  Prisma model/action).
- OpenTelemetry is opt-in (`OTEL_ENABLED=1` or an OTLP endpoint). HTTP/Express instrumentation plus a
  Prisma child span per query provide API→DB correlation; logs carry `traceId`/`spanId` and
  responses `x-request-id`/`x-trace-id`.
- Tracing starts in `tracing-bootstrap.ts`, the first import, because instrumentation cannot patch
  an already-loaded `http` module.

## Consequences
- No external dependency in normal runs; local demos can use `OTEL_CONSOLE=1`.
- DB spans record model/action/duration only, never query values (PII).
- Alert rules and a Grafana dashboard live in `ops/`; the full alert-firing demo still needs a
  running observability stack (`docs/observability.md`).
