# ADR 0011: Feature modules and shared contracts for the web app

- Status: Accepted
- Date: 2026-12-22

## Context
The web app kept all UI in flat `components/` and route-local `page.tsx` files. Many admin
screens were configured through one generic `CrudPage`, and domain vocabulary was duplicated
between the API and the browser (for example the workflow trigger/action allowlists in
`apps/api/src/workflows/workflow.types.ts` and `apps/web/app/(app)/admin/workflows/page.tsx`).
The API had enforced layering and cycle checks, but the web app had no module boundaries or
import-cycle fitness test.

## Decision
- Organise domain UI in `apps/web/modules/<domain>/` with a public entry (`index.ts`), the
  screen component and module types. Next.js route files stay thin wrappers that import the
  module through its public entry.
- Modules may use shared primitives (`components/ui`), the HTTP client (`lib/api`) and
  cross-app contracts from `@resolveiq/shared`. They must not import another module's private
  files; cross-module composition goes through the target module's public index.
- Cross-app vocabulary belongs in `packages/shared` and must be consumed by at least two
  workspace apps (API + web). Workflow triggers, condition fields/operators and actions are
  now read from `@resolveiq/shared` by both the server validator and the admin form.
- `scripts/boundary-check.mjs` builds the `apps/web` relative-import graph, fails on cycles
  and flags cross-module imports that bypass a public index. `scripts/shared-consumers.mjs`
  fails if any shared export has fewer than two app consumers.
- Migrate admin screens incrementally: `docs/plans/ADMIN_FORMS.md` records the pilot
  (`categories`, `workflows`) and the remaining order. The generic `CrudPage` remains for
  simple screens until they are migrated; no big-bang rewrite.

## Consequences
- A screen's imports make its ownership clear, and a new cross-module shortcut fails CI with
  a file path and reason.
- The admin UI builds the same allowlists the API validates, so options cannot drift silently;
  a future contract change is a one-line shared change followed by both builds.
- Migrating a `CrudPage` screen requires preserving accessible dialog behaviour and existing
  E2E locators; the pilot keeps the same labels and controls.
- The fitness checks cover relative imports only (the web app has no path aliases), and the
  shared-consumer check is static: it proves imports, not runtime behaviour.
