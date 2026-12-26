# Release Rollback Runbook

This runbook describes the step‑by‑step process to roll back a release in case the deployment fails or causes critical issues. Follow the checklist in order; each step includes commands, expected outcomes, and verification points.

## 1. Preconditions

- **Rollback Authority**: Only the Release Manager or an appointed on‑call engineer may initiate a rollback.
- **Backup**: Ensure a recent backup of the database and file storage exists.
- **Rollback Version**: Identify the previous stable version (e.g., `1.0.0‑previous`) that will be restored.

## 2. Rollback Steps

| Step | Action | Command / UI | Expected Outcome | Verification |
|------|--------|--------------|------------------|--------------|
| 1 | **Stop the new service** | `docker-compose stop app` (or equivalent) | New containers are halted | `docker ps` shows no running `app` containers |
| 2 | **Deploy previous version** | `docker-compose pull previous-image && docker-compose up -d` | Old containers start | `docker ps` shows the previous image running |
| 3 | **Run DB migrations (if needed)** | `pnpm db:migrate --target 20261226_rollback` (example) | Schema matches previous version | Verify migration history table |
| 4 | **Validate health** | `curl -f http://localhost:3000/health` | HTTP 200 OK | No error response |
| 5 | **Run smoke tests** | Execute automated smoke suite | All tests pass | Test report shows `PASS` |
| 6 | **Update release record** | Edit `RELEASE_EVIDENCE.md` with new rollback timestamp and version | Release status changes to `passed` (post‑rollback) | Release dashboard reflects new status |
| 7 | **Notify stakeholders** | Send Slack/Teams message with rollback details | All relevant parties are aware | Message logged in audit trail |

## 3. Post‑Rollback Checks

- **Monitoring**: Verify that key metrics (CPU, memory, request latency) return to baseline within 5 minutes.
- **Alerts**: Ensure no critical alerts are firing; silence any that were triggered during the incident.
- **Audit Log**: Confirm that the rollback event is recorded in the system audit log.

## 4. Communication Template

```
Subject: Rollback of Release {new_version} initiated

Team,

At {timestamp} we observed {issue_description} in the {environment} environment. To mitigate, we are rolling back to version {previous_version}.

Steps taken:
1. Stopped new service containers.
2. Deployed previous image {image_tag}.
3. Applied DB migration {migration_id}.
4. Verified health endpoint and ran smoke tests.

Current status: {status} (passed/failed).

Next actions:
- Continue monitoring for {duration}.
- Update release record with rollback details.

Please reply if you have questions or concerns.

Regards,
{Your Name}
Release Manager
```

## 5. Rollback Log Template

| Timestamp (UTC) | Action | Responsible | Outcome | Notes |
|-----------------|--------|-------------|---------|-------|
| 2026‑12‑26 10:15 | Stop new containers | Alice | ✅ | Containers halted |
| 2026‑12‑26 10:18 | Deploy previous image | Bob | ✅ | Image `resolveiq:1.0.0‑previous` pulled |
| 2026‑12‑26 10:20 | Run DB migration | Charlie | ✅ | Migration applied |
| 2026‑12‑26 10:22 | Health check | Alice | ✅ | `200 OK` |
| 2026‑12‑26 10:25 | Smoke test | Bob | ✅ | All 12 tests passed |
| 2026‑12‑26 10:27 | Update release record | Alice | ✅ | Release status set to `passed` |

*Keep this log in `docs/quality/ROLLBACK_LOG.md` and reference it from the release evidence.*

---  

*End of Runbook*