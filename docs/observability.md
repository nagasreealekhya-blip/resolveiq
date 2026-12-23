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
| `resolveiq_redis_up` | gauge | — (1 healthy, 0 degraded to in-memory fallback) |
| `workflow_runs_total` | counter | `status` (SUCCEEDED, FAILED, DEAD_LETTER) |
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
- Rules: `ops/prometheus/alerts.yml` (8 alerts: API down, database down, 5xx ratio > 5%, p95 > 2s, SLA breaches, Redis down, workflow dead-letter and permanent failure; validated with `promtool check rules` in CI and statically by `ops-config-check.mjs`) and `ops/prometheus/slo-rules.yml` (7 recording rules + 3 error-budget burn-rate alerts). SLO definitions, thresholds and the on-call runbook: `docs/operations/SLO.md` (runbook anchor `docs/operations/SLO.md#alert-runbook`).
- SLO report: `scripts/slo-report.mjs` (+ pure `scripts/lib/slo-report.mjs`, tests `slo-report.test.mjs` 7/7) renders availability/latency/burn-rate status from either `--input <fixture.json>` or live Prometheus (`--prometheus <url>`). Local synthetic drill output: `docs/verification/slo-report-drill-2026-12-23.md` (explicitly synthetic, not staging telemetry).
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
- **Redis outage/recovery**: `RedisState` degrades to in-process memory on connection errors and returns to Redis when it recovers; state written during the outage stays process-local (documented trade-off, tested in `common/shared-state.spec.ts`). The `resolveiq_redis_up` gauge flips to 0 during fallback and back to 1 on recovery (unit-tested).
- **Workflow failures**: each terminal workflow run increments `workflow_runs_total{status="SUCCEEDED"|"FAILED"|"DEAD_LETTER"}` (unit-tested in `workflows.service.spec.ts`), backing the dead-letter and permanent-failure alerts.

## Verified vs. not
Verified locally (2026-12-23): metrics tests (including `resolveiq_redis_up` outage/recovery and `workflow_runs_total` terminal-status counters), trace correlation + DB child spans with an in-memory exporter, the live console trace above, alert-rule/config static validation (`node scripts/ops-config-check.mjs`: edge zones, 8 alerts with required metrics/runbooks, 7 SLO recording rules / 3 burn-rate alerts, Alertmanager routing), ops-config/alert-webhook/slo-report unit tests, and offline SLO report generation from the synthetic drill fixture. CI runs the real `promtool`, `amtool` and `nginx -t` checks.

Not executed locally: live Alertmanager delivery to an external on-call channel, a 30-day SLO measurement history, a real staging incident drill, and an end-to-end SLO alert firing in a running Prometheus stack (the rules have `for:` durations and require traffic). Those stay tracked in `docs/quality/VERIFICATION_REGISTER.md` until real staging evidence exists.
