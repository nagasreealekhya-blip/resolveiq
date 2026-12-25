# 3–5 minute demo script

A repeatable walkthrough for a screen recording or a live interview demo. Times are targets.
The video itself is a portfolio asset and has not been recorded in this repository.

## Setup (before recording, not shown)
- API and web running, demo data ready: `node scripts/demo-reset.mjs` (docs/PROJECT_GUIDE.md).
- Browser at 1440×900, logged out, three tabs ready: employee, agent, admin.
- Optional: second terminal with `OTEL_CONSOLE=1` spans for the tracing beat.

## 0:00–0:30 — The problem
Say: "IT service desks juggle incidents, requests, SLAs and knowledge across tools. ResolveIQ is one
platform for that, with AI triage that degrades gracefully when the model is unavailable."

## 0:30–1:20 — Employee journey
1. Log in as `employee@resolveiq.local` → dashboard (own incidents only).
2. "New Incident": title "VPN keeps disconnecting", description, priority HIGH → create.
3. On the detail page: AI **Classify** (show category/priority, confidence, explanation, and the
   `source` badge — heuristic on this machine), then **Recommendations** (steps + grounded KB
   articles) and **Summarize**.
4. Show "My Incidents" and the service catalog: request "Password reset".

## 1:20–2:10 — Agent journey
1. Log in as `agent@resolveiq.local` → agent queue.
2. Open the new incident, assign to yourself, move it IN_PROGRESS → RESOLVED.
3. Add a comment, then an **internal note** (and mention that employees never receive internal notes).
4. Upload an attachment, download it again.

## 2:10–2:40 — Manager/admin
1. Log in as `manager` → approvals: approve the service request.
2. As `admin`: Users & Roles (permissions), SLA policies, Audit logs (the actions just performed),
   and Analytics (trend, SLA compliance, workload).

## 2:40–3:30 — Engineering evidence (the part most demos skip)
- Open `docs/performance/ai-eval-report.md`: "AI quality is measured, not claimed" (417 labeled
  cases, per-class F1, confusion matrix, honest provider section).
- Open `docs/audit/SECURITY_VALIDATION.md`: permission matrix, 22/22 security checks, ZAP baseline.
- Terminal: `corepack pnpm --filter @apps/api test` → 666 tests pass (10 opt-in DB tests skipped).
- If tracing is on: make a login request and show the single trace with `prisma.User.findUnique`
  as a child span, then the matching `traceId` in the JSON log line.

## 3:30–4:00 — Honest limits
Say: "Single organization by design, Postgres-backed with optional Redis for multi-instance state.
On this CPU the local model is too slow, so the validated heuristic fallback is the interactive
path; the same interface uses Ollama when it answers. The independent pen test and manual WCAG
audit are still external."

## Recording checklist
- [ ] No real credentials or customer data on screen (seed data only).
- [ ] Show the fallback badge honestly if Ollama is not answering.
- [ ] Keep it under 5 minutes; cut dead time, keep the AI and evidence beats.
- [ ] Upload to the portfolio and link it from README (`docs/screenshots/` holds the stills).
