-- Unified ITSM timeline: explicit links from an incident to the records it
-- relates to (change, service request, asset, knowledge article). Nullable with
-- ON DELETE SET NULL so removing a target never deletes the incident or its history.
ALTER TABLE "Incident" ADD COLUMN "changeId" TEXT;
ALTER TABLE "Incident" ADD COLUMN "serviceRequestId" TEXT;
ALTER TABLE "Incident" ADD COLUMN "assetId" TEXT;
ALTER TABLE "Incident" ADD COLUMN "kbArticleId" TEXT;

CREATE INDEX "Incident_changeId_idx" ON "Incident"("changeId");
CREATE INDEX "Incident_serviceRequestId_idx" ON "Incident"("serviceRequestId");
CREATE INDEX "Incident_assetId_idx" ON "Incident"("assetId");
CREATE INDEX "Incident_kbArticleId_idx" ON "Incident"("kbArticleId");

ALTER TABLE "Incident" ADD CONSTRAINT "Incident_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "ChangeRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Incident" ADD CONSTRAINT "Incident_serviceRequestId_fkey" FOREIGN KEY ("serviceRequestId") REFERENCES "ServiceRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Incident" ADD CONSTRAINT "Incident_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Incident" ADD CONSTRAINT "Incident_kbArticleId_fkey" FOREIGN KEY ("kbArticleId") REFERENCES "KnowledgeArticle"("id") ON DELETE SET NULL ON UPDATE CASCADE;
