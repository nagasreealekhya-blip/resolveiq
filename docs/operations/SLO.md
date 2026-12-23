# Service levels, alerting and runbooks

This document defines ResolveIQ's service-level indicators (SLIs), service-level objectives
(SLOs), error budgets, alert routing and the on-call runbook. The rules live in
`ops/prometheus/slo-rules.yml`; operational alerts live in `ops/prometheus/alerts.yml`
(API/DB availability, 5xx ratio, p95 latency, SLA breaches, Redis outage, workflow
dead-letter/permanent failures); alert routing lives in `ops/alertmanager/alertmanager.yml`.

## Service-level objectives

Both SLOs use a **30-day rolling window** over HTTP requests recorded by the API metrics
(`http_requests_total`, `http_request_duration_ms_bucket`).

| SLO | SLI | Target | Error budget |
|---|---|---|---|
| Availability | non-5xx requests / all HTTP requests | **99.5%** | 0.5% (5 minutes per 1,000) |
| Latency | requests completed within 3,000 ms / all HTTP requests | **95%** | 5% |

The latency SLI is a **p95 proxy** computed from the Prometheus histogram bucket `le="3000"`;
it is not an exact quantile across mixed routes. Per-route latency budgets remain a follow-up.

Recording rules (`ops/prometheus/slo-rules.yml`, group `resolveiq-slo-recording`):

- `sli:http_availability:ratio_rate5m`, `...:ratio_rate30m`, `...:ratio_rate1h`, `...:ratio_rate6h`
- `sli:http_latency:ratio_under_3000ms_rate5m`
- `slo:http_availability:error_budget_ratio` (0.005), `slo:http_latency:error_budget_ratio` (0.05)

## Burn-rate alerts

Burn rate = observed error ratio divided by the error-budget ratio. Multi-window alerts require
a short and a long window to agree, reducing pages for brief spikes. Low-traffic guard rails
(`sum(rate(...)) > 0.1` or `> 0.05`) prevent division-by-zero-style false alarms.

| Alert | Severity | Condition | `for` | Meaning |
|---|---|---|---|---|
| `ResolveIQAvailabilityFastBurn` | critical | 5m and 1h availability burn > 14.4x budget (7.2% error ratio) | 2m | ~2% of the 30-day budget consumed in 1h |
| `ResolveIQAvailabilitySlowBurn` | warning | 30m and 6h availability burn > 6x budget (3% error ratio) | 15m | ~5% of budget consumed in 6h |
| `ResolveIQLatencyFastBurn` | warning | 5m latency budget burn > 14.4x (>72% of requests over 3s) | 5m | Severe latency regression |
| `ResolveIQApiDown` | critical (`ops/prometheus/alerts.yml`) | API scrape/health failure | 2m | Inhibits availability warnings/criticals for the same `instance` |
| `ResolveIQDatabaseDown` | critical (`ops/prometheus/alerts.yml`) | `resolveiq_database_up == 0` | 1m | Database readiness failed; requests needing DB will fail |
| `ResolveIQRedisDown` | warning (`ops/prometheus/alerts.yml`) | `resolveiq_redis_up == 0` | 1m | API fell back to per-instance memory for rate limits/claims cache; SSE fan-out local |
| `ResolveIQWorkflowDeadLetter` | warning (`ops/prometheus/alerts.yml`) | `increase(workflow_runs_total{status="DEAD_LETTER"}[15m]) > 0` | 5m | Automation exhausted retries after transient failures |
| `ResolveIQWorkflowPermanentFailure` | warning (`ops/prometheus/alerts.yml`) | `increase(workflow_runs_total{status="FAILED"}[15m]) > 0` | 5m | Automation hit a configuration/event error that retrying cannot fix |

Alert annotations point at this file's `#alert-runbook` anchor.

## Routing and local delivery path

`ops/alertmanager/alertmanager.yml` routes `severity="critical"` and `severity="warning"` to
the `resolveiq-webhook` receiver (`send_resolved: true`, max 20 alerts per batch) and inhibits
warning/critical availability alerts while `ResolveIQApiDown` is firing for the same instance.
Prometheus uses it via `ops/prometheus/prometheus.yml` (`alertmanagers: [alertmanager:9093]`).

The compose `observability` profile runs Prometheus, Grafana, Alertmanager and a local
validator/sink:

```powershell
docker compose --profile observability up -d prometheus grafana alertmanager alert-webhook
# Prometheus http://localhost:9090, Alertmanager http://localhost:9093,
# local sink health http://localhost:9095/healthz
```

`scripts/alert-webhook-sink.mjs` validates Alertmanager webhook payload version 4, logs one
structured line per delivery and returns 200 so Alertmanager marks the notification delivered.
For production, replace the webhook URL in a production Alertmanager config with the real
on-call channel (chat/email/paging endpoint); the repository's local sink is a validator, not
a paging service.

## Validation commands

```powershell
node scripts/ops-config-check.mjs
node --test scripts/lib/ops-config.test.mjs scripts/lib/alert-webhook.test.mjs scripts/lib/slo-report.test.mjs
# Offline report generation/drill fixture (no network, deterministic output):
node scripts/slo-report.mjs --input ops/prometheus/slo-report.fixture.json
# Live Prometheus query (30-day window by default):
node scripts/slo-report.mjs --prometheus http://localhost:9090 --window 30d --out slo-report.md
# Real binaries (Docker; also run in CI's docker job):
docker run --rm --entrypoint /bin/promtool -v "$PWD/ops/prometheus:/etc/prometheus:ro" prom/prometheus:latest check config /etc/prometheus/prometheus.yml
docker run --rm --entrypoint /bin/promtool -v "$PWD/ops/prometheus:/etc/prometheus:ro" prom/prometheus:latest check rules /etc/prometheus/alerts.yml /etc/prometheus/slo-rules.yml
docker run --rm --entrypoint /bin/amtool -v "$PWD/ops/alertmanager:/etc/alertmanager:ro" prom/alertmanager:v0.27.0 check-config /etc/alertmanager/alertmanager.yml
```

Static checks and rule/config lint prove the files parse and satisfy project invariants. They do
**not** prove a live delivery to an external paging channel or a 30-day SLO measurement; those
require a running observability stack/staging environment and are tracked as external items in
`docs/quality/VERIFICATION_REGISTER.md`.

## SLO reporting and local drill

`scripts/slo-report.mjs` generates a deterministic Markdown report from either an offline
normalized snapshot (`--input`) or live Prometheus instant queries (`--prometheus` /
`PROMETHEUS_URL`). It reports observed availability/latency, error-budget consumption and
remaining budget, and projects the three burn-rate alerts (missing/zero traffic reports
`NO_DATA`, never a false healthy result). Logic and rendering are pinned by
`scripts/lib/slo-report.test.mjs`.

A scheduled workflow (`.github/workflows/slo-report.yml`, Mondays 06:00 UTC plus manual dispatch)
runs the live report against the `PROMETHEUS_URL` repository secret and uploads the artifact; if
the secret is absent it records a notice and skips the live query (it does not fabricate a report).
The workflow has not executed against a real Prometheus host yet.

Local synthetic drill (2026-12-23): `ops/prometheus/slo-report.fixture.json` (explicitly labeled
synthetic, not measured staging telemetry) produced
[`docs/verification/slo-report-drill-2026-12-23.md`](../verification/slo-report-drill-2026-12-23.md):
availability 99.300% / latency 94.000% -> `BREACHED`, 140%/120% of error budget consumed, and all
three burn-rate alerts projected `FIRING`. This exercises the report path and runbook
expectations locally; it is **not** a real incident drill or a 30-day production history. A real
staging incident drill still needs the staging environment and real alert channel.

## Alert runbook

### ResolveIQAvailabilityFastBurn (critical)

1. Acknowledge the alert and check whether `ResolveIQApiDown` is also firing; fix availability
   first if the API is completely down (restart/redeploy/rollback per `docs/deployment.md`).
2. Check `GET /api/v1/health/ready` and `GET /api/v1/health` (503 means database/pool
   unreachable or saturated; see `docs/performance/benchmark.md` for pool sizing).
3. Inspect `http_requests_total{status=~"5.."}` by route and recent structured logs filtered by
   `traceId`/`x-request-id`; identify the failing dependency (PostgreSQL, Redis, AI provider).
4. Check the latest deployment/change window; if a rollout introduced the errors, roll back the
   image tag and verify `/health/ready` and login.
5. If errors continue, capture the failing route, status, request id and timestamps in the
   incident record and escalate to the on-call owner. Do not suppress the alert until the
   error ratio has been below threshold in both windows for at least the `for` duration.

### ResolveIQAvailabilitySlowBurn (warning)

1. Review the 30m and 6h availability SLI rules (`sli:http_availability:ratio_rate30m` and
   `...:ratio_rate6h`) to confirm a sustained trend rather than a short spike.
2. Triage the top 5xx route(s) and dependency health during business hours; create a ticket if
   not immediately actionable.
3. Check error-budget consumption and prioritize reliability work if the 30-day budget is at
   risk. Escalate to critical handling if the fast-burn condition becomes true.

### ResolveIQLatencyFastBurn (warning)

1. Identify the slow route(s) from `http_request_duration_ms_bucket` / logs; analytics and
   dashboard aggregations are the usual hot paths (see `docs/performance/benchmark.md`).
2. Check database connectivity/pool saturation, Redis availability and AI provider timeouts
   (AI must degrade to heuristic fallback, not block requests).
3. Compare against recent traffic or deploy changes; shed or defer non-critical bulk work.
   Roll back a latency regression if it coincides with a release.
4. If latency stays above the 3s budget for 5m, escalate to the on-call owner and record the
   affected endpoints and request samples.

### ResolveIQApiDown (critical)

Follow the existing API-down procedure in `docs/observability.md` and `docs/deployment.md`:
check probes, container state, logs, database readiness, then restart or roll back. This alert
inhibits availability warning/critical alerts for the same instance while firing.

### ResolveIQDatabaseDown (critical)

1. Check `GET /api/v1/health/ready` (503) and the API logs for Prisma connection errors
   (`P1001`, `P2024` pool timeout).
2. Verify PostgreSQL container/service state, disk space and `pg_isready`; check connection
   saturation against `max_connections` and the documented pool sizing.
3. Restart the database only after confirming disk/backup state; restore the latest verified
   dump (`docs/operations/BACKUP_RESTORE.md`) if corruption is suspected.

### ResolveIQRedisDown (warning)

1. Confirm `resolveiq_redis_up == 0` and inspect API logs for Redis connection errors. Requests
   continue via the in-process fallback, but rate limits and the permission-claims cache are
   per-instance and SSE fan-out is local, so a multi-instance deployment may temporarily allow
   more than the shared auth limit.
2. Restart/repair Redis (`REDIS_URL` target), verify the gauge returns to `1`, and confirm a
   second instance sees the same auth-rate-limit window.
3. If Redis stays down, reduce to a single API instance or accept the documented degraded-mode
   risk until Redis recovers.

### ResolveIQWorkflowDeadLetter (warning)

1. Inspect `GET /api/v1/workflows/runs?status=DEAD_LETTER` and the run `log`/`error` fields to
   identify the failing action (typically SMTP/email or a missing referenced entity).
2. Fix the downstream dependency or rule configuration, then trigger/replay the event if needed.
3. Review retry limits and the rule's conditions before re-enabling noisy automations.

### ResolveIQWorkflowPermanentFailure (warning)

1. Inspect `GET /api/v1/workflows/runs?status=FAILED`; a permanent failure is a configuration
   or event-shape error that retrying cannot fix.
2. Correct the rule definition (action allowlist/params/conditions) or the triggering payload.
3. Confirm the next dispatch succeeds; failures are counted per terminal run and never block
   the caller mutation.

### After any alert

- Add a timeline (detection, mitigation, resolution) and link the dashboard/query evidence.
- Record any follow-up items with owners; update this runbook if a step was wrong or missing.
- Run `node scripts/slo-report.mjs --prometheus <url>` against the live Prometheus endpoint for
  the SLO report; record the date/output here or attach it to the incident record.
