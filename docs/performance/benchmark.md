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
