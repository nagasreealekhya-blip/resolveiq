# ADR 0006: Controllers are HTTP delegates; rules live in services

- Status: Accepted
- Date: 2026-12-18

## Context
Controllers originally mixed routing, validation, authorization and business rules, which made
rules hard to test without HTTP and easy to duplicate.

## Decision
Controllers map HTTP to service calls (and carry route/permission metadata). Services own
business rules, database access, transactions and audit calls. Extracted so far: incidents,
users, teams, roles, SLA, KB, assets, risks, changes, service requests, auth password lifecycle,
analytics. Small reference-data controllers (problems, notifications, audit, categories,
priorities) may stay thin inline CRUD until they grow rules.

## Consequences
- Rules are unit-tested against services with mocked Prisma, without booting Nest.
- The remaining inline controllers are recorded debt, not an architectural exception.
- Dependency direction is one-way and enforced by `architecture.spec.ts` (services never import
  controllers; `common/` never imports feature modules).
