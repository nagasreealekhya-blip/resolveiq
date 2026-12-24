# ResolveIQ Penetration Test Execution Checklist

Companion to `docs/security/PEN_TEST_PACK.md` (scope, rules of engagement, entry points).

## Pre-Engagement

- [ ] Staging environment deployed (see `docs/operations/STAGING_DEPLOY.md`)
- [ ] Test accounts created for each role: SUPER_ADMIN, MANAGER, AGENT, EMPLOYEE
- [ ] API base URL confirmed: `https://staging.resolveiq.local/api/v1`
- [ ] Web UI URL confirmed: `https://staging.resolveiq.local`
- [ ] Rules of engagement signed (time windows, out-of-scope systems, emergency contacts)
- [ ] Backup of staging database taken before testing

## Authentication Tests

### [A1] Password Spraying / Brute Force
- [ ] Login endpoint rate-limited after N failed attempts (10 failures/15min → 429)
- [ ] Same message whether account exists or not (no user enumeration)
- [ ] Account lockout/throttle persists across IP changes (account-level, not just IP-level)

### [A2] Session Management
- [ ] Access token expires after 15 minutes
- [ ] Refresh token rotation: using an old refresh token revokes the entire token family
- [ ] Refresh token reuse is detected and audited (family revoked)
- [ ] Logout invalidates the refresh token
- [ ] Concurrent logins don't create unexpected sessions

### [A3] Password Reset
- [ ] Reset token is single-use (second use rejected)
- [ ] Reset token expires after 1 hour
- [ ] Password change revokes all existing refresh tokens
- [ ] No account enumeration on forgot-password (generic success message)
- [ ] Password reset token not returned in production responses

### [A4] MFA / TOTP
- [ ] TOTP codes are single-use (replay prevented)
- [ ] Concurrent TOTP submissions: exactly one succeeds, other rejected as replay
- [ ] MFA challenge required after password login (step-up flow)
- [ ] Step-up grants expire after TTL
- [ ] Recovery codes are single-use and SHA-256 hashed
- [ ] MFA secret is encrypted at rest (AES-256-GCM)

## Authorization Tests

### [B1] RBAC
- [ ] SUPER_ADMIN bypass works (can access all endpoints)
- [ ] MANAGER cannot access SUPER_ADMIN-only endpoints (403)
- [ ] AGENT cannot access MANAGER-only endpoints (403)
- [ ] EMPLOYEE cannot access AGENT/MANAGER/SUPER_ADMIN endpoints (403)
- [ ] Permission claims reloaded from DB (15s cache): demotion → 403 after token expiry

### [B2] IDOR (Insecure Direct Object Reference)
- [ ] Employee cannot access another user's incident (403)
- [ ] Employee cannot access another user's service request (403)
- [ ] Agent cannot access incidents from other teams (unless untriaged)
- [ ] `/incidents/:id/timeline` respects visibility scoping
- [ ] `/auth/sessions` only shows the caller's sessions

### [B3] Authorization Matrix
- [ ] All 138 protected operations return 401 without authentication
- [ ] All GET operations return 2xx for authorized roles
- [ ] Mutation endpoints require correct permissions (not just authentication)

## Input Validation Tests

### [C1] DTO Validation
- [ ] Unknown properties in request body return 400 (`forbidNonWhitelisted: true`)
- [ ] Required fields missing return 400
- [ ] UUID fields reject non-UUID strings
- [ ] Date fields reject invalid date strings
- [ ] String length caps enforced
- [ ] Numeric ranges enforced (minutes, levels, scores)

### [C2] SQL Injection
- [ ] All user input reaches DB via parameterized queries (Prisma)
- [ ] KB full-text search uses parameterized tagged templates
- [ ] No string concatenation in raw SQL queries

### [C3] File Upload
- [ ] Disallowed MIME types rejected (exe, php, html, svg)
- [ ] Extension↔MIME spoofing detected
- [ ] Path traversal in stored filenames prevented
- [ ] File size limit (10MB) enforced
- [ ] Uploads stored outside public directories
- [ ] Download requires incident access authorization
- [ ] Random stored filenames (no original filename leakage)

## Business Logic Tests

### [D1] Incident Lifecycle
- [ ] Status transitions enforced server-side (`TRANSITIONS` map)
- [ ] Invalid transitions rejected (400)
- [ ] Employee cannot assign incidents to others (staff-only)
- [ ] Agent can assign to own team members only
- [ ] Escalation cap enforced

### [D2] Approval Integrity
- [ ] Service request: requester cannot designate themselves as approver
- [ ] Service request: approver must be MANAGER or SUPER_ADMIN
- [ ] Service request: generic PATCH cannot set APPROVED/REJECTED/PENDING_APPROVAL
- [ ] Change: unanimous approver rule (all designated approvers must approve)
- [ ] Change: any REJECTED rejects the change
- [ ] Approval decisions are transactional

### [D3] SLA
- [ ] Business hours calculated correctly (Mon–Fri 09:00–18:00 server TZ)
- [ ] Holidays skipped in business-hours calculation
- [ ] Breach scheduler is single-instance safe (advisory lock)
- [ ] SLA compliance computed correctly

### [D4] Optimistic Concurrency
- [ ] Concurrent updates: exactly one wins, loser gets 409 Conflict
- [ ] Stale version replay rejected (row unchanged)
- [ ] Version increments on each write

### [D5] Idempotency
- [ ] Same idempotency key replays the stored response (no duplicate execution)
- [ ] Same key + different payload → 409
- [ ] No key → executes normally
- [ ] Expired keys swept

## Security Configuration Tests

### [E1] Headers
- [ ] CSP enforced in production (`Content-Security-Policy`, not Report-Only)
- [ ] Helmet headers present (X-Content-Type-Options, X-Frame-Options, etc.)
- [ ] CORS locked to WEB_ORIGIN with credentials
- [ ] CSRF: SameSite=Lax + Origin check on cookie-authenticated mutations

### [E2] Error Handling
- [ ] Internal errors don't leak stack traces or DB details in production
- [ ] DB pool exhaustion → 503 + Retry-After (not 500)
- [ ] DB unreachable → 503 + Retry-After (not 500)
- [ ] Prisma P2024/P1001 mapped correctly

### [E3] Sensitive Fields
- [ ] `passwordHash` never in API responses
- [ ] MFA secrets (secretCipher, secretIv, secretTag) never in responses
- [ ] Refresh token hashes never in responses
- [ ] Global `SanitizeResponseInterceptor` active

## Business Logic Abuse Tests

### [F1] Workflow Automation
- [ ] Workflow rules only use allowlisted actions (8 types)
- [ ] No user-supplied code execution
- [ ] Depth cap (3) prevents infinite loops
- [ ] Per-event idempotency prevents duplicate runs

### [F2] AI Endpoints
- [ ] AI output is Zod-validated (no raw model output stored)
- [ ] Schema-violating model output falls back to heuristic
- [ ] AI never executes privileged actions (no writes beyond conversation/prediction rows)
- [ ] Incident access asserted only when incidentId is provided
- [ ] Prompt injection payloads don't bypass classification schema

### [F3] Rate Limiting
- [ ] Auth endpoints rate-limited per IP
- [ ] Account-level login throttling (10 failures/15min → 429)
- [ ] Multi-instance: shared rate-limit window via Redis

## Post-Engagement

- [ ] All findings documented with severity, evidence, and remediation
- [ ] Critical/high findings remediated and retested
- [ ] Remediation log updated in `docs/security/PEN_TEST_PACK.md`
- [ ] Staging database restored from pre-test backup

## Severity Rubric

| Severity | Definition | Remediation Target |
|----------|------------|-------------------|
| Critical | Authentication bypass, RCE, SQLi, data exfiltration | Immediate (before production deploy) |
| High | IDOR, privilege escalation, broken auth | Within 1 week |
| Medium | Missing headers, information disclosure, weak crypto | Within 2 weeks |
| Low | Best practice violations, hardening | Next release |
