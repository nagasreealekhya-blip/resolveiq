# ADR 0006: Controllers are HTTP delegates; rules live in services

- Status: Accepted
- Date: 2026-12-18

## Context
Controllers originally mixed routing, validation, authorization and business rules, which made
rules hard to test without HTTP and easy to duplicate.

## Decision
Controllers map HTTP to service calls (and carry route/permission metadata). Services own
business rules, database access, transactions and audit calls. Every feature module follows
this shape now: incidents, users, teams, roles, SLA, KB, assets, risks, changes, service
requests, analytics, problems, notifications, audit reads, categories, priorities, permissions,
service catalog, AI endpoints, MFA guards and the auth password lifecycle all delegate to a
service. `architecture.spec.ts` keeps an explicit ledger of permitted exceptions and it is
currently empty.

## Consequences
- Rules are unit-tested against services with mocked Prisma, without booting Nest.
- There are no remaining inline controllers. A future exception must be added to the
  architecture-test ledger with a written reason, rather than left implicit.
- Dependency direction is one-way and enforced by `architecture.spec.ts` (services never import
  controllers; `common/` never imports feature modules).
