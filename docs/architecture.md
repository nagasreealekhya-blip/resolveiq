# Architecture

ResolveIQ is a pnpm-workspace monorepo: a Next.js web app talks to a NestJS API over REST (`/api/v1`); the API owns all authorization and business rules and persists via Prisma to PostgreSQL. Ollama is an optional AI provider behind `AiService` — when unreachable (or past its timeout), a Zod-validated deterministic heuristic takes over, so the product never hard-depends on a model.

## System context

```mermaid
flowchart LR
    subgraph Users
      EMP[Employee]
      AGT[Agent]
      MGR[Manager]
      ADM[Super Admin]
    end
    WEB[Next.js 15 Web App<br/>apps/web · React 19 · Tailwind · TanStack Query]
    API[NestJS 11 API<br/>apps/api · REST /api/v1 · Swagger]
    DB[(PostgreSQL 16<br/>Prisma ORM)]
    OL[Ollama optional<br/>local LLM]
    FS[(storage/uploads<br/>attachments, not public)]
    EMP --> WEB
    AGT --> WEB
    MGR --> WEB
    ADM --> WEB
    WEB -->|"httpOnly cookie auth"| API
    API --> DB
    API -->|"classify / chat (timeout + fallback)"| OL
    API --> FS
```

## Request lifecycle (authZ freshness + observability)

```mermaid
sequenceDiagram
    participant B as Browser
    participant G as JwtAuthGuard
    participant P as PermissionsGuard
    participant C as Controller (DTO-validated)
    participant DB as PostgreSQL
    B->>G: cookie access_token
    G->>G: verify JWT signature/expiry
    G->>DB: reload roles+permissions (15s cache, reject inactive/deleted)
    G->>P: fresh claims
    P->>P: SUPER_ADMIN bypass or permission match?
    alt denied
      P-->>B: 403 {statusCode,message,requestId,path}
    else allowed
      P->>C: dispatch (class-validator DTO, whitelist)
      C->>DB: Prisma query (parameterised)
      C-->>B: response + x-request-id · structured request log
    end
```

## Domain model (simplified)

```mermaid
erDiagram
    USER ||--o{ USERROLE : has
    ROLE ||--o{ USERROLE : grants
    ROLE ||--o{ ROLEPERMISSION : includes
    PERMISSION ||--o{ ROLEPERMISSION : included_in
    USER ||--o{ TEAMMEMBER : member_of
    TEAM ||--o{ TEAMMEMBER : has
    USER ||--o{ INCIDENT : reports
    USER ||--o{ INCIDENT : assigned
    TEAM ||--o{ INCIDENT : owns
    INCIDENTCATEGORY ||--o{ INCIDENT : categorizes
    PROBLEM ||--o{ INCIDENT : groups
    SLAPOLICY ||--o{ INCIDENT : governs
    INCIDENT ||--o{ INCIDENTCOMMENT : has
    INCIDENT ||--o{ INCIDENTATTACHMENT : has
    INCIDENT ||--o{ INCIDENTHISTORY : tracked_by
    USER ||--o{ SERVICEREQUEST : requests
    SERVICEREQUEST ||--o{ SERVICEREQUESTAPPROVAL : approvals
    CHANGEREQUEST ||--o{ CHANGEAPPROVAL : approvals
    USER ||--o{ KNOWLEDGEARTICLE : authors
    KNOWLEDGEARTICLE ||--o{ KNOWLEDGEFEEDBACK : receives
    USER ||--o{ ASSET : assigned
    TEAM ||--o{ ASSET : owns
    USER ||--o{ RISK : owns
    INCIDENT ||--o{ AIPREDICTION : predicted_by
    USER ||--o{ NOTIFICATION : receives
    USER ||--o{ AUDITLOG : acted_in
```

## Deployment (Docker Compose)

```mermaid
flowchart TB
    subgraph compose["docker compose"]
      WEBc["web - Next.js :3000"]
      APIc["api - NestJS :4000"]
      DBc[("db - PostgreSQL 16 - pgdata volume")]
      WEBc -->|"NEXT_PUBLIC_API_URL build-time"| APIc
      APIc --> DBc
    end
    OPS["Operator step, never at container start:<br/>migrate deploy, then seed"] -.-> APIc
    BK["backup-db.mjs pg_dump"] -.-> DBc
```

Schema setup is a deliberate, separate operator step — containers never auto-migrate at startup. Fresh installs: `migrate deploy` (baseline + incremental migrations in `prisma/migrations/`); existing push-created databases: `migrate resolve --applied` ×2 then `migrate deploy` (verified to converge to the identical schema — see `docs/history/RELEASE_READINESS.md`).

## Workflows

Incident lifecycle `OPEN → ASSIGNED → IN_PROGRESS → (PENDING) → RESOLVED → CLOSED`, with `REOPENED` loops; transitions enforced server-side (`TRANSITIONS` map in `apps/api/src/common/helpers.ts`). Service requests and changes require designated approvers (changes: unanimous). SLA deadlines are computed in business hours (Mon–Fri 09:00–18:00 server TZ, skipping `Holiday` rows) by an in-process 60s scheduler that records breaches.

## Key decisions

- **Single-organization deployment.** `Team` is the department-equivalent; there is no tenant key. Multi-tenancy is assessed (not implemented) in `docs/SAAS_ASSESSMENT.md`.
- **Authorization in layers:** httpOnly cookie JWT (15m) + rotating DB-hashed refresh tokens; permissions reloaded from DB per request (15s cache) so demotion/deactivation is effective almost immediately; refresh-token reuse revokes the whole session family.
- **AI as suggestion, never execution:** predictions are stored with accept/reject; nothing privileged runs automatically; every AI output is schema-validated, with a deterministic offline fallback.
- **Shared state and real-time fan-out:** rate-limit counters and the permission-claims cache use `SharedState` — Redis when `REDIS_URL` is set (multi-instance safe), bounded in-memory otherwise. No job queue: at the ~100-user target, the in-process SLA scheduler + DB notifications are sufficient. Each scheduler tick runs inside a transaction guarded by `pg_try_advisory_xact_lock`, so when several API replicas run, only one performs a sweep at a time (the lock is released on commit/rollback). SSE notification streams deliver locally and bridge across API instances via Redis pub/sub when `REDIS_URL` is set; if Redis is unavailable they stay process-local and the web client's bounded polling covers gaps.
- Full decision log: `docs/DECISIONS.md`. Known debt: `docs/audit/TECHNICAL_DEBT.md`.

## Layering and dependency rules (enforced)
- `apps/api/src` is organized by feature module (`auth`, `incidents`, `ops`, `users`, `domain`, `misc`, `ai`, `analytics`, `mfa`, `workflows`) plus `common/` (global providers: Prisma, audit, notifications, metrics, tracing, shared state).
- Direction: controller ? service ? Prisma. Services never import controllers, `common/` never imports a feature module, and only `*.module.ts` files wire controllers. These rules are enforced by `apps/api/src/architecture.spec.ts` (fails the suite on a violation) and explained in `docs/adr/0006-service-layer.md`.
- `packages/shared` holds cross-app contracts and has no dependency on either app.
- The web app talks to the API exclusively through the documented HTTP contract (`docs/openapi.json`); `scripts/web-contract.mjs` fails if a web call site uses an undocumented path. Every OpenAPI operation declares a success schema through the central mapping in `apps/api/src/openapi-schemas.ts` (generation fails on unmapped or stale routes), and `scripts/api-contract.mjs` validates live responses against those schemas with the dependency-free validator in `scripts/lib/schema-validate.mjs`. CI also enforces backward compatibility (`scripts/api-compat.mjs`; breaking changes require a major version) and runs a secret scan (`scripts/secret-scan.mjs`) over tracked plus non-ignored untracked working-tree files.
- **Response boundary:** a global `SanitizeResponseInterceptor` strips credential fields (`passwordHash`, MFA secrets, token hashes) from serialized responses, on top of explicit safe user selects in services; controllers and services never return raw `User` rows.
- Module graph: `AppModule` ? feature modules ? `CommonModule` (global) ? `PrismaService`.
- **Feature-to-feature module imports are allow-listed, not forbidden.** The current reviewed edges are `incidents -> workflows` (incident hooks dispatch automation) and `auth -> mfa` (login challenge, step-up). A new edge fails `architecture.spec.ts` until it is added to the ledger with a reason. Feature modules never import another module's controller.
- **No circular imports.** `architecture.spec.ts` builds the relative-import graph of the API sources and fails on any cycle, so module wiring order can never become load-bearing.

## Module template (what a new domain looks like)

```
apps/api/src/<domain>/
  <domain>.module.ts        # wiring only: controllers + providers (+ reviewed module imports)
  <domain>.controller.ts    # HTTP mapping only: no Prisma, no business rules
  <domain>.service.ts       # business rules, authorization checks, transactions, audit
  <domain>.service.spec.ts  # behaviour tests at the service boundary
```

Ownership: the module owner is the team that owns its service. Cross-domain reads go through an exported service (never a controller or another module's Prisma access), and shared infrastructure is provided by the global `CommonModule`. Tests that need a controller's permission metadata stay in a small controller spec; everything behavioural lives in the service spec.

## Frontend module template (applied to pilot screens)

Feature UI lives under `apps/web/modules/<domain>/`; Next.js route files in `apps/web/app/` stay
thin wrappers so routing and domain implementation do not mix.

```
apps/web/modules/<domain>/
  index.ts                 # public entry: default screen component + exported types only
  <Domain>Admin.tsx        # screen composition: queries, forms, accessible dialogs, errors
  types.ts                 # module view types; cross-app contracts come from @resolveiq/shared
```

Rules enforced by `scripts/boundary-check.mjs`:
- Route files and other modules import a module only through `modules/<domain>` (its
  `index.ts`), never through a private file. A cross-module import that bypasses the public
  index fails with a file path and reason.
- The relative-import graph of `apps/web` must stay acyclic (the API graph is checked by
  `architecture.spec.ts`; the web graph uses `scripts/lib/import-graph.mjs`).
- Modules may import shared UI primitives (`components/ui`), the HTTP client (`lib/api`) and
  cross-app contracts from `@resolveiq/shared`. They must not import API source or another
  module's private files.

Shared contracts (`packages/shared`) rule: cross-app enumerations, envelopes and vocabulary
(such as workflow triggers/conditions/actions) live there and must be consumed by at least two
workspace apps. `scripts/shared-consumers.mjs` fails CI if any export has fewer than two app
consumers; the API and web app both import the workflow vocabulary so admin options and server
validation cannot drift apart.

Pilots and migration order: `docs/plans/ADMIN_FORMS.md` (categories and workflows migrated
2026-12-22; remaining admin screens listed there). Decision record: `docs/adr/0011-frontend-modules.md`.
