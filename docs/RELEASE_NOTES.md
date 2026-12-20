# Release notes

## Unreleased (main, 2026-12-20)

### Added
- **Unified ITSM timeline** - `GET /incidents/:id/timeline` merges history, comments/internal notes,
  attachments, SLA events, AI predictions and linked problem/change/service-request/asset/KB records
  into one access-checked feed, rendered in the incident detail page. Incidents now carry indexed,
  nullable links to those four entities (migration `20261220160000_add_incident_links`).
- **Workflow automation** - allowlisted trigger/condition/action rules with no user-supplied code,
  idempotent execution, retries to dead-letter, depth limits, run history, admin API and
  `/admin/workflows` UI (migration `20261220170000_add_workflows`).
- **AI evaluation dashboard** - `GET /ai/evaluation` and `/ai-evaluation` expose the shared
  evaluation engine, including the held-out split, per-class metrics and the confusion matrix.
- **Pluggable AI provider** - `LLM_PROVIDER=openai-compatible` with `LLM_BASE_URL`, `LLM_API_KEY`,
  `LLM_MODEL`; Ollama remains the default, and validation, timeout, fallback and provenance are unchanged.
- **Command palette** - Ctrl/Cmd+K global search with role-filtered navigation and permission-scoped
  incident/KB results.
- **Demo environment** - deterministic `prisma/seed-demo.ts` and guarded `scripts/demo-reset.mjs`.
- **Security review pack**, cross-zone boundary checks, an expanded authorization matrix and
  automated restore verification (`scripts/restore-verify.mjs`).
- **ADR 0010** - multi-tenancy design spike (proposed, not implemented).

### Changed
- AI classifier vocabulary completed (`wireless`, `connectivity`, `subnet`, `bgp`, `ransomware`):
  category accuracy **70.1% → 72.0%**, macro F1 **71.5% → 73.1%** (held-out test half 69.5% → 72.9%).
- AI benchmark ranking now requires a ≥50% valid-answer rate before a model counts as usable.

### Fixed
- Grafana no longer defaults its admin password to `admin` (`GRAFANA_PASSWORD` is required).
- Accessibility label/name mismatch on the command-palette trigger (found by axe).
- Strict-mode locator collisions in E2E specs caused by the new timeline content.
- Stale CSP description in `SECURITY.md`.

### Verification at this commit
- Unit/AI/integration: **546 passed, 4 opt-in DB tests skipped** (62 suites).
- Playwright (Chromium/Firefox/WebKit): **186 tests, 149 passed, 37 skipped** (opt-in pixel
  baselines + one documented WebKit case).
- API and web builds green; web lint clean; OpenAPI drift-free (103 paths).
- Live probes: security checks, permission matrix (32 endpoints × 4 roles + timeline IDOR),
  smoke, version, idempotency and web contract all PASS.

### Known limitations
- Single-organization deployment; multi-tenancy is design-only (ADR 0010).
- No independent penetration test, no staging deployment evidence, no Alertmanager delivery.
- Local LLM generation is slower than the 5 s interactive budget on the documented CPU, so the
  validated heuristic classifier is the interactive path.
- Manual screen-reader review and the recorded demo video are still pending.
