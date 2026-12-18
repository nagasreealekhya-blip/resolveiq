# ADR 0001: pnpm monorepo with one root Prisma schema

- Status: Accepted
- Date: 2026-12-18

## Context
The product is one API, one web client and a few shared contracts. Separate repositories would
duplicate versions and make an atomic change (API + web + schema) span three PRs.

## Decision
One repository with pnpm workspaces: `apps/api`, `apps/web`, `packages/shared`. A single
`prisma/schema.prisma` at the root is the only source of the database model; both apps install it
through the workspace.

## Consequences
- One lockfile, one Prisma client, one migration history.
- The API image must copy the whole workspace manifest set to install; the runtime image is
  produced with `pnpm deploy --prod` to keep it self-contained.
- Tooling (Jest, Playwright, Prisma CLI) lives at the level that uses it, so the root package is thin.
