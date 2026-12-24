# ResolveIQ Staging Deployment Runbook

Prerequisites:
- A staging server with Docker and Docker Compose installed
- A domain name with DNS pointing to the staging server
- TLS certificates (Let's Encrypt or self-signed for testing)
- SSH access with deploy privileges
- All environment variables from `.env.staging.example` filled in

## 1. Provision the Staging Host

```bash
# On the staging server
sudo apt-get update && sudo apt-get install -y docker.io docker-compose-plugin git
sudo usermod -aG docker $USER
newgrp docker
```

## 2. Clone the Repository

```bash
git clone https://github.com/nagasreealekhya-blip/resolveiq.git
cd resolveiq
git checkout v2.2.0  # or the release tag to deploy
```

## 3. Configure Environment

```bash
cp .env.staging.example .env.staging
# Edit .env.staging with real values:
# - POSTGRES_PASSWORD (min 32 chars)
# - JWT_SECRET (min 32 chars, random)
# - SEED_ADMIN_PASSWORD and other seed passwords (min 12 chars, distinct, non-demo)
# - SMTP credentials
# - S3 credentials
# - ALERT_SLACK_WEBHOOK_URL or ALERT_PAGERDUTY_ROUTING_KEY
# - METRICS_TOKEN
# - GRAFANA_PASSWORD
# - MFA_ENCRYPTION_KEY (32-byte hex - MUST be stable across deploys)
```

## 4. Create TLS Certificates

```bash
# Let's Encrypt (recommended)
sudo apt-get install -y certbot
sudo certbot certonly --standalone -d staging.resolveiq.local

# Or self-signed for testing
openssl req -x509 -newkey rsa:4096 -keyout key.pem -out cert.pem -days 365 -nodes
```

## 5. Deploy the Stack

```bash
# Copy environment file to the root (compose reads .env)
cp .env.staging .env

# Build and start the stack
docker compose -f docker-compose.yml -f docker-compose.prod.yml \
  --env-file .env.staging \
  up -d --build

# Verify services are healthy
docker compose -f docker-compose.yml -f docker-compose.prod.yml \
  --env-file .env.staging \
  ps
```

## 6. Run Migrations and Seed

```bash
# One-off migration (schema setup is NEVER automatic at container start)
docker compose -f docker-compose.yml -f docker-compose.prod.yml \
  --env-file .env.staging \
  run --rm api npx prisma migrate deploy --schema ../../prisma/schema.prisma

# Seed with production passwords (seed guard requires all SEED_* vars)
docker compose -f docker-compose.yml -f docker-compose.prod.yml \
  --env-file .env.staging \
  run --rm api npx tsx ../../prisma/seed.ts
```

## 7. Verify the Deployment

```bash
# Health checks
curl -s https://staging.resolveiq.local/api/v1/health          # database:up
curl -s https://staging.resolveiq.local/api/v1/health/live      # process only
curl -s https://staging.resolveiq.local/api/v1/health/ready     # ready or 503
curl -s https://staging.resolveiq.local/api/v1/metrics -H "Authorization: Bearer $METRICS_TOKEN"

# Authentication
curl -s -X POST https://staging.resolveiq.local/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@staging.resolveiq.local","password":"<SEED_ADMIN_PASSWORD>"}'

# Web UI
curl -s -o /dev/null -w "%{http_code}" https://staging.resolveiq.local/login
```

## 8. Run Security Checks

```bash
# From a machine with access to the staging API
API=https://staging.resolveiq.local/api/v1 node scripts/security-checks.mjs
API=https://staging.resolveiq.local/api/v1 node scripts/permission-matrix.mjs
API=https://staging.resolveiq.local/api/v1 node scripts/api-contract.mjs
API=https://staging.resolveiq.local/api/v1 node scripts/smoke.mjs
```

## 9. Rollback Procedure

```bash
# Rollback to the previous image tag
docker compose -f docker-compose.yml -f docker-compose.prod.yml \
  --env-file .env.staging \
  pull api web
docker compose -f docker-compose.yml -f docker-compose.prod.yml \
  --env-file .env.staging \
  up -d --build api web

# Or roll back to a specific tag
docker compose -f docker-compose.yml -f docker-compose.prod.yml \
  --env-file .env.staging \
  up -d --build api web
# where api image tag is set to the previous release tag
```

## 10. Backup and Restore

```bash
# Backup
node scripts/backup-db.mjs ./backups --env-file .env.staging

# Verify backup
node scripts/restore-verify.mjs --env-file .env.staging
```

## 11. Known Limitations

- Staging is single-instance: Redis failover and multi-instance pool tuning need a second host
- PITR needs WAL archiving to S3 (not configured in this runbook)
- TLS termination is at the edge/nginx layer; internal compose traffic is plain HTTP