# Security Policy

## Supported Versions

| Version | Supported |
| ------- | --------- |
| 1.x     | Yes       |

## Reporting a Vulnerability

Please do **not** open a public issue for security problems.

Use GitHub's private vulnerability reporting on this repository
(**Security → Advisories → Report a vulnerability**), or contact the
maintainer privately through their GitHub profile. Include:

- affected endpoint, page or file,
- steps to reproduce,
- impact you observed,
- any suggested fix.

You can expect an acknowledgement within a few days. Confirmed issues are
fixed on `main` and credited in the advisory unless you prefer to stay
anonymous.

## What This Project Already Does

- httpOnly cookies for access/refresh tokens; refresh tokens are hashed at rest
  with rotation and reuse detection.
- Server-side RBAC via `PermissionsGuard`; the frontend never decides access.
- TOTP MFA with encrypted secrets, recovery codes and step-up authorization.
- Input validation with `class-validator` DTOs and Zod schemas for AI output.
- Upload type/size validation, random stored filenames, storage outside public
  directories and authorization on download.
- CSP (enforced in production by default; `CSP_ENFORCE=false` opts back to report-only, and development stays report-only for the Next dev overlay), CSRF origin checks, Helmet headers, rate limiting (shared store when Redis is configured).
- Dependency audit gate in CI (`pnpm audit --audit-level=high`) plus Dependabot.
- Security regression suite (`scripts/security-checks.mjs`) run in CI.
- Independent review: the scope, test accounts, rules of engagement, severity rubric and report
  template are prepared in [`docs/security/PEN_TEST_PACK.md`](docs/security/PEN_TEST_PACK.md)
  (an external reviewer has not yet been engaged).

## Deployment Notes

- Set strong, unique values for `JWT_SECRET`, `POSTGRES_PASSWORD`,
  `MFA_ENCRYPTION_KEY` and the seed passwords; the app refuses weak/default
  production secrets.
- Enable GitHub secret scanning and push protection on the repository.
- Keep dependencies current; run `pnpm audit` before releasing.
