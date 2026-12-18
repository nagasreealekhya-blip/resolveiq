# ADR 0004: DB-reloaded permission claims and any-of permission semantics

- Status: Accepted
- Date: 2026-12-18

## Context
If the JWT is the only source of roles/permissions, a demotion or deactivation stays effective
until the token expires (up to 15 minutes). Permission checks also need a predictable meaning when
a handler lists several codes.

## Decision
- The JWT proves identity only. `JwtAuthGuard` reloads roles and permissions from the database
  (15s cache in `SharedState`, invalidated on change) and rejects inactive/deleted accounts.
- `@Permissions("a","b")` means **any of** the listed codes (or `*`, or SUPER_ADMIN). There is no
  AND combinator; use a single code unless alternatives are genuinely intended.
- Authorization is always enforced server-side; frontend hiding is UX only.

## Consequences
- A demotion takes effect within ~15s instead of at token expiry; a deactivation is immediate on
  the next uncached request.
- Each uncached request costs one user/roles query; the cache bounds that.
- The any-of rule is documented in JSDoc, in the 403 message and in the permission matrix tests.
