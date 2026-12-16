# Testing
Unit: `corepack pnpm --filter @apps/api test` (SLA business-hours calc, AI heuristic + Zod schema, transition map).
Integration: run API+DB+seed, then exercise endpoints (login cookie flow, create/assign/status/comment incident, KB feedback, analytics) — see scripts/smoke.mjs.
E2E: tests/e2e/resolveiq.spec.ts (Playwright) — requires `npx playwright install chromium` (not run in this environment; honest status recorded).
Type/lint/build: api `tsc --noEmit`, web `next build`.
Load: `node scripts/load-test.mjs` (measures health+analytics latency; see README for measured results).
