# ResolveIQ Threat Model

Date: 2026-12-18 · Scope: the ResolveIQ API (`apps/api`), web app (`apps/web`), database and
deployment. Method: STRIDE over documented trust boundaries, checked against the source.

## Assets
- User credentials, password hashes, MFA secrets and recovery codes.
- Access/refresh tokens and reset tokens (session takeover).
- Incident, HR-adjacent and asset data (confidentiality).
- Audit logs and approvals (integrity / non-repudiation).
- Availability of the service desk.

## Actors
- Anonymous internet user.
- Authenticated employee / agent / manager / super-admin (different trust levels).
- Malicious insider with a legitimate low-privilege account.
- Attacker with a stolen token or reset link.
- AI provider (Ollama) and uploaded file content (untrusted input).

## Trust boundaries
1. Browser ↔ API: cookies, CSRF origin checks, CORS allow-list.
2. API ↔ database: Prisma parameterized queries; the API is the only writer.
3. API ↔ filesystem: uploaded attachments (untrusted bytes).
4. API ↔ Ollama: untrusted model output, validated before use.
5. API ↔ external SMTP.
6. Client-supplied IDs in every request (IDOR surface).

## Threats and controls
| # | Threat | Control | Status |
|---|---|---|---|
| T1 | Credential stuffing / password spraying | IP rate limit + per-account 10 failures/15 min → 429 | Implemented, unit-tested |
| T2 | Refresh-token theft / replay | Hashed at rest, rotation, reuse detection, atomic claim | Implemented, tested |
| T3 | Reset-token race / reuse | Hashed, 1h expiry, single-use atomic claim in a transaction | Implemented, tested |
| T4 | Session fixation / token confusion | MFA challenge tokens are purpose-scoped, rejected as access tokens | Implemented, security-checked |
| T5 | IDOR on incidents/requests/notifications | Server-side ownership/team checks in guards and queries | Implemented, probed |
| T6 | Privilege escalation via mass assignment | DTO whitelists, allowlists, approval endpoints only | Implemented, probed |
| T7 | Stale privileges after demotion | Claims reloaded from DB (15s cache), epoch invalidation | Implemented, tested |
| T8 | CSRF | SameSite=lax cookies + Origin check on mutations | Implemented, probed |
| T9 | XSS | React escaping, CSP (enforced in production, report-only in development) | Implemented, CSP E2E under enforcement |
| T10 | Malicious upload | MIME allow-list, 10 MB limit, random names, authorized download | Implemented, fuzz-tested (`incident-upload.spec.ts`) |
| T11 | SQL injection | Prisma parameterization; raw full-text query parameterized | Implemented, probed |
| T12 | Prompt injection via incident text | Zod validation of output; AI never executes privileged operations | Implemented, injection-tested (`ai-injection.spec.ts`) |
| T13 | Secret leakage in repo/logs | `.env` gitignored, logs structured without secrets | Implemented; GitHub push protection not enabled |
| T14 | Supply chain | Lockfile, audit gate in CI, Dependabot, 0 critical/high | Implemented; 1 dev-only moderate accepted |
| T15 | Brute force of MFA codes | Attempt counter with exponential lockout | Implemented, tested |
| T16 | Audit tampering / gaps | AuditService on sensitive actions; DB-only writers | Retention policy enforced (docs/retention.md); AuditLog never auto-deleted |

## Out of scope / accepted
- Multi-tenant isolation: the product is single-organization; Teams are the access boundary.
- Insider with direct database access.
- Denial of service at network layer (deployment concern).

## Open actions
1. Enable GitHub secret scanning + push protection.
2. Independent penetration test / external review (ZAP baseline on the public web surface already run: 0 failures, 64 pass, 4 reviewed warnings).
3. Verify Redis failover behavior under a live outage.
