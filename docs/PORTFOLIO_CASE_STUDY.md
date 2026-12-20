# ResolveIQ — Portfolio Case Study

**AI-Powered Enterprise IT Service Management & Incident Resolution Platform**
NestJS · Next.js · PostgreSQL/Prisma · Ollama (optional local LLM) · Docker · Playwright

---

## The problem

IT teams in mid-size organizations juggle incidents, service requests, assets, risks, SLAs and knowledge in disconnected tools — with ticket queues that grow faster than staff can triage them. ResolveIQ is a single platform for that whole surface: employees report incidents and request services; agents work a prioritized queue against SLA clocks; managers approve, measure, and plan; and a local AI assistant (Ollama) suggests categorization, routing, and troubleshooting steps — while the product keeps working fully offline through a validated heuristic fallback.

## The solution (v1.0.0)

- **Incidents:** lifecycle state machine enforced server-side, assignment/escalation, internal notes (staff-only), attachments, full history, related-ticket and similarity detection.
- **Service management:** service requests with designated-approver workflows, change management with unanimous approvals, problem management linked to incidents.
- **SLA engine:** per-priority/category policies, business-hours deadlines with a holiday calendar, 60-second breach scheduler, compliance reporting.
- **Assets & risks:** asset register (serial, assignee, team, warranty runway) and a risk register whose inherent/residual scores are computed server-side from likelihood × impact.
- **Knowledge base:** publish/draft lifecycle (drafts are staff-only), feedback scoring, PostgreSQL full-text search.
- **AI centre:** classification (category/priority/urgency/impact), troubleshooting recommendations with KB grounding, summarization, routing suggestions (category→team mapping + least-loaded agent), chat assistant, trend analysis, and an explainable predictive-risk ranking for open incidents.
- **Operations:** infrastructure status page (DB/AI health, counts, warranty expiries) behind a dedicated permission, real-data analytics, agent scorecards with snapshots, notifications, and an audit trail for sensitive actions.

## Architecture & key engineering decisions

```
Browser ── Next.js 15 (app router, React 19, TanStack Query)
            │  httpOnly cookie auth, /api/v1
            ▼
NestJS 11 API ── PermissionsGuard (DB-reloaded claims) ── DTO validation
            │
            ├── Prisma ── PostgreSQL 16 (40 models)
            ├── Ollama (optional, timeout + schema-validated fallback)
            └── local storage/uploads (attachments, never public)
```

Decisions worth defending in an interview:

1. **Permissions are reloaded from the database on every request** (15-second cache) instead of trusting JWT claims for 15 minutes. Demoting a manager or deactivating an account takes effect in seconds — verified live (demotion→403, deactivation→401).
2. **Refresh-token reuse = theft signal.** Rotated tokens are hashed at rest; presenting an already-rotated token revokes the user's entire session family and writes an audit event.
3. **Designated-approver enforcement.** Audits found managers could approve requests/changes assigned to someone else; approvals now require a pending designated approver (changes: unanimous).
4. **AI proposes, humans dispose.** Every model output is Zod-validated (including enum-case normalisation, after measuring that the local model emits `"High"` instead of `"HIGH"`), stored as a prediction with accept/reject, and never auto-executes anything. Measured live: classify 201 in 19.1s on CPU; at a 5s interactive timeout the deterministic fallback answers instantly.
5. **Migrations with a safe upgrade story.** A baseline migration plus an additive incremental one; both the fresh-install path (`migrate deploy`) and the existing push-created DB path (`migrate resolve` + deploy) were proven to converge to the identical schema, with seed idempotency and FK-integrity checks.
6. **Honest scope:** single-organization deployment (Team = department). Multi-tenancy is designed on paper (`docs/SAAS_ASSESSMENT.md`) but deliberately not half-implemented.

## Security highlights

DTO allowlists on every write endpoint (mass-assignment closed), internal notes and KB drafts staff-only, AI endpoints enforce per-incident access, CSRF origin check + SameSite cookies, upload MIME/extension validation with random stored names outside public dirs, rate-limited auth endpoints, production seed guards (demo passwords refused), and correlation-ID structured logging with a consistent error envelope.

## Verification (all executed, 2026-12-17)

| Suite | Result |
|---|---|
| Unit tests (SLA business-hours, AI schema/fallback, email, risk scoring) | 19/19 |
| Security regression script | 11/11 |
| Permission-matrix probe (new modules × 4 roles + unauth + dup-serial) | 33/33 |
| Playwright E2E (4-role login, lifecycle, KB, admin/RBAC) | 11/11 |
| Load @ 100 concurrency × 300 (authenticated mixed API) | 300 ok, 0 errors, 188.8 rps |
| Docker fresh stack (migrate deploy → prod seed → login → restart persistence) | Verified |
| Backup → restore into scratch DB | Verified (contents matched) |

Current figures are maintained in `docs/PROJECT_GUIDE.md` and `docs/testing.md` (unit **496 passed / 4 skipped**, E2E **132 tests: 131 passed / 1 skipped** across Chromium/Firefox/WebKit, coverage thresholds met); the table above is the 2026-12-17 snapshot.

## Known limitations (stated plainly)

Single-tenant only · Ollama live generation is slow on CPU (fallback-first by design) · no full manual accessibility audit yet · Redis failover behavior under a live outage is unverified.

## Demo walkthrough (5 minutes)

1. Log in as employee → create "VPN drops every 5 minutes" incident → open it and run **AI Classify** (Network/HIGH) and **Troubleshooting steps**.
2. Log in as manager → assign it, watch it move through statuses; add an internal note (invisible to the employee).
3. Check **Predictive Risk** for the SLA-breach ranking, then **Analytics** and **Scorecards**.
4. Create an asset and a risk (likelihood 4 × impact 5 → CRITICAL, computed server-side).
5. Open **Infrastructure** — database up, AI fallback state, live counts.
6. Log in as employee again: no Infrastructure/Assets/Risks access (403 by permission, hidden in nav).

Demo accounts (development seed): `admin@resolveiq.local / Admin@12345`, `manager@… / Manager@123`, `agent@… / Agent@12345`, `employee@… / Employee@123`.
