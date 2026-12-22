# ResolveIQ — Security Audit (OWASP-oriented, 2026-12-17)

Scope: auth/session, authorization (RBAC + object-level/IDOR), input validation, injection, uploads, headers/CORS/CSRF, secrets, audit. Method: full code read of auth/guard/controller surface + live probes (`scripts/security-checks.mjs` 11/11 PASS after fixes; bespoke 21-check probe for new fixes, all PASS; see `docs/history/FINAL_PROJECT_REPORT.md`).

## Verified controls (working as intended)
- Passwords bcrypt(10); refresh tokens SHA-256 hashed at rest, rotated, httpOnly + SameSite=Lax cookies, Secure in production; login history + generic invalid-credentials error (no user enumeration on login).
- Server-side `PermissionsGuard` on sensitive routes; SUPER_ADMIN bypass explicit. SQL injection: Prisma parameterisation everywhere user input reaches queries (KB tsvector raw query uses tagged-template parameter binding).
- CSRF: SameSite=Lax + Origin check on cookie-authenticated mutations (403 cross-origin, regression-tested). Helmet headers, CORS locked to `WEB_ORIGIN` with credentials.
- Rate limiting on `/api/v1/auth/*` (300/min/IP in-memory — single-instance assumption, documented).
- Uploads: 10MB limit, mime allow-list + extension↔mime consistency, random stored names under `storage/uploads` (outside any public dir), download requires incident access.
- `JWT_SECRET` required; ≥32 chars enforced in production. Seed refuses demo passwords in production. `.env` files git-ignored; this audit prints no secret values.
- Audit logging on login/failures, user/role/team changes, incident lifecycle, approvals, SLA/holiday/risk/asset changes.

## Defects found and fixed 2026-12-17 (detail in PROJECT_AUDIT.md F1–F14)
KB draft leakage (read path), internal-note leakage (API + frontend), SR designated-approver bypass + requester self-escalation via PATCH, Change blanket-approval bypass, AI-endpoint IDOR (summarize et al.), known default password on admin create, mass-assignment spreads, unvalidated enums/sort/FKs producing 500s, unauthenticated-permission category/priority lists, forgot-password DTO requiring a password field, refresh-reuse not revoking the token family.

## Residual risks / accepted limitations (honest list)
1. **Permission snapshot lag**: access-token claims live up to 15 min; a demoted/deactivated user's existing access token keeps its old permissions until expiry (refresh path re-checks `isActive`/`deletedAt` and re-loads permissions). Mitigation if needed: short access TTL or DB check in guard (costs a query per request).
2. **In-memory rate limiter** is per-process: multi-instance deployments need a shared store. Fine for the single-container target.
3. **Dev-only password-reset token return**: when `NODE_ENV!=production` and SMTP is unset, forgot-password returns the reset token/link for local demo use. Production returns success only and relies on email. Never run dev mode publicly.
4. **Agent queue visibility is broad by design**: an AGENT may read unassigned/team incidents (assertAccess). This is a service-desk queue model, not per-ticket need-to-know; revisit if confidentiality requirements tighten.
5. **CSRF Origin check** only fires when an `Origin` header is present and a cookie token is used; Bearer-token API clients are unaffected by design (not ambient credentials).
6. **CSP disabled** in helmet config (`contentSecurityPolicy:false`) — Next.js inline styles/scripts make a strict policy a separate project; XSS risk is otherwise low (React escaping, no dangerouslySetInnerHTML found in web app — verify on future code reviews).
7. Demo seed accounts/passwords exist for local development only; production guard blocks them. Rotate on first login regardless (seed warns).

No claim of "secure" beyond the tested controls above; re-run `node scripts/security-checks.mjs` after any auth change.
