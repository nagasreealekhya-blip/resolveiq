# Release Checklist

Use this checklist to verify that all required steps are completed before marking a release as **passed**. Tick each item and attach the corresponding evidence.

## Pre‑Release

- [ ] **Version Bump**  
  - Version number incremented per SemVer.  
  - Release notes drafted and linked.

- [ ] **Commit SHA**  
  - Exact commit SHA identified.  
  - Commit message follows conventional format.

- [ ] **Build Artifact**  
  - Artifact built with approved toolchain.  
  - Artifact hash stored (e.g., Docker image digest).

- [ ] **Test Suite Execution**  
  - Unit tests run with ≥ 80 % coverage.  
  - Mutation testing score ≥ 70 %.  
  - All tests pass (no failures).

- [ ] **Static Analysis**  
  - Linting passes.  
  - Security scan (e.g., Snyk, Trivy) shows no high‑severity findings.

- [ ] **Documentation Update**  
  - README, API docs, and user guides updated.  
  - Release notes include new features, bug fixes, and breaking changes.

## Release Execution

- [ ] **Deployment Script** executed in target environment.  
- [ ] **Deployment Log** captured and stored.  
- [ ] **Deployment Status** recorded as `passed`/`failed`.  

## Post‑Release Verification

- [ ] **Health Checks** (API endpoints, DB connectivity) succeed.  
- [ ] **Smoke Tests** (critical user flows) pass.  
- [ ] **Monitoring** shows no spikes in error rate or latency.  

## Approval

- [ ] **Approver** signs off (digital signature or email confirmation).  
- [ ] Approval timestamp recorded.  

## Rollback Readiness

- [ ] **Rollback Procedure** documented and tested.  
- [ ] **Rollback Evidence** (if performed) attached.  

## Sign‑off

- **Release Manager**: _______________________   Date: __________  
- **Approver**: _____________________________   Date: __________  

*All items must be checked and evidence attached before the release can be marked as passed.*