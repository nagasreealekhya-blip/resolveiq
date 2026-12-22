# Independent security review - evidence pack

Status: **prepared, not executed.** This pack is everything an external reviewer needs to
run an independent assessment. It is not a substitute for one: until a signed report exists,
the project's security evidence is self-assessment only (`docs/audit/SECURITY_VALIDATION.md`).

## 1. Scope

**In scope**
- The API (`apps/api`, NestJS) and its HTTP surface, documented in `docs/openapi.json`
  (104 paths / 148 operations with request and response schemas) and served at `/api/docs`.
- The web app (`apps/web`, Next.js 15) including authentication pages and the CSP.
- Authentication and session handling: httpOnly cookies, refresh rotation/reuse, TOTP MFA,
  step-up, recovery codes, account throttling.
- Authorization: RBAC (`SUPER_ADMIN`/`MANAGER`/`AGENT`/`EMPLOYEE`), permission guards,
  team-scoped visibility, approval workflows.
- File uploads/downloads, AI endpoints (prompt injection, IDOR), idempotency and
  optimistic-concurrency paths.
- Deployment configuration: Dockerfiles, compose files, Kubernetes manifests, CI secrets usage.

**Out of scope**
- Denial of service / load testing beyond a documented rate.
- Social engineering of project maintainers.
- Third-party services (PostgreSQL, Redis, Ollama, SMTP/S3 providers) beyond their configuration
  in this repository.

## 2. Environment and accounts

- Deploy a staging instance from `main` (see `docs/deployment.md`); never point a test at real data.
- Seed with `pnpm db:seed` (non-production) or the production seed with `SEED_*` passwords.
- Test accounts: `admin@resolveiq.local` (SUPER_ADMIN), `manager@resolveiq.local` (MANAGER),
  `agent@resolveiq.local` (AGENT), `employee@resolveiq.local` (EMPLOYEE). Passwords come from
  `SEED_*` environment variables - never from this repository.
- MFA can be enrolled per account from `/settings`; reset through the admin user page (step-up
  required) between tests.
- A demo dataset is available with `node scripts/demo-reset.mjs` (guarded to demo databases).

## 3. Entry points worth attacking first

| Area | Why |
|---|---|
| `/auth/*` (login, refresh, reset, MFA verify/step-up) | Session and token lifecycle |
| Team-scoped reads (`/incidents`, `/analytics/*`, `/ai/*`) | Cross-team data exposure |
| Approval endpoints (`/service-requests/:id/approve`, `/changes/:id/approve`) | Privilege and separation-of-duties bypass |
| Object IDs on update/delete/AI endpoints | IDOR |
| `/incidents/:id/attachments` | Path traversal, spoofed MIME, unauthorized download |
| Mass assignment on PATCH bodies | Field escalation |
| `/metrics`, `/health*`, Swagger | Information exposure |
| CSP / headers on the web app | XSS and clickjacking |

## 4. Rules of engagement

- Time window and contact channel to be agreed before the test.
- No destructive testing against shared data; use the staging instance and throwaway records.
- Do not exfiltrate real personal data; use synthetic test data only.
- Findings are shared with the maintainer before publication; a 90-day coordinated disclosure
  follows `SECURITY.md`.
- Rate-limit-aware testing: the auth endpoints have IP and per-account throttling by design;
  report bypasses rather than tripping them as failures.

## 5. Evidence already available to the reviewer

- `docs/security/THREAT_MODEL.md` - assets, trust boundaries, threats.
- `docs/audit/SECURITY_VALIDATION.md` - permission matrix, live checks, ZAP baseline
  (0 failures / 64 pass / 4 reviewed warnings on the web app).
- `scripts/security-checks.mjs` (22 checks) and `scripts/permission-matrix.mjs` - re-runnable.
- `pnpm audit` - 0 critical/high, 1 dev-only moderate (documented in `docs/security.md`).
- `docs/quality/sbom.cdx.json` - CycloneDX 1.5 SBOM generated from `pnpm-lock.yaml` and
  drift-checked in CI; `node scripts/secret-scan.mjs [--history]` scans the working tree and
  full history (0 findings at preparation time).
- `ops/edge/nginx.conf`, `ops/k8s/ingress.yaml`, `ops/k8s/ingress-auth.yaml` - edge rate limits
  (auth 10 r/m, API 30 r/s; K8s 5 rps auth / 30 rps API) with `nginx -t` in CI.
- `docs/adr/0003`, `0004`, `0008` - auth, authorization and concurrency decisions.

## 6. Severity rubric and remediation targets

| Severity | Example | Target |
|---|---|---|
| Critical | Auth bypass, cross-tenant/admin data access, RCE | Fix before any further deployment |
| High | IDOR with data exposure, privilege escalation | 7 days |
| Medium | Stored XSS in a low-privilege view, CSRF on a sensitive action | 30 days |
| Low | Information disclosure of non-sensitive metadata | 90 days |
| Informational | Hardening suggestion | Backlog with rationale |

## 7. Report template (reviewer fills)

```
Reviewer / organization:
Dates:                Scope commit:
Methodology:          Tools:
Environment URL:

Findings (repeat per finding):
- ID / Title / Severity
- Affected component / endpoint
- Preconditions and reproduction steps
- Evidence (request/response, screenshot)
- Impact
- Remediation recommendation

Summary: counts by severity, what was tested, what could not be tested.
```

## 8. Remediation log (maintainer fills after the review)

```
| ID | Severity | Finding | Fix commit | Re-verified by | Date |
|----|----------|---------|------------|----------------|------|
```

Re-verification runs `node scripts/security-checks.mjs` plus a targeted regression test
for each fixed finding before the log line is closed.
