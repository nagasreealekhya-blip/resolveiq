# ADR 0016: Additive migrations, guarded seeding and verified backups

- Status: Accepted
- Date: 2026-12-22

## Context
The project has a single root Prisma schema shared by the API and tooling, a long-lived
development database created with `db push`, and production containers that must never modify
data implicitly. Losing or silently diverging the database is the worst failure mode.

## Decision
- One schema at `prisma/schema.prisma`; migrations live in `prisma/migrations/` and are
  additive. Fresh databases use `prisma migrate deploy`; push-created databases keep
  `db push` or are converged with `migrate resolve` + deploy (both were proven to reach an
  identical final schema with an empty diff in both directions).
- Containers never auto-run `db push` or migrations at startup; schema setup is an explicit
  one-off step.
- Seeding is idempotent (safe to run twice) and production seeding requires four distinct,
  non-demo `SEED_*` passwords of at least 12 characters; the guard was proven to fail closed
  and pass with strong values.
- Backups are `pg_dump` files restored into a scratch database and verified row-for-row
  (`scripts/restore-verify.mjs`); a migration rollback drill is recorded.
- Docker Compose has no default database password or JWT secret: it fails fast when they are
  missing, and all published ports are loopback-bound.

## Consequences
- A migration that cannot be applied forward must be handled with a new migration, not by
  editing history; the rollback drill covers the escape hatch.
- Development and production paths differ (`push` vs `deploy`) by design; the convergence check
  is what keeps them honest.
- Restore verification needs a spare database name and local PostgreSQL access.
