# Domain-specific admin forms plan

Status: pilot applied (2026-12-22). This plan records how admin screens move from the generic
`CrudPage` to domain modules (`apps/web/modules/<domain>/`, see ADR 0011 and the frontend
module template in `docs/architecture.md`). It is not a claim that every admin screen is
already migrated.

## Why
`CrudPage` is useful for simple reference data but hides domain rules (workflow allowlists,
membership management, MFA reset/step-up, SLA business hours). Domain modules keep those rules
next to the screen, share contract vocabulary from `@resolveiq/shared` and are covered by the
frontend module boundary and cycle checks.

## Module template
```
apps/web/modules/<domain>/
  index.ts                 # public entry: default screen component + exported types only
  <Domain>Admin.tsx        # list/detail/form composition, accessible dialogs, toast/errors
  types.ts                 # module view types; cross-app contracts come from @resolveiq/shared
```
Route files in `apps/web/app/(app)/.../page.tsx` stay thin and import `modules/<domain>`.
Imports of another module's internals fail `scripts/boundary-check.mjs`.

## Migration status (2026-12-22)

| Admin page | Current implementation | Status |
|---|---|---|
| `/admin/categories` | `modules/categories` (bespoke list + create/edit dialog + delete confirm) | Migrated (pilot) |
| `/admin/workflows` | `modules/workflows` (bespoke rule builder + runs; vocabulary from `@resolveiq/shared`) | Migrated (pilot) |
| `/admin/users` | `modules/users` (bespoke list + validated create/edit dialog + delete confirm + step-up MFA reset) | Migrated (2026-12-22) |
| `/admin/teams` | `modules/teams` (bespoke list + create/edit dialog + membership dialog) | Migrated (2026-12-22) |
| `/admin/service-catalog` | `modules/service-catalog` (bespoke list + validated dialog; priority options from `@resolveiq/shared`) | Migrated (2026-12-22) |
| `/admin/priorities` | `modules/priorities` (bespoke list + validated create/edit dialog + delete confirm) | Migrated (2026-12-22) |
| `/admin/permissions` | `modules/permissions` (bespoke list + create only; API exposes no update/delete) | Migrated (2026-12-22) |
| `/admin/sla` | Bespoke policies + `CrudPage` holidays | Candidate: `modules/sla` |
| `/admin/roles`, `/admin/audit-logs`, `/admin/settings` | Bespoke page-local | Candidates: `modules/roles`, `modules/audit`, `modules/settings` |

## Requirements for each migration
- Keep labels, heading text and button names used by the existing E2E and accessibility specs,
  or update the specs in the same change with a reason.
- Use the shared `Modal`, `Field`, `ConfirmDialog` and `ErrorBox` primitives so focus trapping,
  error announcements and keyboard behaviour stay consistent.
- Consume cross-app vocabulary (statuses, priorities, roles, workflow options) from
  `@resolveiq/shared`; do not copy allowlists into the page again.
- Run the web production build, `scripts/boundary-check.mjs`, `scripts/shared-consumers.mjs`,
  the relevant Playwright specs (`ux`, `a11y`, page-specific) and the full API suite when the
  API contract is touched.

## Verification (2026-12-22)
After migrating `users`, `teams`, `service-catalog`, `priorities` and `permissions`:
- web production build OK; `scripts/boundary-check.mjs` PASS (90 files, 76-file web graph, 0 cycles, 0 module-boundary violations); `scripts/shared-consumers.mjs` PASS (14/14).
- Playwright Chromium on a production build against a scratch seeded DB: **51 passed / 12 skipped / 0 failed** (the 12 skips are the opt-in pixel baselines). The two failures seen in the first `next dev` run were environment artifacts, not regressions: the CSP spec requires a production header (dev adds `'unsafe-eval'`) and one command-palette search timed out at 5 s under parallel load; both specs passed 9/9 on the production build.
- Full 3-browser matrix not rerun in this pass (Chromium only).

## Deferred
Screens whose only fields are plain reference data can stay on `CrudPage`; there is no
requirement to rewrite them for its own sake. If a page needs domain validation or an extra
action the template above is the expected path.
