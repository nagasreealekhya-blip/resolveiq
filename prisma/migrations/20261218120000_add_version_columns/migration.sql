-- Optimistic concurrency (10/10 Phase 2): version counters on the five
-- concurrently-edited aggregates. Existing rows backfill to 1 via DEFAULT.
ALTER TABLE "Incident" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "ServiceRequest" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "ChangeRequest" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Asset" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Risk" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
