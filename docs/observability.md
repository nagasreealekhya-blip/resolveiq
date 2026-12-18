# Observability and reliability

Three layers, all optional at runtime and zero-cost when disabled:

## 1. Metrics (always on, Prometheus text format)
`GET /api/v1/metrics` renders the in-process registry (`apps/api/src/common/metrics.ts`):

| Metric | Type | Labels |
|---|---|---|
| `http_requests_total` | counter | `method`, `route` (template, bounded), `status` |
| `http_request_duration_ms` | histogram | `method`, `route` |
| `http_requests_in_flight` | gauge | — |
| `http_server_errors_total` | counter | `route` |
| `db_query_duration_ms` | histogram | `model`, `operation` |
| `sla_breaches_total` | counter | `type` |
| `resolveiq_database_up` | gauge | — |
| `process_uptime_seconds`, `process_resident_memory_bytes`, `nodejs_heap_used_bytes` | gauge | — |

Access rule: with `METRICS_TOKEN` set, callers must send `Authorization: Bearer <token>` (or `?token=`); without a token the endpoint is open in development and **404 in production**.

Probes: `GET /health` (backwards compatible), `GET /health/live` (process only), `GET /health/ready` (database; **503** when unavailable so a load balancer drains traffic).

## 2. Tracing (opt-in, OpenTelemetry)
Enabled when `OTEL_ENABLED=1` or `OTEL_EXPORTER_OTLP_ENDPOINT` is set.

| Variable | Purpose |
|---|---|
| `OTEL_EXPORTER_OTLP_ENDPOINT` | OTLP/HTTP collector endpoint (e.g. `http://localhost:4318`) |
| `OTEL_ENABLED=1` | enable tracing without an exporter (spans created, not exported) |
| `OTEL_CONSOLE=1` | print spans to stdout (local demo, no collector) |
| `OTEL_SERVICE_NAME` | resource service name (default `resolveiq-api`) |
| `OTEL_TRACES_SAMPLER_ARG` | root sampling ratio 0..1 (default 1) |

What is instrumented:
- **HTTP server/client** and **Express** spans (incoming `traceparent` is propagated).
- **Every Prisma operation** becomes a child span `prisma.<Model>.<action>` with `db.system`, `db.operation.name`, `db.collection.name` and `db.duration_ms` only (never query values, which may contain PII). This is the API→database correlation.
- **Log correlation**: structured request logs and 5xx error logs include `traceId`/`spanId`; responses carry `x-request-id` and, when tracing is active, `x-trace-id`.

Ordering matters: `main.ts` imports `tracing-bootstrap` **first**, which loads `.env` and starts the SDK before Nest/Express/`http` are required. The HTTP instrumentation cannot patch a module that was already loaded (verified: tracing started late produced Prisma spans with no parent and no HTTP span).

Local proof:
```powershell
$env:OTEL_ENABLED='1'; $env:OTEL_CONSOLE='1'
corepack pnpm --filter @apps/api dev:server
# then make a request; the console shows one trace, e.g.:
#   POST /api/v1/auth/login  (kind 2 server)
#     └ request handler
#       └ middleware - jsonParser
#       └ prisma.User.findUnique / prisma.LoginHistory.count / prisma.RefreshToken.create ...
```

## 3. Alerts and dashboards
- Rules: `ops/prometheus/alerts.yml` (API down, database down, 5xx ratio > 5%, p95 > 2s, SLA breaches). Validated with `promtool check rules` → **SUCCESS: 5 rules found**.
- Scrape config: `ops/prometheus/prometheus.yml` (production adds a bearer `metrics_token` file).
- Dashboard: `ops/grafana/dashboards/resolveiq-api.json` (9 panels: DB up, in-flight, uptime, SLA breaches, request rate, 5xx ratio, p95, DB p95 by model, heap).
- Run locally:
  ```powershell
  docker compose --profile observability up -d prometheus grafana
  # Prometheus http://localhost:9090 · Grafana http://localhost:3001 (admin/admin by default)
  ```

## Reliability
- **Graceful shutdown**: `enableShutdownHooks()` → `PrismaService.$disconnect()` and the SLA/retention timers are cleared (unit-tested in `common/shutdown.spec.ts`).
- **Redis outage/recovery**: `RedisState` degrades to in-process memory on connection errors and returns to Redis when it recovers; state written during the outage stays process-local (documented trade-off, tested in `common/shared-state.spec.ts`).

## Verified vs. not
Verified here: metrics tests, trace correlation + DB child spans with an in-memory exporter, the live console trace above, alert-rule/config validation, dashboard JSON, shutdown and Redis outage/recovery tests. Not executed: an end-to-end alert firing in a live Prometheus/Grafana stack (the assets and compose profile are provided; that demo needs the observability stack running for the alert `for:` durations).
