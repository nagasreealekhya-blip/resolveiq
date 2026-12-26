# Release Evidence

This document captures the evidence required to verify that a specific version of ResolveIQ is ready for production deployment. It serves as a single source of truth for auditors, reviewers, and the operations team.

## Contents

1. **Version & Commit**
   - Release version (e.g., `1.0.0`).
   - Exact Git commit SHA.
   - Build timestamp (UTC).

2. **Build & Artifact**
   - Build tool and version used.
   - Link to the built artifact (Docker image tag, zip, etc.).
   - Hash of the artifact for integrity verification.

3. **Test Results**
   - Test suite coverage (line, branch, statement).
   - Mutation testing score.
   - Individual test outcomes (passed, failed, skipped).
   - Automated test run duration.

4. **Deployment Information**
   - Deployment environment (staging, production).
   - Deployment ID and timestamp.
   - Status (`passed`, `failed`, `pending`, `blocked`).
   - Rollback history (if any) with version, timestamp, and reason.

5. **Approvals**
   - Approver name and email.
   - Approval timestamp.
   - Any required signatures or approval workflow logs.

6. **Status**
   - Current operational status (`passed`, `failed`, `pending`, `blocked`, `not tested`).

7. **Artifacts & Links**
   - Links to CI logs, test reports, and deployment scripts.
   - Access permissions for reviewers.

## Verification Checklist

- [ ] Commit SHA matches the code used to build the release.
- [ ] Artifact hash is recorded and verifiable.
- [ ] All test suites (unit, integration, e2e) are run and results are attached.
- [ ] Deployment logs show successful completion and no errors.
- [ ] Rollback procedure has been tested and documented.
- [ ] Approvals are signed off by authorized personnel.
- [ ] Release status reflects the true state of the system.

## Ownership

- **Release Manager**: <Name>
- **Approver**: <Name>
- **Last Updated**: <Date>

*This evidence must be stored in the version‑controlled `docs/quality/` directory and referenced from the release record.*