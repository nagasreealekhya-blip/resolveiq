# Configuration reference

All runtime variables live in `.env` (copy from `.env.example`; never commit real values).
`node scripts/docs-check.mjs` fails CI if a variable in `.env.example` is missing from this page.

## Core API and database

| Variable | Default (`.env.example`) | Purpose |
|---|---|---|
| `DATABASE_URL` | local PostgreSQL URL | Prisma connection string (`postgresql://user:pass@host:5432/db?schema=public`). Required. |
| `JWT_SECRET` | placeholder | Signs access, refresh and MFA challenge tokens. Strong random value required in production. |
| `JWT_EXPIRES_IN` | `15m` | Access-token lifetime. |
| `REFRESH_TOKEN_DAYS` | `7` | Refresh-token lifetime in days (rotation + hashing at rest). |
| `PORT` | `4000` | API listen port. |
| `WEB_ORIGIN` | `http://localhost:3000` | Allowed CORS/CSRF origin and links in emails/notifications. |
| `NODE_ENV` | `development` | Enables production guards (secure cookies, CSP, metrics token, seed protections). |
| `TRUST_PROXY` | unset | Set to `1` behind a trusted reverse proxy so `X-Forwarded-For` is honoured. |
| `UPLOAD_DIR` | `storage/uploads` | Local attachment storage directory (outside public assets). |
| `REDIS_URL` | unset | Shared rate-limit windows, permission-claims cache and cross-instance SSE pub/sub. Empty = single-instance. |
| `RATE_LIMIT_TTL_MS` | `60000` | Auth rate-limit window. |
| `RATE_LIMIT_MAX` | `300` | Auth requests allowed per window. |
| `ANALYTICS_CACHE_TTL_MS` | code default | Analytics response cache TTL (not in `.env.example`). |
| `RETENTION_DISABLED` | unset | Set when running destructive maintenance/seed scripts that must skip retention sweeps. |

## Authentication and MFA

| Variable | Default | Purpose |
|---|---|---|
| `MFA_ENCRYPTION_KEY` | unset | 32-byte hex/base64 key for AES-256-GCM TOTP secrets. Required only when MFA is used; keep stable. |
| `MFA_CHALLENGE_TTL` | `5m` | Lifetime of the post-password MFA challenge token. |
| `STEP_UP_TTL` | `5m` | Lifetime of step-up grants for sensitive admin actions. |
| `SEED_ADMIN_EMAIL` | dev seed email | Initial admin email for `db:seed`. |
| `SEED_ADMIN_PASSWORD` | dev seed password | Initial admin password for `db:seed`; development-only, never reuse in shared deployments. |

## AI providers

The deterministic heuristic fallback always works when no provider answers.

| Variable | Default | Purpose |
|---|---|---|
| `OLLAMA_URL` | `http://localhost:11434` | Ollama base URL. |
| `OLLAMA_MODEL` | `qwen3.5:9b` | Ollama model for classify/recommend/generate. |
| `AI_TIMEOUT_MS` | `15000` | Provider timeout; on timeout the validated heuristic fallback answers. |
| `LLM_PROVIDER` | `ollama` | Set to `openai-compatible` to use any OpenAI-compatible chat endpoint. |
| `LLM_BASE_URL` | unset | OpenAI-compatible base URL (without trailing slash). |
| `LLM_API_KEY` | unset | Server-side API key for the OpenAI-compatible provider. Never expose to the web app. |
| `LLM_MODEL` | unset | Model name for the OpenAI-compatible provider. |
| `AI_EVAL_OLLAMA` | unset | `1` adds the live Ollama comparison to `ai:eval` (not in `.env.example`). |
| `AI_EVAL_OLLAMA_SAMPLE` | code default | Sample size for that comparison. |
| `AI_BENCH_MODELS` | installed models | Comma-separated Ollama models for `ai:bench`. |
| `AI_BENCH_SAMPLE` | code default | Sample size for `ai:bench`. |
| `AI_BENCH_TIMEOUT_MS` | code default | Per-request timeout for `ai:bench`. |

## Attachments and S3

| Variable | Default | Purpose |
|---|---|---|
| `S3_BUCKET` | unset | When set, uploads use S3-compatible storage so instances share files. |
| `S3_ENDPOINT` | unset | S3-compatible endpoint (MinIO/AWS/etc.). |
| `S3_REGION` | `us-east-1` | Bucket region. |
| `S3_ACCESS_KEY_ID` | unset | Storage access key id. |
| `S3_SECRET_ACCESS_KEY` | unset | Storage secret access key. |
| `S3_FORCE_PATH_STYLE` | `true` | Path-style addressing (needed by MinIO). |
| `S3_PREFIX` | `attachments/` | Key prefix for attachments. |

## Email and SLA

| Variable | Default | Purpose |
|---|---|---|
| `SMTP_HOST` | unset | SMTP host. Empty = email delivery is a safe no-op; in-app notifications still work. |
| `SMTP_PORT` | `587` | SMTP port. |
| `SMTP_USER` | unset | SMTP username. |
| `SMTP_PASS` | unset | SMTP password. |
| `SMTP_FROM` | local sender | From address for password reset and notification emails. |
| `SMTP_SECURE` | `false` | Use implicit TLS (typically port 465). |
| `SLA_REGION` | `IN` | Holiday calendar region used by the seed and SLA calculations. |

## Web and observability

| Variable | Default | Purpose |
|---|---|---|
| `CSP_ENFORCE` | `true` | Production CSP mode; `false` falls back to `Content-Security-Policy-Report-Only`. Development is always report-only. |
| `METRICS_TOKEN` | unset | Bearer/query token protecting `GET /api/v1/metrics`; required in production. |
| `OTEL_ENABLED` | unset | Enable OpenTelemetry tracing. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | unset | OTLP collector endpoint. |
| `OTEL_CONSOLE` | unset | `1` prints spans locally without a collector. |
| `OTEL_SERVICE_NAME` | `resolveiq-api` | Service name reported to telemetry backends. |
| `OTEL_TRACES_SAMPLER_ARG` | `1` | Trace sampler ratio. |
| `NEXT_PUBLIC_API_URL` | `http://localhost:4000/api/v1` | Public API base URL baked into the Next.js build. |
| `NEXT_DIST_DIR` | `.next` | Build output directory override (used for scratch/E2E builds). |
| `NEXT_STANDALONE` | unset | `1` emits the self-contained Docker standalone server. |

## Verification, operations and scripts

These variables are read by scripts rather than the API runtime and are optional unless noted.

| Variable | Used by | Purpose |
|---|---|---|
| `API` | contract/smoke/security/load scripts | API base URL (default `http://localhost:4000/api/v1`). |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | `api-contract.mjs` | Seed admin credentials for live contract checks (defaults match `db:seed`). |
| `WEB` | Playwright | Web base URL for E2E runs (default `http://localhost:3000`). |
| `VISUAL_REGRESSION` | Playwright | `1` enables opt-in pixel-baseline specs. |
| `INTEGRATION_DATABASE_URL` | `integration-db.spec.ts` | Opt-in real-Postgres test database; must be a scratch `*_integration*` DB locally. |
| `PG_BIN` / `PG_DUMP_BIN` | `restore-verify.mjs` / `backup-db.mjs` | PostgreSQL binary directory or `pg_dump` path override. |
| `SOURCE_DATE_EPOCH` | `sbom.mjs` | Reproducible SBOM timestamp override. |
| `ALERT_WEBHOOK_HOST` / `ALERT_WEBHOOK_PORT` | `alert-webhook-sink.mjs` | Local Alertmanager webhook sink bind address/port. |
| `API_IMAGE` / `MULTI_DATABASE_URL` | `multi-instance-check.mjs` | Image and scratch database for multi-instance verification. |
| `CONC` / `REQS` | `load-test.mjs` | Load-test concurrency and request count. |
| `BUDGET_P50_MS` / `BUDGET_P95_MS` / `BUDGET_P99_MS` / `MAX_ERROR_RATE` | `load-test-auth.mjs` | Optional latency/error budget overrides. |
| `CI` | integration test guard | Allows the CI service database to run destructive integration tests. |
