# Architecture
Next.js (apps/web) → REST /api/v1 (NestJS, apps/api) → Prisma → PostgreSQL. Ollama optional via AiService abstraction. SLA scheduler in-process (60s tick). Notifications/audit written transactionally-ish alongside domain ops.
ER: see prisma/schema.prisma (User-Role-Permission many-many via join models; Incident→Category/Priority(enum)/Reporter/Assignee/Team/Problem/SLAPolicy; Incident→Comments/Attachments/History/AIPrediction/AIRecommendation; KB→Category/Feedback; Change→Approvals; ServiceRequest→Approvals).
Workflows: Incident OPEN→ASSIGNED→IN_PROGRESS→(PENDING)→RESOLVED→CLOSED, REOPENED loops; transitions enforced in TRANSITIONS map.
```mermaid
flowchart LR; Web[Next.js]-->API[NestJS API]; API-->DB[(PostgreSQL)]; API-->Ollama[Ollama optional]; API-->FS[storage/uploads]
```
