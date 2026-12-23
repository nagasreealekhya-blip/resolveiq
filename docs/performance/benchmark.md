# Performance Benchmark — 100k-incident dataset (2026-12-18)

Method: scratch DB `resolveiq_perf` (local PostgreSQL 16, same Windows host for
before/after), schema from `prisma migrate deploy`, data from
`scripts/gen-dataset.mjs --count=100000 --seed=42` (deterministic; ~49s to
generate). Plans measured with `scripts/explain-hot-queries.mjs`
(`EXPLAIN (ANALYZE, BUFFERS)`); service timings from calling the compiled
`AnalyticsService` in-process against the perf DB. The perf DB is throwaway
state — reproduce with the commands in the generator header.

## Dataset shape

- 100,000 incidents over 365 days (recent-skewed: ~21k in the last 30 days), statuses/priorities weighted like a real queue (OPEN 12% … CLOSED 12%, CRITICAL 5%)
- 251 users (50 agents, 200 employees, 1 manager, role-assigned), 8 teams, 8 categories, 4 SLA policies (CRITICAL→LOW)

## Findings (EXPLAIN, 100k rows)

| Query | Plan | Execution |
|---|---|---|
| Overview base count (30d) | Bitmap Index Scan on `Incident_createdAt_idx` | 73ms |
| Incident list newest-first (page 1) | Index Scan Backward on `Incident_createdAt_idx` + Limit | **0.07ms** |
| Incident list status+team filter | Index Scan Backward on `Incident_createdAt_idx` + Limit | 0.6ms |
| Workload open-by-agent groupBy | Seq Scan + HashAggregate (61% of rows match — seq scan is correct) | 112ms |
| SLA breaches list (empty table) | Sort + Limit over 0 rows | 0.05ms (new index added for scale, below) |

Existing single-column indexes are used well by the planner. **No new Incident
indexes were justified**: range scans already ride `createdAt`, and the one
seq scan (workload) matches ~61% of the table, where an index would be slower.

## The actual problem: row transfer, not the scan

- `overview()` (old) fetched **every in-range incident into Node** (21,029 rows for 30d; 100,000 for 365d — a 109ms seq scan plus 100k-row transfer/JS filtering for averages, compliance, overdue and trend).
- `scorecards()` (old) ran **one findMany per agent** (~50 round-trips, ~390 rows each).

## Fix (this pass)

- `overview`: one SQL aggregate (`FILTER` counts + `avg(EXTRACT(EPOCH …))`) for total/open/critical/resolved/closed/compliance/overdue/averages, plus a `date_trunc('day')` trend group-by — both returning ≤366 rows instead of ≤100k. Aggregate query alone: **59ms** (30d).
- `scorecards`: one `GROUP BY "assigneeId"` aggregate for all agents (was 50 queries) — **62–84ms** end-to-end in-process, 51 cards.
- Indexes added (migration `20261218140000_add_perf_indexes`): `SLAEvent(type, createdAt)` for the breaches list and `IncidentHistory(createdAt)` for dashboard recent-activity — both are "filter/order by time over a growing table" shapes the current plans sort explicitly.
- Full `overview()` in-process (aggregate + trend + 3 groupBys + workload + teams + recent): **~830ms (30d) / ~1.2s (365d)** first-call against 100k rows. The remaining time is the other (already-aggregated) queries, not the rewritten path.

## Correctness catch during verification

Raw-SQL `Date` parameters arrive as `timestamptz` and were being cast through
the session timezone, shifting range boundaries vs Prisma ORM semantics
(20,930 vs 21,028 rows — caught by an independent cross-check count). Fixed by
casting bounds `AT TIME ZONE 'UTC'` (matching Prisma's UTC wall-time storage)
and using `(now() AT TIME ZONE 'UTC')` for overdue; cross-check then matches
exactly (21,028). Pinned by `analytics.service.spec.ts`.

## Budgets going forward

- Dashboard overview (30d) p95 < 1s at 100k incidents on this host class — currently met (~0.83s first-call in-process; DB aggregate itself ~60ms).
- Scorecards (30d) < 200ms — currently ~62–84ms.
- Incident list page 1 < 10ms — currently 0.07ms.

Re-run: `scripts/gen-dataset.mjs` → `scripts/explain-hot-queries.mjs` against
any `resolveiq_perf*` database; compare with the table above.

## Concurrency ladder (2026-12-18, single API instance, dev dataset, this Windows host)
`node scripts/load-test-auth.mjs <concurrency> 300` (mixed authenticated endpoints:
incidents, KB, notifications, analytics/overview):
| Concurrency | Requests | Errors | Throughput | p50 | p95 | p99 |
|---|---|---|---|---|---|---|
| 25  | 300 | 0 | 69.6 rps  | 227ms | 916ms  | 1402ms |
| 50  | 300 | 0 | 82.9 rps  | 429ms | 1466ms | 1605ms |
| 100 | 300 | 0 | 97.7 rps  | 721ms | 2276ms | 2366ms |

Per-endpoint averages at 100 concurrency: analytics/overview 1722ms (the known aggregation
cost), notifications 813ms, incidents 583ms, KB 574ms. Zero errors at every level; latency grows
with concurrency because the analytics aggregate is CPU/DB bound on one instance. This is a
single-machine measurement, not a capacity promise.

## Multi-instance and storage (2026-12-18)
- `scripts/multi-instance-check.mjs` (two API containers + Redis): shared auth rate-limit window
  (6th request 429 on either instance), API stays up during a Redis outage and recovers, a
  session created on instance A reads data on instance B, and without Redis each instance keeps
  its own window. All checks PASS.
- S3-compatible attachment storage (`@aws-sdk/client-s3`, path-style) verified live against an
  S3 server in Docker: upload through the API ? object stored ? download streamed back with
  identical content. Local filesystem storage remains the default.
- Backup/restore: `pg_dump` custom format ? `pg_restore` into a scratch DB ? 80 incidents and
  41 users match the source exactly.

## SLA compliance: SQL aggregate vs row transfer (2026-12-19)

`SlaService.compliance()` used to load every resolved incident with a deadline into Node and
filter there. It now runs one aggregate. Measured against the existing `resolveiq_perf`
database (100,000 incidents; 31,818 resolved with a deadline) with the Prisma client in-process
on this Windows host, five runs after warm-up:

| Approach | Rows transferred | Median | Runs (ms) |
|---|---|---|---|
| `findMany` + JS filter (old) | 31,818 | 230.8 ms | 226.9, 230.8, 234.6, 240.6, 221.0 |
| SQL aggregate (new) | 1 | 16.6 ms | 16.6, 20.4, 16.4, 18.1, 16.0 |

Both return identical counts (31,818 due, 30,592 within deadline → 96.15%). About 14x faster,
and the row transfer is gone; the gap grows with the number of resolved incidents.

## Backup and restore timing (2026-12-19)

`pg_dump -Fc` of the 100k-incident perf database, then `pg_restore` into a fresh scratch database
(same host, PostgreSQL 16):

| Step | Result |
|---|---|
| Dump | 2.3 s (9.3 MB, custom format) |
| Restore | 11.7 s |
| Restored contents | 100,000 incidents, 251 users — matches the source |

## Connection-pool comparison (2026-12-19)

Prisma pool size set with `connection_limit` on the `DATABASE_URL`; same API build, same dev
dataset, `node scripts/load-test-auth.mjs 50 300`, one run per setting on this Windows host
(12 cores; the Prisma default is cores x 2 + 1 = 25):

| connection_limit | Errors | Throughput | p50 | p95 | p99 |
|---|---|---|---|---|---|
| 25 (default) | 0 | 449.1 rps | 78 ms | 232 ms | 267 ms |
| 10 | 0 | 297.6 rps | 96 ms | 411 ms | 570 ms |
| 30 | 0 | 231.8 rps | 102 ms | 779 ms | 991 ms |

Zero errors at every size. The default measured best, so there is no evidence here that raising
or lowering it helps. These are single runs on a shared host and are directional only; a real
tuning decision needs repeated runs on the target hardware.

Proposed recovery objectives for this deployment size (an operator decision, not a guarantee):
**RPO <= 24 h** with daily dumps (<= 1 h if WAL archiving is added), **RTO <= 30 min** including
image pull, migrations and readiness checks. The measured restore is ~12 s; the rest is
operational overhead. Latest drill (2026-12-22: backup 1 s, restore+verify 7.4 s) is recorded in
`docs/operations/BACKUP_RESTORE.md`.

## Nightly load gate with p50/p95/p99 budgets (2026-12-19)

`scripts/load-test-auth.mjs` now enforces regression budgets when they are configured (plain
interactive runs are unchanged). `.github/workflows/load-nightly.yml` runs it daily against a
seeded API and fails the workflow on a breach:

| Budget | Value | Rationale |
|---|---|---|
| `MAX_ERROR_RATE` | 0 % | any failed request is a regression |
| `BUDGET_P50_MS` | 1500 | ceiling on a single GitHub runner, well above the measured dev-host p50 |
| `BUDGET_P95_MS` | 4000 | catches the analytics path degrading |
| `BUDGET_P99_MS` | 6000 | tail-latency guard |
| `BUDGET_ENDPOINT_MS` | see below | per-endpoint p95 ceilings so one slow path is not averaged away |

Per-endpoint budgets (added 2026-12-23) are a JSON map read by the same script:
`BUDGET_ENDPOINT_MS='{"analytics":2500,"incidents":1500,"notifications":1500,"knowledge-base":1500}'`
(a plain number means p95; the object form also accepts `p50`/`p99`/`errorRate`, and a budget for an
endpoint that produced no samples counts as a breach so a renamed path cannot silently escape the
gate). The values are ~3× the measured dev-host p95 at 50 concurrency (analytics 821 ms, incidents
581, notifications 564, KB 488; global p95 681 ms) - regression ceilings with headroom for runner
noise, not targets. The parsing/percentile/gate logic lives in `scripts/lib/load-budget.mjs` with
14 unit tests wired into CI.

These are **regression ceilings for one runner, not capacity promises**; tune them from the
committed ladder on the target hardware. Locally:

```powershell
$env:BUDGET_P50_MS="1500"; $env:BUDGET_P95_MS="4000"; $env:BUDGET_P99_MS="6000"; $env:MAX_ERROR_RATE="0"
node scripts/load-test-auth.mjs 50 400
# breach => stderr "BUDGET FAIL: ..." and exit code 1 (verified with an impossible 1ms budget)
```

A `BUDGET PASS`/`BUDGET FAIL` line goes to stderr while the JSON report stays on stdout, so the
nightly workflow can `tee` the report to an artifact without polluting it.

## Overview cache (2026-12-20)

`/analytics/overview` (the slowest endpoint) now caches its computed payload in the shared
state (Redis when `REDIS_URL` is set, else in-memory) for `ANALYTICS_CACHE_TTL_MS` (default
15000; `0` disables). The cache key includes the caller id, sorted roles and every filter
(`from/to/days/teamId/priority/status`), so one user's visibility-scoped result can never be
served to another. Staleness is bounded by the TTL only - there is no cross-service
invalidation, which is a deliberate trade-off for a dashboard.

Same load profile (`node scripts/load-test-auth.mjs 25 200`, one run each, this host):

| Setting | Errors | p50 | p95 | p99 |
|---|---|---|---|---|
| Before (no cache) | 0 | 169ms | 1769ms | 2325ms |
| After (15s cache) | 0 | 287ms | **1324ms** | **2067ms** |

Both tails improved (-25% p95, -11% p99); p50 moved the other way in these single runs, so
treat the deltas as directionally useful, not precise. The analytics endpoint itself is served
from cache after the first request in each TTL window.

## Connection pool behaviour (`scripts/pool-check.mjs`, re-measured 2026-12-22)

Measured against a scratch `resolveiq_perf` database with Prisma's `connection_limit`/`pool_timeout`
URL parameters, burst = 5 concurrent queries of 400 ms each:

| Pool | Timeout | Succeeded | P2024 (pool timeout) | Wall time |
|---|---|---|---|---|
| 1 | 1 s | 3 | **2** | 1374 ms |
| 5 | 5 s | **5** | 0 | 631 ms |

What this proves: a saturated pool fails fast with Prisma `P2024`, which the API maps to
**503 + Retry-After** instead of a generic 500 (unit-tested in `common/http.spec.ts`), and a
right-sized pool absorbs the same burst with no errors.

Live sizing measurement (2026-12-22): with the default pool (`2 * CPU + 1` = **25** on this
12-CPU host) and the API under the 100-concurrency × 300-request mixed load, `pg_stat_activity`
sampled every 150 ms for 60 s (203 samples) showed **21 concurrent connections** (median = p95 =
peak = 21) while the load finished 300/300 with **0 errors** (381 rps warm, p95 608 ms). So the
observed demand at 100 users fits the default pool with ~19% headroom, and no pool-size change
is justified by this measurement.

Sizing guidance: PostgreSQL has a fixed `max_connections` (**100** on this instance), so per-instance
pool size must satisfy `instances * connection_limit + reserved < max_connections`. At the default
25, **more than 3 API instances would exhaust it** (4 × 25 = 100): for multi-instance deployments set
an explicit `?connection_limit=..&pool_timeout=..` on `DATABASE_URL` (e.g. 20 per instance at 4
instances) or put PgBouncer in front. A validated transaction-pooling config is in
`ops/pgbouncer/` (`pgbouncer.ini` + README; statically checked by `scripts/ops-config-check.mjs`).
Redis *failover* remains unmeasured (needs a second host);
Redis outage/recovery is covered by `shared-state.spec.ts`.

## Overview cache single-flight (2026-12-23, measured)

At 100-way concurrency every analytics request missed the 15 s cache at the same instant and
recomputed the same aggregates in parallel - `/analytics/overview` still averaged ~1 s even though
a warm request is served in ~19 ms. `AnalyticsService.overview` now coalesces concurrent misses for
the same cache key into one computation (process-local; with several API instances each computes
once per instance, since a cross-instance lock was not justified by the measured load), and exposes
`analytics_cache_lookups_total{result="hit"|"miss"|"coalesced"}`.

`node scripts/load-test-auth.mjs 100 300` on this host, before vs after (single runs - direction,
not precision):

| Run | Errors | p50 | p95 | p99 | analytics avg | rps |
|---|---|---|---|---|---|---|
| Before | 0 | 435 ms | 1569 ms | 1736 ms | 978 ms | 158 |
| After, run 1 | 0 | 310 ms | 1265 ms | 1303 ms | 677 ms | 211 |
| After, run 2 | 0 | 319 ms | **520 ms** | **587 ms** | **186 ms** | 278 |

Across the two after-runs the new metric shows 150 analytics lookups: **1 miss, 68 coalesced,
81 hits** - the mechanism working exactly as intended. Honest limits: the 500 ms p95 target is
still marginally missed in the best run (520 ms) and clearly missed in the colder one, and this is
a single-host mixed-load smoke, not a capacity claim. The gain is in the analytics path; the other
three endpoints (~320-440 ms each) now dominate.

## Concurrency ladder extension: 200 and 500 (2026-12-23, single API instance, this host)

Same script/profile as the ladder above (`node scripts/load-test-auth.mjs <concurrency> 400`),
run to find the saturation point rather than to claim capacity:

| Concurrency | Requests | Errors | Throughput | p50 | p95 | p99 |
|---|---|---|---|---|---|---|
| 50  | 400 | 0 | ~190 rps | 319 ms | 681 ms | 822 ms |
| 200 | 400 | 0 | 187.6 rps | 871 ms | 2009 ms | 2037 ms |
| 500 | 400 | 0 | 185.8 rps | 1706 ms | 2030 ms | 2046 ms |

Per-endpoint p95 at 200 / 500 concurrency: analytics 2037 / 1376 ms, incidents 997 / 1899 ms,
KB 992 / 1896 ms, notifications 1292 / 2045 ms. Reading honestly: throughput saturates at
~186 rps between 200 and 500 concurrent clients, and extra concurrency queues (p50 rises 2x)
instead of erroring - **0 errors at every level**. The analytics cache keeps analytics from being
the worst path at 500; the remaining endpoints are now bounded by the single instance's event
loop/DB round-trips. These are single-host measurements, not capacity promises.

## Soak smoke (2026-12-23, measured)

`load-test-auth.mjs 25 100` in a loop for 7 minutes against one API process, sampling its working
set after every run: **46 runs, 4,600 requests, 0 errors**, worst run p95 788 ms, RSS **157.7 MB**
at the start, **157.7 MB** peak and **123.9 MB** at the end - no upward memory trend in the window.
This is a smoke, not the register's 30-minute soak (D12): it is shorter and single-instance, so it
can only rule out a fast leak, not a slow one.
