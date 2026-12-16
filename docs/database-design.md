# Database Design
Normalized PostgreSQL via Prisma (prisma/schema.prisma). UUID PKs, FKs with cascade/set-null as appropriate, unique constraints (emails, role/permission codes, join pairs, KB feedback), indexes on incident status/priority/assignee/reporter/createdAt/due dates, audit action/time. Soft-delete for incidents/users (deletedAt). Migrations: `db:migrate` (dev) / `db:push` (first setup). Seed idempotent upserts.
Full-text: KB endpoint uses PG tsvector query; no generated column migration required (fallback contains-search).
