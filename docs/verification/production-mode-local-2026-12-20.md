# Production-mode run on this host (2026-12-20)

Scope: prove the **production artifacts** boot and serve correctly without Docker. This is not a
real deployment (no remote host, no secrets, no TLS) - it closes the "never seen running in
production mode" gap locally, not the "never deployed for real" gap.

## How it was run
```powershell
corepack pnpm build              # shared + API + web (Next production build)
# API from the compiled output, production env:
$env:NODE_ENV='production'; $env:PORT='4000'; $env:WEB_ORIGIN='http://localhost:3000'
node dist/main.js                # in apps/api
# Web:
$env:NODE_ENV='production'; corepack pnpm exec next start -p 3000   # in apps/web
```

## Evidence
- API boot log: all modules loaded, 98 route mappings, `[NestApplication] Nest application successfully started`,
  structured JSON request logs (requestId/method/path/status/durationMs).
- `GET /api/v1/health` -> 200 `{"status":"ok","database":"up"}`, `uptime` increasing.
- `GET /api/v1/health/live` -> 200, `GET /api/v1/health/ready` -> 200.
- `GET /api/v1/metrics` without `METRICS_TOKEN` -> **404** (the documented production access rule; it is open only in development).
- Web: `next start` ready in 1021 ms; `GET /login` -> 200.
- `node scripts/smoke.mjs` -> **SMOKE PASS** (login, incident create/assign/status/comment, AI classify via heuristic fallback, KB search, dashboard, scorecards) against the production build.
- `node scripts/security-checks.mjs` -> **ALL SECURITY CHECKS PASS** (22 checks, incl. refresh rotation/reuse, MFA bypass probes, SQLi probe, IDOR/RBAC).

## What this does NOT prove
- A real deployment (SSH deploy workflow, registry, TLS, load balancer) - no host/secrets available.
- The Docker images - Docker engine is not available on this host in this session.
- Cross-instance behaviour - covered separately by `scripts/multi-instance-check.mjs` (needs Redis + two instances).
