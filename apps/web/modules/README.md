# Web feature modules

Each domain screen lives in its own folder with a public `index.ts` entry:

- `index.ts` - the only file other code may import (default screen component + exported types).
- `<Domain>Admin.tsx` - domain UI, using `components/ui` primitives and `lib/api`.
- `types.ts` - view types; shared contracts come from `@resolveiq/shared`.

Next.js route files under `apps/web/app` are thin wrappers that import the module's public
entry. Imports of another module's internals fail `scripts/boundary-check.mjs`, which also
rejects import cycles in `apps/web`.

See `docs/adr/0011-frontend-modules.md`, the frontend module template in
`docs/architecture.md`, and the migration plan in `docs/plans/ADMIN_FORMS.md`.
