-- Perf indexes justified by EXPLAIN plans on a 100k-incident dataset (Phase 3):
-- SLA breaches list filters by type IN (...) ordered by createdAt DESC;
-- dashboard recent-activity scans IncidentHistory by createdAt DESC.
CREATE INDEX "SLAEvent_type_createdAt_idx" ON "SLAEvent"("type", "createdAt");
CREATE INDEX "IncidentHistory_createdAt_idx" ON "IncidentHistory"("createdAt");
