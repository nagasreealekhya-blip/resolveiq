# Security validation

Date: 2026-12-18 · Scope: the ResolveIQ API and web app on this machine.
This report separates what was **executed here** from what is **external and still blocked**.
No finding is marked resolved without a re-check.

## Executed evidence

### 1. Security headers review
| Surface | Headers |
|---|---|
| API (helmet) | `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, `X-DNS-Prefetch-Control`, `X-Download-Options`, `X-Permitted-Cross-Domain-Policies`, `X-XSS-Protection: 0` (modern recommendation) |
| Web | Per-request nonce CSP enforced in production (`frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, report sink), plus newly added `X-Content-Type-Options`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, HSTS. `X-Powered-By` removed. |

**Finding (fixed):** the web app only sent CSP. **Remediation:** static companion headers in `apps/web/next.config.js` (verified live with `curl -I`).
**Accepted:** CSP still allows `style-src 'unsafe-inline'` (Tailwind/React inline styles); no COEP because the app embeds nothing cross-origin and does not use `SharedArrayBuffer`.

### 2. OWASP ZAP baseline (web)
`docker run ghcr.io/zaproxy/zaproxy:stable zap-baseline.py -t http://host.docker.internal:3000/login`
- **FAIL-NEW: 0**, PASS: 64, WARN-NEW: 4.
- Reviewed warnings: *Non-Storable Content* (deliberate `no-store` on private pages), *CSP: Wildcard Directive* (detector fires on `strict-dynamic`/scheme sources; policy has no wildcard host), *Modern Web Application* (SPA notice), *COEP missing* (accepted above).
- The authenticated SPA surface is covered by the authorization matrix and the E2E suite instead; ZAP's crawler cannot log in.

### 3. Manual authorization testing
- `scripts/permission-matrix.mjs` against the live API on a scratch seeded database: **PERMISSION MATRIX PASS (722 checks, 0 failures)** - 55 authenticated GET routes and 29 safe mutation probes across SUPER_ADMIN/MANAGER/AGENT/EMPLOYEE, including no-500 invariants. Mutation probes send an unknown body field: an authorized role reaches DTO validation (400) while a denied role is stopped by the permission guard (403), so no business state changes. Four unauthenticated mutation probes return 401. The dynamic cross-user timeline IDOR probe is skipped on a fresh seed (no incident outside the employee's scope); IDOR is exercised by `security-checks.mjs` and `incident-access.spec.ts`.
- Cross-team and IDOR rules are additionally pinned by `incident-access.spec.ts` and the analytics visibility tests; role administration by `roles.service.spec.ts`.

### 4. MFA and refresh-token lifecycle
`scripts/security-checks.mjs` against the live API: **ALL SECURITY CHECKS PASS (22/22)**, including:
- MFA challenge token rejected as an access token; refresh before the second factor rejected; replayed TOTP rejected; recovery-code login; reused recovery code rejected.
- Refresh rotation issues a new token; a reused old refresh token is rejected (family revoked).
- CSRF cross-origin mutation 403, IDOR 403, RBAC 403, SQLi probe handled, invalid transition 400, wrong password 401 (not 500).

### 5. Secrets and dependencies
- Trivy secret scan of the tracked tree (`git archive HEAD` → `trivy fs --scanners secret`): **clean**.
- `pnpm audit`: **1 moderate**, dev-only (`glob` via Jest); no high/critical. CI fails on high/critical.

### 6. Container scan and remediation
Trivy on the API image (`--severity HIGH,CRITICAL --ignore-unfixed`) reported findings from (a) Alpine base packages (`busybox`, `ssl_client`) and (b) the package managers bundled with the Node base image (corepack and npm; the application's own lockfile was already patched). **Remediation:** the runtime image now runs `apk upgrade`, and deletes corepack and npm (a production runtime needs no package manager). Rebuilt and re-scanned: **0 HIGH/CRITICAL findings** (was 38). The hardened container was re-run: `/api/v1/health` 200 and Docker healthcheck `healthy`. The web image receives the same runtime hardening; CI scans both images.

### 7. Mutation audit coverage (static matrix)
`scripts/audit-coverage.mjs` enumerates every non-GET operation from `docs/openapi.json` and checks it
against an explicit manifest: each operation either maps to `AuditService` action tokens that exist as
string literals in production API source, or is exempted with a reason (self-service notification state,
KB helpful feedback, AI compute/read-only calls, pending MFA enrollment and routine token refresh).
Current result: **76 audited, 12 exempt, 0 missing, 0 unclassified of 88 mutation operations**
(`docs/audit/AUDIT_COVERAGE.md`), unit-tested by `scripts/lib/audit-coverage.test.mjs` 6/6 and gated in
CI. This proves endpoint-to-action wiring breadth; transaction-level atomicity is separately covered for
workflow mutations and the critical concurrency paths.

## Blocked / external (not claimed)
- **Independent penetration test** and **OWASP ZAP on an authenticated scope**: need an external reviewer or test credentials/scope; not executed.
- **Redis failover**: needs a replica/Sentinel setup and a second host. Redis restart + memory-fallback recovery *was* verified (`scripts/multi-instance-check.mjs`).
- **Manual accessibility review** (WCAG 2.2 AA) remains a human audit; automated axe is clean.

## Summary
No unresolved high/critical finding in the executed code, dependency or secret checks. The remaining security claim that needs outside evidence is the independent penetration test.
