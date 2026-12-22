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

## 3. Alerts, SLOs, Alertmanager and dashboards
- Rules: `ops/prometheus/alerts.yml` (API down, database down, 5xx ratio > 5%, p95 > 2s, SLA breaches; validated with `promtool check rules`) and `ops/prometheus/slo-rules.yml` (7 recording rules + 3 error-budget burn-rate alerts). SLO definitions, thresholds and the on-call runbook: `docs/operations/SLO.md` (runbook anchor `docs/operations/SLO.md#alert-runbook`).
- Alertmanager: `ops/alertmanager/alertmanager.yml` routes critical and warning alerts to the `resolveiq-webhook` receiver and inhibits warning/critical availability alerts while `ResolveIQApiDown` fires for the same instance. `ops/prometheus/prometheus.yml` points Prometheus at `alertmanager:9093`.
- Local delivery sink: `scripts/alert-webhook-sink.mjs` validates Alertmanager webhook v4 payloads, logs one structured JSON line per delivery and exposes `/healthz`. The compose `observability` profile runs it as `alert-webhook` alongside `alertmanager`.
- Scrape config: `ops/prometheus/prometheus.yml` (production adds a bearer `metrics_token` file).
- Dashboard: `ops/grafana/dashboards/resolveiq-api.json` (9 panels: DB up, in-flight, uptime, SLA breaches, request rate, 5xx ratio, p95, DB p95 by model, heap).
- Edge rate limiting: `ops/edge/nginx.conf` limits `/api/v1/auth/*` to 10 requests/minute per client IP (burst 5) and other `/api/*` routes to 30 requests/second (burst 60), returning 429; connection limit 25, body limit 10m. Kubernetes uses `ops/k8s/ingress.yaml` + `ops/k8s/ingress-auth.yaml`. Static invariants are enforced by `node scripts/ops-config-check.mjs` and `scripts/lib/ops-config.test.mjs`.
- Run locally:
  ```powershell
  docker compose --profile observability up -d prometheus grafana alertmanager alert-webhook
  # Prometheus http://localhost:9090 · Alertmanager http://localhost:9093
  # Webhook sink health http://localhost:9095/healthz
  # Grafana http://localhost:3001 (password from GRAFANA_PASSWORD)
  ```
- Validate the operational configs:
  ```powershell
  node scripts/ops-config-check.mjs
  node --test scripts/lib/ops-config.test.mjs scripts/lib/alert-webhook.test.mjs
  ```
  CI's `docker` job also runs the real binaries: `promtool check config` / `check rules`, `amtool check-config` and `nginx -t`.

## Reliability
- **Graceful shutdown**: `enableShutdownHooks()` → `PrismaService.$disconnect()` and the SLA/retention timers are cleared (unit-tested in `common/shutdown.spec.ts`).
- **Redis outage/recovery**: `RedisState` degrades to in-process memory on connection errors and returns to Redis when it recovers; state written during the outage stays process-local (documented trade-off, tested in `common/shared-state.spec.ts`).

## Verified vs. not
Verified locally (2026-12-22): metrics tests, trace correlation + DB child spans with an in-memory exporter, the live console trace above, alert-rule/config validation, dashboard JSON, shutdown and Redis outage/recovery tests, plus `node scripts/ops-config-check.mjs` (edge zones, 7 SLO recording rules / 3 burn-rate alerts, Alertmanager routing) and the ops-config/alert-webhook unit tests (webhook sink accepts valid v4 deliveries and rejects malformed payloads). CI runs the real `promtool`, `amtool` and `nginx -t` checks.

Not executed locally: live Alertmanager delivery to an external on-call channel, a 30-day SLO measurement history, and an end-to-end SLO alert firing in a running Prometheus stack (the rules have `for:` durations and require traffic). Those stay tracked in `docs/quality/VERIFICATION_REGISTER.md` until real staging evidence exists.
