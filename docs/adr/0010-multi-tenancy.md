# ADR 0010: Multi-tenancy design spike (not implemented)

- Status: Accepted (2026-12-20: product direction is a single-organization enterprise ITSM; multi-tenancy stays unimplemented and is revisited only if a second independent organization becomes a real requirement)
- Date: 2026-12-20
- Related: ADR 0005, `docs/SAAS_ASSESSMENT.md`

## Context
ADR 0005 deliberately keeps ResolveIQ single-organization: there is no tenant key anywhere,
`User.email` is globally unique, and roles/permissions are global. Serving two independent
organizations from one instance is therefore unsafe today, while serving several departments inside
one organization already works through `Team`.

Whether multi-tenancy is worth building is a product decision, not an engineering one. This ADR
records the design and the decision criteria only; **no production code or schema was changed**.

## Decision
Do not implement multi-tenancy now. If a second independent organization becomes a real
requirement, implement the shared-database / shared-schema design with row-level scoping described
in `docs/SAAS_ASSESSMENT.md`:

1. `Organization` model plus a non-null `organizationId` on every tenant-owned entity.
2. Composite uniqueness (`[organizationId, email]`, `[organizationId, name]`).
3. Enforcement in depth: `org` claim reloaded from the DB by `JwtAuthGuard`, a Prisma scoping
   helper that ANDs the tenant filter into every query, and PostgreSQL Row-Level Security as the
   second line behind a dedicated DB role.
4. Two-phase migration: additive/backfill first, then enforce (swap uniques, enable scoped reads
   in shadow mode, then RLS), with a documented rollback drill.
5. Per-tenant concerns designed explicitly: seed templates, SMTP, storage prefixes, billing
   placeholders, export/erasure.

Database-per-tenant and schema-per-tenant were rejected for the expected ~100-user scale: the
isolation gain does not justify the operational and migration cost.

## Consequences
- The product stays honest and safe as a single-organization deployment.
- A second organization requires either a separate deployment (cheap, available today) or the
  dedicated multi-tenant project above (large, touches nearly every query).
- Revisit when: a paying second organization exists, or a SaaS launch is committed. Until then,
  `docs/SAAS_ASSESSMENT.md` is the reference and README states the boundary.
