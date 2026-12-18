# ADR 0002: NestJS + Prisma + PostgreSQL for the API

- Status: Accepted
- Date: 2026-12-18

## Context
An ITSM backend needs modular boundaries, dependency injection, guards, validation and a
mature ORM for a relational model with ~40 entities.

## Decision
NestJS 11 (Express platform), Prisma 5.22 and PostgreSQL 16. Controllers declare routes and
permissions; services own business rules; Prisma is injected as `PrismaService` (global
`CommonModule`).

## Consequences
- Guards/decorators give declarative, server-side authorization (`@Permissions`).
- Prisma's generated types catch schema drift at compile time; the trade-off is that raw SQL
  (analytics) must be hand-parameterized and timezone-cast carefully.
- Nest DI requires emitted decorator metadata, so the dev server runs compiled `dist`, not `tsx`.
