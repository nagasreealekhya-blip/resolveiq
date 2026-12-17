# ResolveIQ — SaaS / Multi-Tenancy Architecture Assessment (2026-12-17)

**Question:** is the current architecture suitable for (a) single-organization deployment, (b) multiple departments, (c) multiple independent organizations, (d) future SaaS?

## Verdict
- **(a) Single organization: VERIFIED suitable.** This is the deployed shape today: one PostgreSQL database, permission-based RBAC, `Team` as the department-equivalent, audit logging. Docker Compose fresh-install (migrate deploy + seed) verified 2026-12-17.
- **(b) Multiple departments: suitable.** Departments = Teams (manager, members, workload, team-scoped incidents/requests/assets). No schema change needed; department isolation is operational (manager/agent scoping) rather than a hard data boundary — acceptable inside one company.
- **(c) Multiple independent organizations: NOT suitable as-is.** There is no tenant key anywhere: `User.email` is globally unique, roles/permissions are global, and every query trusts role/permission checks, not ownership by tenant. Two companies on one instance today would share user/role namespaces and could collide (same email) and potentially see cross-tenant aggregates (analytics counts, AI routing pools, ticket counts). **Do not onboard a second independent organization until §Proposal is implemented.**
- **(d) Future SaaS: feasible with the proposal below; no rewrite required.** The codebase is modular enough (single Prisma schema, service-less controllers with permission guards) that tenancy can be added as a cross-cutting concern, but it touches nearly every query — treat as a dedicated phase with its own migration + regression suite, not a patch.

## Proposal (design only — NOT implemented, per instruction not to make tenant schema changes without a safe plan)
1. **Model:** add `Organization { id, name, slug @unique, status, createdAt }`. Add `organizationId` (non-null after backfill) to: User, Team, Incident, ServiceRequest, Problem, ChangeRequest, SLAPolicy, KnowledgeArticle/Category, IncidentCategory, Asset, Risk, ServiceScorecard, AIPrediction/Conversation (via user/incident), AuditLog. Reference data (permissions, roles templates, holidays) stays global or gets an `organizationId @nullable` = shared.
2. **Uniqueness changes:** `User.email` → `@@unique([organizationId, email])`; `Team.name` → `@@unique([organizationId, name])`; categories/policies likewise. PasswordReset/RefreshToken are user-scoped (safe via user).
3. **Enforcement (defence in depth):**
   - JWT carries `org` claim at issue; `JwtAuthGuard` reloads claims from DB (already does, 15s cache) and sets `req.user.organizationId`. Token without org (pre-migration) rejected after cutover.
   - Prisma-level scoping: a query helper/base repository that ANDs `organizationId` into every tenant query, plus Postgres Row-Level Security as a second line (policy `USING (organization_id = current_setting('app.org')::uuid)`) with a dedicated DB role — RLS catches future code paths that forget the filter.
   - SUPER_ADMIN becomes platform-admin (cross-tenant only via explicit break-glass endpoints + audit), organization admins get a scoped admin role per tenant.
4. **Migration plan (safe, reversible):**
   - Phase 1 (additive): create Organization, add nullable `organizationId` FKs, backfill existing rows to a default org ("Default Organization"), keep global uniques temporarily. Deploy code that writes org on create, still reads unscoped. Verify counts.
   - Phase 2 (enforce): backfill NOT NULL, swap uniques to composite, enable scoped reads + RLS in shadow mode (log violations), then enforce. Regression suite: cross-tenant IDOR probes must 403/404 (extend `scripts/security-checks.mjs` pattern).
   - Rollback: Phase 1 is fully backwards-compatible; Phase 2 rollback = disable RLS + revert unique indexes (documented drill before executing).
5. **Per-tenant concerns to design explicitly:** seed templates (roles/permissions/SLA defaults per org), email SMTP per org (currently global env), Ollama shared (fine), file storage prefix per org, billing/subscription fields placeholder, data-export/deletion per org (GDPR-style erasure path).
6. **Alternatives considered:** database-per-tenant (strongest isolation, highest ops cost — rejected for ~100-user scale targets), schema-per-tenant (middle ground; complicates Prisma migrations — rejected), shared-db/shared-schema with RLS (recommended above).

**Effort/risk note:** this is the largest remaining architectural item. The permission-snapshot fix (DB-reloaded claims) and DTO conversion done 2026-12-17 reduce the blast radius (claims are already reloaded centrally; inputs are already validated centrally).
