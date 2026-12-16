# Installation (Windows)
Prereqs: Node 18+ (tested 24), PostgreSQL 16 running, optional Ollama.
```powershell
cd "C:\xampp\htdocs\AI-Powered IT Service Management & Incident Resolution Platform"
corepack pnpm install
copy .env.example .env   # edit DATABASE_URL + JWT_SECRET; copy same to apps\api\.env
corepack pnpm --filter @apps/api db:generate
corepack pnpm --filter @apps/api db:push   # or db:migrate (dev) — creates tables
corepack pnpm --filter @apps/api db:seed
corepack pnpm --filter @apps/api dev:server   # terminal 1 -> http://localhost:4000/api/v1 , docs /api/docs
corepack pnpm --filter @apps/web dev:app      # terminal 2 -> http://localhost:3000
```
If PostgreSQL is via Docker: `docker compose up -d db` first. Create DB `resolveiq` owned by your PG user.
AI: start Ollama, `ollama pull qwen3.5:9b` (optional — heuristic fallback otherwise). Set OLLAMA_URL/OLLAMA_MODEL in .env.
Demo logins after seed: admin@resolveiq.local/Admin@12345, manager@resolveiq.local/Manager@123, agent@resolveiq.local/Agent@12345, employee@resolveiq.local/Employee@123 (override via SEED_ADMIN_* env).
