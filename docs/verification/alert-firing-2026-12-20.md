# Live alert firing (2026-12-20)

First captured live firing of a repository alert rule (previously only
`promtool check rules` had been run).

## Setup
- API built from the current tree and run natively on `:4000` (`NODE_ENV=development`
  so `/api/v1/metrics` is open without a token; production keeps the token gate).
- Prometheus `prom/prometheus:latest` in a container, scraping
  `host.docker.internal:4000/api/v1/metrics` every 5 s, with the repository's real
  `ops/prometheus/alerts.yml` mounted read-only.
- Target confirmed `health=up` before the test; `/api/v1/metrics` returned 200 with
  `http_requests_total` present.

## Action
- API process stopped at `2026-12-20T09:36:12Z`.
- `ResolveIQApiDown` (`up{job="resolveiq-api"} == 0`, `for: 2m`) became pending, then
  **firing** with `activeAt 2026-12-20T09:36:20Z`, observed firing at `09:38:56Z`.
- The other four rules stayed `inactive`; all rules reported `health: ok`.

Captured snapshot: `alert-firing-2026-12-20.json` (the `name` field is
`labels.alertname` from Prometheus's `/api/v1/alerts`).

This proves rule evaluation and state transitions in a real Prometheus. It does not
prove delivery to Alertmanager or a notification channel, which is not configured in
this repository.
