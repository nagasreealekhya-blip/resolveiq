# PgBouncer (multi-instance connection pooling)

`pgbouncer.ini` is a ready-to-adapt transaction-pooling configuration for
deployments with several API instances. It is checked statically in CI
(`node scripts/ops-config-check.mjs` → `checkPgbouncer`); no PgBouncer process
runs in this repository's local stack.

## When you need it

PostgreSQL on the reference instance allows 100 connections. Prisma's default
pool is `2 * CPU + 1` (25 on the 12-core dev host), so more than three API
instances would exhaust PostgreSQL. Either set an explicit
`?connection_limit=..&pool_timeout=..` per instance, or put PgBouncer in front:

```
# .env / deployment secrets
DATABASE_URL="postgresql://resolveiq:<password>@pgbouncer:6432/resolveiq?schema=public&pgbouncer=true&connection_limit=10"
```

## Rules encoded in the check

- `pool_mode = transaction` - session pooling would pin one PostgreSQL
  connection per client; statement pooling would break multi-statement
  transactions.
- `default_pool_size` is set and at most 25 - the pooler must not open more
  server connections than the measured demand.
- `max_client_conn` is set - the client ceiling must be explicit.
- `ignore_startup_parameters` includes `extra_float_digits` - Prisma sends it
  and PgBouncer rejects it otherwise.
- `auth_type` is not `trust`/`plain`.
- Both `[databases]` and `[pgbouncer]` sections exist.

## Operational notes

- `pgbouncer=true` in `DATABASE_URL` makes Prisma avoid prepared statements,
  which transaction pooling cannot guarantee across backends.
- Transaction-scoped advisory locks (the SLA sweep uses
  `pg_try_advisory_xact_lock`) remain correct under transaction pooling;
  session-level locks and `SET` outside a transaction would not.
- Monitor with `SHOW POOLS;` / `SHOW STATS;` on the admin console; alert when
  `sv_active` approaches `default_pool_size`.
- `userlist.txt` is not committed - see `userlist.txt.example`.
