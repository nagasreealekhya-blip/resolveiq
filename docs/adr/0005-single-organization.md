# ADR 0005: Single-organization boundary

- Status: Accepted
- Date: 2026-12-18

## Context
Every entity is implicitly one organization's data. Multi-tenancy (tenant column, row-level
isolation, per-tenant config) is a large, security-sensitive change that is only worth doing when a
second organization actually exists.

## Decision
Deploy as a single organization. `Team` is the department boundary for incident isolation
(agents see own/team/untriaged only), and no `organizationId` is added to the schema. The assessed
multi-tenant design is documented in `docs/SAAS_ASSESSMENT.md` instead of being half-implemented.

## Consequences
- Simpler queries, indexes and authorization.
- Serving several organizations requires either separate deployments or the documented
  multi-tenant project (tenant column + enforcement in every query), not a configuration toggle.
- Product documentation and README state this boundary explicitly.
