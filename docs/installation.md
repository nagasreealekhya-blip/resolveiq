# Installation (Windows) — fresh machine walkthrough

This is the full path from a clean Windows machine to a running ResolveIQ. Every command was
executed on this project's host (Node 24, PostgreSQL 16, PowerShell).

## 1. Prerequisites
| Tool | Version | Notes |
|---|---|---|
| Node.js | **20+ LTS** (tested 24.18) | NestJS 11 requires Node 20+; the root `package.json` pins pnpm via `packageManager` |
| pnpm | 9.x via Corepack | `corepack enable` once (or always prefix with `corepack`) |
| PostgreSQL | 16 | running locally, or use Docker (`docker compose up -d db`) |
| Git | any recent | to clone the repository |
| Ollama | optional | only for live AI generation; the app works without it |
| Docker Desktop | optional | for containers, the multi-instance checks and the observability stack |

```powershell
corepack enable
corepack pnpm --version   # 9.x from package.json "packageManager"
```

## 2. Get the code and dependencies
```powershell
git clone <repository-url> "C:\xampp\htdocs\AI-Powered IT Service Management & Incident Resolution Platform"
cd "C:\xampp\htdocs\AI-Powered IT Service Management & Incident Resolution Platform"
corepack pnpm install
corepack pnpm --filter @resolveiq/shared build   # workspace package the API/web import from dist
```

## 3. Database
Create the database (once), then point the app at it:
```powershell
# local PostgreSQL 16; replace with your postgres password
& 'C:\Program Files\PostgreSQL\16\bin\psql.exe' -h localhost -U postgres -c "CREATE DATABASE resolveiq_fresh"
```
Or with Docker: `docker compose up -d db` (uses `POSTGRES_PASSWORD`/`POSTGRES_DB` from the environment).

## 4. Configuration
```powershell
copy .env.example .env
copy .env.example apps\api\.env
```
Edit both files:
- `DATABASE_URL="postgresql://postgres:<your-password>@localhost:5432/resolveiq_fresh?schema=public"`
- `JWT_SECRET` — a long random string (≥32 chars is enforced in production)
- `MFA_ENCRYPTION_KEY` — 32-byte hex/base64; **required for TOTP MFA enrollment**:
  `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
- optional: `OLLAMA_URL`/`OLLAMA_MODEL`, `SMTP_*`, `S3_*`, `REDIS_URL`, `METRICS_TOKEN`, `OTEL_*`

## 5. Schema and seed data
```powershell
corepack pnpm --filter @apps/api db:generate
corepack pnpm --filter @apps/api db:push        # dev workflow; a fresh DB can use: exec prisma migrate deploy
corepack pnpm --filter @apps/api db:seed        # base data (roles, users, SLA, KB, sample incidents)
corepack pnpm --filter @apps/api db:seed:demo   # optional: rich demo dataset (120 incidents, assets, risks)
# or fully reset a dedicated demo database (its name must contain "demo"):
node scripts/demo-reset.mjs
```

## 6. Run
```powershell
# terminal 1 (API compiles once, then runs dist with node --watch)
corepack pnpm --filter @apps/api dev:server     # http://localhost:4000/api/v1  · docs http://localhost:4000/api/docs
# terminal 2
corepack pnpm --filter @apps/web dev:app        # http://localhost:3000
```

## 7. Verify the install
```powershell
curl.exe http://localhost:4000/api/v1/health    # {"status":"ok","database":"up",...}
curl.exe http://localhost:4000/api/v1/health/ready
# web login page
start http://localhost:3000/login
```
Demo logins after seed (development only):
`admin@resolveiq.local / Admin@12345` · `manager@resolveiq.local / Manager@123` ·
`agent@resolveiq.local / Agent@12345` · `employee@resolveiq.local / Employee@123`

Run the suites:
```powershell
corepack pnpm --filter @apps/api test           # 409 passed, 4 opt-in DB tests skipped
corepack pnpm --filter @apps/api build
corepack pnpm --filter @apps/web build
corepack pnpm --filter @apps/web exec playwright install chromium firefox webkit
corepack pnpm --filter @apps/web exec playwright test --config ../../playwright.config.ts   # servers must be running
```

## 8. Optional: Docker stack
```powershell
$env:POSTGRES_PASSWORD='...'; $env:JWT_SECRET='...'
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d db
docker compose -f docker-compose.yml -f docker-compose.prod.yml run --rm migrate
docker compose -f docker-compose.yml -f docker-compose.prod.yml run --rm seed
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d api web
```
See `docs/deployment.md` for production details and `docs/observability.md` for Prometheus/Grafana.

## 9. Optional: Ollama
```powershell
ollama pull qwen2.5:3b
# OLLAMA_URL=http://localhost:11434, OLLAMA_MODEL=qwen2.5:3b in .env
```
On slow CPUs generation exceeds the interactive timeout; the validated heuristic fallback answers
instead (shown with a `source: heuristic` badge). Never expose Ollama publicly.

## Troubleshooting
| Symptom | Fix |
|---|---|
| `pnpm` not recognized | `corepack enable` (needs admin once) or prefix every command with `corepack` |
| Port 3000/4000 in use | stop the other process or set `PORT` / `next start -p <port>` |
| Prisma `P1000` auth error | check the password/URL in `DATABASE_URL` |
| Prisma engine error on Alpine | the API image installs `openssl` (already in the Dockerfile) |
| 401 on login after seed | passwords were rotated by a production seed; use the configured `SEED_*` values |
| Web calls fail with CORS | `WEB_ORIGIN` must match the browser origin exactly |
| AI always heuristic | Ollama unreachable or `AI_TIMEOUT_MS` too low; check `GET /api/v1/ai/health` |
