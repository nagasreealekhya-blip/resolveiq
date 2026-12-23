# Deployment
Local: see installation.md. Containers: `docker build -f apps/api/Dockerfile -t resolveiq-api .` and web Dockerfile; `docker compose up -d db` for local PG. Full stack: `docker compose build api web` → `docker compose up -d db` → one-off schema push/seed in an api container (`docker compose run --rm api sh -c "pnpm --filter @apps/api db:push"`, seed with `SEED_ADMIN_PASSWORD` when `NODE_ENV=production`) → `docker compose up -d api web` (services: db, api:4000, web:3000; host ports overridable via `DB_PORT`/`API_PORT`/`WEB_PORT`/`WEB_ORIGIN`; `NEXT_PUBLIC_API_URL` is a web **build-arg** baked into the browser bundle and must be browser-reachable; the api container never runs migrations at startup; `redis` is behind the `optional` profile). Production: set NODE_ENV=production, strong JWT_SECRET (≥32 chars, enforced at startup in prod), secure cookies require HTTPS. Free tiers: deploy web (Vercel/Netlify free) + api container (Render/Railway free trial) + managed Postgres (Neon/Supabase free). Keep Ollama local only — never expose publicly; use optional cloud AI adapter env instead. Run migrations then seed on deploy.

## Docker verification (Windows, this host)
Docker Desktop is installed per-user at `%LOCALAPPDATA%\Programs\DockerDesktop` (CLI may not be on PATH service). Start via that exe; first startup can take several minutes (WSL2 backend init). Local PostgreSQL already occupies port 5432 — for container tests use alternate host ports, e.g. `docker run -d --name riq-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=resolveiq_fresh -p 5433:5432 -v riq-pgdata:/var/lib/postgresql/data postgres:16-alpine` and point a *copy* of DATABASE_URL at 5433 for push/seed verification. Never point test commands at the primary `resolveiq_fresh`/`resolveiq` databases with destructive flags.
## Production-readiness checklist
- [ ] Secrets: strong `JWT_SECRET` ≥32 chars (enforced at startup in production); seed refuses known demo passwords in production — **all four** `SEED_*_PASSWORD` variables are required, ≥12 chars and distinct (verified: seeding aborts if any is missing). Never commit `.env`.
- [ ] Compose secrets (hardened 2026-12-17): `JWT_SECRET` and `POSTGRES_PASSWORD` have **no defaults** — `docker compose config` fails fast naming the missing variable. `GRAFANA_PASSWORD` is likewise required whenever the compose file is parsed (there is no `admin` fallback). The API `DATABASE_URL` is built from `POSTGRES_*` parts (ambient dev `DATABASE_URL` no longer leaks in). All published ports bind `127.0.0.1` by default; put public traffic behind a TLS reverse proxy rather than widening bindings.
- [ ] HTTPS in front of the API so `Secure` cookies (auto-enabled when `NODE_ENV=production`) work; verify login cookie flags after TLS termination.
- [ ] Migrations: run `db:generate` → `db:migrate deploy` (or `db:push` on a fresh DB) → `db:seed` with production env; test restore from backup before first real use.
- [ ] Backups: `node scripts/backup-db.mjs [dir]` (pg_dump custom format; restore with `pg_restore -d <db> <file>`); schedule + keep off-host copies. Backups dir is gitignored — never commit dumps.
- [ ] Monitoring: poll `GET /api/v1/health` (public, reports DB up/down); alert on non-200. Application logs go to stdout (Nest logger) — ship to your platform log drain.
- [ ] SMTP: set `SMTP_*` env and send one test mail (password-reset flow) before relying on email; local-sink protocol test only proves the adapter (`scripts/smtp-sink-test.mjs`).
- [ ] AI: keep `OLLAMA_*` local-only (never expose Ollama publicly); heuristic fallback is the verified operating mode on slow CPUs.
- [ ] Load expectations: measured @100 concurrency (mixed APIs, 1 machine) p95 ≈2.26s, 0 errors — re-measure on target hardware before promising capacity.

Verification outcome (2026-12-16, this host): **BLOCKED — WSL2 not installed.** Docker Desktop (per-user install) was started; backend processes ran but the engine never responded to the CLI (repeated `docker ps`/`docker info` hangs >45–120s). Root cause confirmed: `wsl --status` → "The Windows Subsystem for Linux is not installed". Fix (admin PowerShell, then reboot): `wsl --install` → restart → launch Docker Desktop → `docker ps`. Container/migration/seed verification must be re-run after that.

Docker verification outcome — retry (2026-12-16, this host): **VERIFIED.** With WSL2 now available the engine responds (Docker Server 29.10.1). Ran the full committed compose stack on alternate host ports (DB 55433, API 4400, WEB 3300) so the native local services on 5432/4000/3000 were untouched: `docker compose config` valid (db/api/web); `docker compose build api web` OK (API tsc + Next build 39 routes inside images); `docker compose up -d db` healthy; one-off api container `pnpm --filter @apps/api db:push` + `db:seed` with `SEED_ADMIN_PASSWORD` (production guard active) OK; `docker compose up -d api web` → `GET /api/v1/health` **200** `{"status":"ok","database":"up"}`, `POST /api/v1/auth/login` **201**, web `/login` **200**; stack torn down with `docker compose down -v`. Fixes that made it work: `openssl` added to the api image (Prisma engines on Alpine), compose `db` healthcheck/env parameterised, api/web services added, api no longer auto-runs `db:push` at startup, `NEXT_PUBLIC_API_URL` build-arg for web, `.dockerignore` files for root/api/web. Local native PostgreSQL path (used for all other tests) is unaffected.

## Production images (multi-stage, 2026-12-18)
Both Dockerfiles are multi-stage and produce runtime-only images:
- `deps` installs the workspace from the committed lockfile (`--frozen-lockfile`).
- `build` builds `packages/shared`, generates the Prisma client, compiles the app and produces a self-contained production install with `pnpm deploy --prod` (the API runtime layer is ~136 MB of dependencies instead of the whole workspace).
- `runner` starts from the same Alpine base, copies only production dependencies plus build artifacts, replaces the Prisma postinstall stub with the generated client, runs as the non-root `node` user and declares a `HEALTHCHECK` (`/api/v1/health/live` for the API, `/login` for the web app).

Build:
```powershell
docker build -f apps/api/Dockerfile -t resolveiq-api:local .
docker build -f apps/web/Dockerfile --build-arg NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1 -t resolveiq-web:local .
```

## Production compose stack
`docker-compose.yml` is the base; `docker-compose.prod.yml` adds restart policies, API/web healthchecks, web-waits-for-healthy-API, and one-off `migrate`/`seed` tools:

```powershell
$env:POSTGRES_PASSWORD='...'; $env:JWT_SECRET='...'; $env:MFA_ENCRYPTION_KEY='...'
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d db
docker compose -f docker-compose.yml -f docker-compose.prod.yml run --rm migrate
docker compose -f docker-compose.yml -f docker-compose.prod.yml run --rm seed   # needs the four SEED_*_PASSWORD vars
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d api web
```

`API_IMAGE`/`WEB_IMAGE` select the images (defaults `resolveiq-api:latest` / `resolveiq-web:latest`). The API container never runs migrations at startup; `migrate` uses the Dockerfile's `build` stage because the production image intentionally carries no Prisma CLI.

## Operational configs (2026-12-22)

- **Edge limits:** `ops/edge/nginx.conf` is a full nginx config (mount as `/etc/nginx/nginx.conf`; compose profile `edge`, host port `EDGE_PORT` default 8080). It applies per-IP rates (auth 10 r/m burst 5, API 30 r/s burst 60), connection cap 25 and 429 statuses. Kubernetes limits live in `ops/k8s/ingress.yaml` and `ops/k8s/ingress-auth.yaml`; set `TRUST_PROXY` on the API when behind the edge so app-level throttling sees the client IP.
- **Connection pooling (multi-instance):** `ops/pgbouncer/pgbouncer.ini` is a validated transaction-pooling config for deployments past ~3 API instances (PostgreSQL allows 100 connections; Prisma defaults to 25 each). Use `DATABASE_URL=...&pgbouncer=true&connection_limit=10`; rationale and operational notes in `ops/pgbouncer/README.md` and `docs/performance/benchmark.md`.
- **Alertmanager + SLOs:** `ops/alertmanager/alertmanager.yml` routes critical/warning alerts to the local webhook sink (`scripts/alert-webhook-sink.mjs`, compose service `alert-webhook`) and Prometheus targets `alertmanager:9093`; replace the receiver URL for a real on-call channel. SLO rules are in `ops/prometheus/slo-rules.yml`; SLO definitions and the on-call runbook are in `docs/operations/SLO.md`.
- **SBOM:** `docs/quality/sbom.cdx.json` is deterministic from `pnpm-lock.yaml`; regenerate after lockfile changes with `node scripts/sbom.mjs` and verify with `node scripts/sbom.mjs --check`.
- **Image provenance:** `deploy.yml` builds every pushed image with `docker/build-push-action` using `provenance: true` + `sbom: true` (in-toto/SBOM attestations on the manifest) and then attaches a GitHub-signed attestation per image with `actions/attest-build-provenance` (requires `id-token: write` + `attestations: write`). Verify a deployed image with `gh attestation verify oci://ghcr.io/<owner>/<repo>/api:<tag> --repo <owner>/<repo>`. The structure is statically checked by `node scripts/ops-config-check.mjs`; the workflow itself has not run here (no staging host, no GitHub runner).
- **Validation:** `node scripts/ops-config-check.mjs`, `node scripts/secret-scan.mjs [--history]`, `node scripts/sbom.mjs --check`; CI also runs `promtool`, `amtool` and `nginx -t` via Docker in the `docker` job and validates all compose profiles.

## CI/CD
- `ci.yml` builds both production images on every run and scans them with Trivy (`HIGH,CRITICAL`, fixable only, fails the job), validates the merged compose configuration, and keeps the existing build/test/E2E jobs.
- `deploy.yml` (manual dispatch or `v*` tag) pushes `api`, `web` and `migrate` images to GHCR with provenance + SBOM attestations and GitHub-signed provenance, applies `prisma migrate deploy`, deploys over SSH, verifies `/api/v1/health/ready` and re-deploys the previous tag when verification fails. It is gated by the `DEPLOY_ENABLED` repository variable.
- Required environment secrets: `DEPLOY_DATABASE_URL`, `DEPLOY_SSH_KEY`, `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_DIR`, `DEPLOY_URL`; optional variable `PUBLIC_API_URL` for the web bundle. The deploy job has never run here (no staging host): it is implemented and reviewed, not claimed as verified.

## Migration and rollback runbook
1. Back up first: `node scripts/backup-db.mjs` (custom-format `pg_dump`; restore with `pg_restore -d <db> <file>`).
2. Apply forward-only migrations: `pnpm --filter @apps/api exec prisma migrate deploy --schema ../../prisma/schema.prisma` (never `migrate dev` against production).
3. Verify: `/api/v1/health/ready` returns 200 and the application login succeeds.
4. Rollback: Prisma migrations are forward-only. Either restore the backup from step 1, or rehearse/apply the reverse DDL with `node scripts/rollback-drill.mjs` against a scratch database (it refuses non-scratch names) before touching production. Re-deploy the previous application image tag; the deploy workflow does this automatically on a failed health check.

## Kubernetes (ops/k8s, 2026-12-20)

Manifests for the API + web on Kubernetes live in `ops/k8s` (README there has the full
apply order): namespace, ConfigMap, Secret example (real Secret created out-of-band),
API/web Deployments with `/health/live` + `/health/ready` probes and hardened
securityContexts, Services, nginx Ingress, HPAs, PodDisruptionBudgets and a shared
uploads PVC. Migrations stay a separate controlled step, exactly as with compose.

```
kubectl apply -k ops/k8s
```

Verified statically (`kubectl` present, no cluster on this host): `kubectl kustomize ops/k8s`
renders all 13 resources (including the stricter `ingress-auth.yaml`). A cluster-level `apply`
is **not** verified here.

## Verification (2026-12-18, this host, Docker engine 29.10.1)
- **API image** (`resolveiq-api:dev`, multi-stage): container started against the local Postgres and reported `GET /api/v1/health` 200, `GET /api/v1/health/ready` 200, Docker `HEALTHCHECK` **healthy**, and `POST /api/v1/auth/login` **201** for the production-seeded admin. Image size 624 MB (the previous workspace-wide runtime install was 2.16 GB).
- **Web image** (`resolveiq-web:dev`, Next standalone): `/login` **200**, Docker healthcheck **healthy**, image 474 MB (the non-standalone deploy was 2.2 GB).
- **Fresh compose stack** (isolated project `riqphase2`, new volume, alternate ports 55433/4400/3300): `db` healthy ? `migrate` applied all **7 migrations** ? `seed` with production guard (demo password rejected **401**, `SEED_*` password accepted **201**) ? `api` and `web` both **healthy**, `web /login` 200. Stack and volume torn down afterwards.
- **Rollback drill** on the fresh containerized DB (`resolveiq_rollback`): **PASS** (40 tables / 7 migrations ? all DOWNs ? re-deploy ? 40 / 7).
- **Security regression** against the containerized API: `scripts/security-checks.mjs` **22/22 ALL PASS**.
- **Not verified locally:** Trivy image scan (tool not installed here; wired into CI), the `deploy.yml` deployment (no staging host/secrets), and the CI Docker job itself. These are implemented and statically reviewed, not claimed as executed.

## Staging run record (template - NOT executed)

`deploy.yml` and `docker-compose.prod.yml` were re-reviewed statically on 2026-12-20. Nothing below
has been run on a staging host; fill this in only with real evidence, then move it out of the
template section.

| Check | Evidence to attach | Result |
|---|---|---|
| Deploy with `DEPLOY_ENABLED=true` | workflow run URL | _not run_ |
| `prisma migrate deploy` on staging DB | migrate log + `migrate status` | _not run_ |
| `/health/ready` 200 after deploy | curl output | _not run_ |
| Prometheus alert actually fires | Alertmanager/Prometheus screenshot + rule name | _not run_ |
| Readiness failure triggers rollback | workflow run showing the failed check + rollback step | _not run_ |
| Graceful shutdown (SIGTERM) | container log showing teardown | _not run_ |
| Multi-instance (2 API replicas + Redis) | `scripts/multi-instance-check.mjs` output | _not run_ |

Static review notes (not defects proven in a run):
- SSH host keys are trusted via `ssh-keyscan` (TOFU) in `deploy.yml`; pinning a known host key
  through a secret would remove that trust-on-first-use step.
- Rollback redeploys the previous **image tag** only; migrations are forward-only, so a deploy whose
  migration succeeded is not fully reverted by the workflow (restore from backup is the documented path).
