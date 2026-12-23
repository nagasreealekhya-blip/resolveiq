# ADRs

Architecture Decision Records for the boundaries that shape the codebase.
Format: context → decision → consequences, including the costs.

| ADR | Decision |
|---|---|
| [0001](0001-monorepo.md) | pnpm monorepo with one root Prisma schema |
| [0002](0002-nestjs-prisma-postgres.md) | NestJS + Prisma + PostgreSQL for the API |
| [0003](0003-cookie-auth-refresh-rotation.md) | httpOnly cookie auth with rotating hashed refresh tokens |
| [0004](0004-db-reloaded-permissions.md) | DB-reloaded permission claims and any-of permission semantics |
| [0005](0005-single-organization.md) | Single-organization boundary (no tenant column yet) |
| [0006](0006-service-layer.md) | Controllers are HTTP delegates; rules live in services |
| [0007](0007-ai-advisory-fallback.md) | AI is advisory, validated and falls back deterministically |
| [0008](0008-concurrency-idempotency.md) | Optimistic version guards and idempotency keys |
| [0009](0009-observability.md) | Prometheus metrics plus opt-in OpenTelemetry tracing |
| [0010](0010-multi-tenancy.md) | Multi-tenancy design spike (accepted: not implemented for the single-org product) |
| [0011](0011-frontend-modules.md) | Web feature modules, shared contracts with two consumers, import-cycle and boundary fitness checks |
| [0012](0012-api-contract.md) | The OpenAPI document is the executable API contract (drift, compatibility, runtime sweep, sanitization) |
| [0013](0013-notification-delivery.md) | Notification rows are the source of truth; SSE push with Redis pub/sub across instances |
| [0014](0014-sla-time-model.md) | SLA clocks use configurable business hours and holidays with a locked breach sweep |
| [0015](0015-ai-quality-policy.md) | AI quality is measured on held-out data; the heuristic stays the default |
| [0016](0016-schema-evolution.md) | Additive migrations, guarded seeding and verified backups |
| [0017](0017-approval-integrity.md) | Approval integrity and server-computed risk scores |

Related detail: `docs/DECISIONS.md` (running list of tactical choices), `docs/audit/TRANSACTION_BOUNDARIES.md`, `docs/observability.md`, `docs/SAAS_ASSESSMENT.md`.
