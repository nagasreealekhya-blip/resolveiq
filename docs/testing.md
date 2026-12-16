# Testing
Unit: `corepack pnpm --filter @apps/api test` (SLA business-hours calc, AI heuristic + Zod schema, transition map).
Integration: run API+DB+seed, then exercise endpoints (login cookie flow, create/assign/status/comment incident, KB feedback, analytics) — see scripts/smoke.mjs.
E2E: tests/e2e/resolveiq.spec.ts (Playwright, chromium installed) — **11/11 passed** (46s→24s runs): all 4 role logins, employee-no-admin-nav, admin users, incident create+comment, agent queue, manager approvals, KB search+helpful vote, unauth redirect. Run: `corepack pnpm --filter @apps/web exec playwright test --config ../../playwright.config.ts` (servers must be running).
Security regression: `node scripts/security-checks.mjs` — **11/11 PASS** (unauth 401, employee RBAC 403, IDOR 403, invalid transition 400, CSRF cross-origin 403, refresh rotation + reuse-rejected, wrong password 401, SQLi probe safe).
Auth load test: `node scripts/load-test-auth.mjs <conc> <total>` — 25/50/100 concurrency ×300 req: **0 errors at all levels** (see README for latencies; analytics is the bottleneck, optimized via groupBy + slim list payload).
AI bench: `node scripts/ai-bench.mjs` — qwen2.5:3b warm direct chat ~12s tiny output; full classify >60s at ~1.8 tok/s CPU on this machine → heuristic fallback (5s timeout) is the effective path here; measured honestly.
Type/lint/build: api `tsc --noEmit`, web `next build`.
Load: `node scripts/load-test.mjs` (measures health+analytics latency; see README for measured results).
