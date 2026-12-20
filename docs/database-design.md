# Database Design

Normalized PostgreSQL via Prisma (`prisma/schema.prisma`, 40 models). UUID PKs, FKs with
cascade/set-null as appropriate, unique constraints (emails, role/permission codes, join pairs,
KB feedback), indexes on incident status/priority/assignee/reporter/createdAt/due dates, audit
action/time. Soft delete for incidents/users (`deletedAt`). Migrations: `db:migrate` (dev) /
`migrate deploy` (deploy) / `db:push` (first setup). Seed is idempotent upserts.

Full-text: the KB endpoint uses a PostgreSQL tsvector query; no generated column migration is
required (contains-search fallback).

## Conventions
- **Ids:** UUID v4 primary keys; natural-key uniques where they exist (`User.email`,
  `Team.name`, `Role.name`, `Permission.code`, join pairs like `TeamMember(teamId,userId)`).
- **Enums:** PostgreSQL enums for closed sets (`IncidentStatus`, `Priority`, `RiskStatus`,
  `ServiceRequestStatus`, `ChangeStatus`, …); Prisma rejects values outside them.
- **Timestamps:** `createdAt`/`updatedAt` on mutable rows; domain timestamps
  (`respondedAt`, `resolvedAt`, `closedAt`, `breachedAt`, `readAt`) drive SLA and retention.
- **Optimistic concurrency:** `version Int @default(1)` on Incident, ServiceRequest,
  ChangeRequest, Asset, Risk. Updates use `where {id, version}` + `version: {increment:1}`;
  a lost race is P2025 → HTTP 409.
- **JSON columns** only for open payloads: AI output/explanations, audit metadata,
  idempotency response snapshots, scorecard snapshots.
- **Secrets at rest:** refresh/reset tokens are SHA-256 hashes; MFA TOTP secrets are AES-256-GCM
  ciphertext; recovery codes are hashes. Plaintext never reaches the database.
- **Retention:** `docs/retention.md` lists which tables are swept and which are kept
  (`AuditLog` is never auto-deleted).

## Relationships (verified against the schema)
```mermaid
erDiagram
    USER ||--o{ USERROLE : has
    ROLE ||--o{ USERROLE : assigned
    ROLE ||--o{ ROLEPERMISSION : grants
    PERMISSION ||--o{ ROLEPERMISSION : granted
    USER ||--o| USERMFA : enables
    USERMFA ||--o{ RECOVERYCODE : has
    USER ||--o{ REFRESHTOKEN : owns
    USER ||--o{ PASSWORDRESETTOKEN : requests
    USER ||--o{ LOGINHISTORY : attempts
    USER ||--o{ TEAMMEMBER : joins
    TEAM ||--o{ TEAMMEMBER : includes
    TEAM ||--o{ INCIDENT : handles
    USER ||--o{ INCIDENT : reports
    USER ||--o{ INCIDENT : assigned
    INCIDENTCATEGORY ||--o{ INCIDENT : categorizes
    INCIDENTPRIORITY ||--o{ INCIDENT : ranks
    SLAPOLICY ||--o{ INCIDENT : governs
    PROBLEM ||--o{ INCIDENT : groups
    INCIDENT ||--o{ INCIDENTCOMMENT : has
    INCIDENT ||--o{ INCIDENTATTACHMENT : has
    INCIDENT ||--o{ INCIDENTHISTORY : tracked
    INCIDENT ||--o{ SLAEVENT : records
    SLAPOLICY ||--o{ SLAEVENT : evaluates
    INCIDENT ||--o{ AIPREDICTION : predicted
    USER ||--o{ AIPREDICTION : asks
    INCIDENT ||--o{ AIRECOMMENDATION : suggests
    KNOWLEDGEARTICLE ||--o{ AIRECOMMENDATION : grounds
    USER ||--o{ AICONVERSATION : chats
    INCIDENT ||--o{ AICONVERSATION : about
    SERVICECATALOGITEM ||--o{ SERVICEREQUEST : prefills
    TEAM ||--o{ SERVICECATALOGITEM : fulfills
    USER ||--o{ SERVICEREQUEST : requests
    USER ||--o{ SERVICEREQUEST : approves
    SERVICEREQUEST ||--o{ SERVICEREQUESTAPPROVAL : approvals
    CHANGEREQUEST ||--o{ CHANGEAPPROVAL : approvals
    USER ||--o{ KNOWLEDGEARTICLE : authors
    KNOWLEDGECATEGORY ||--o{ KNOWLEDGEARTICLE : groups
    KNOWLEDGEARTICLE ||--o{ KNOWLEDGEFEEDBACK : receives
    USER ||--o{ KNOWLEDGEFEEDBACK : votes
    USER ||--o{ ASSET : assigned
    TEAM ||--o{ ASSET : owns
    USER ||--o{ RISK : owns
    USER ||--o{ SERVICESCORECARD : scored
    TEAM ||--o{ SERVICESCORECARD : scored_for
    USER ||--o{ NOTIFICATION : receives
    USER ||--o| NOTIFICATIONPREFERENCE : configures
    USER ||--o{ AUDITLOG : acted_in
```

### Key entities
```mermaid
erDiagram
    USER {
        uuid id PK
        string email UK
        string passwordHash
        boolean isActive
        datetime deletedAt
    }
    INCIDENT {
        uuid id PK
        string title
        enum status
        enum priority
        uuid reporterId FK
        uuid assigneeId FK
        uuid teamId FK
        datetime resolutionDueAt
        int version
    }
    SERVICEREQUEST {
        uuid id PK
        enum status
        uuid requesterId FK
        uuid approverId FK
        uuid catalogItemId FK
        int version
    }
    ASSET {
        uuid id PK
        string serialNumber UK
        enum status
        uuid assignedUserId FK
        int version
    }
    RISK {
        uuid id PK
        int likelihood
        int impactScore
        int inherentScore
        enum riskLevel
        int version
    }
    AIPREDICTION {
        uuid id PK
        string type
        json output
        float confidence
        string provider
        enum status
    }
```

## Model inventory (40)
| Domain | Models |
|---|---|
| Identity & access | User, UserMfa, RecoveryCode, Role, Permission, UserRole, RolePermission, RefreshToken, PasswordResetToken, LoginHistory |
| Organization | Team, TeamMember |
| Incidents | Incident, IncidentCategory, IncidentPriority, IncidentComment, IncidentAttachment, IncidentHistory |
| SLA | SLAPolicy, SLAEvent, Holiday |
| Requests & changes | ServiceRequest, ServiceRequestApproval, ServiceCatalogItem, ChangeRequest, ChangeApproval, Problem |
| Knowledge | KnowledgeCategory, KnowledgeArticle, KnowledgeFeedback |
| AI | AIPrediction, AIRecommendation, AIConversation |
| Assets & risk | Asset, Risk |
| Platform | Notification, NotificationPreference, ServiceScorecard, AuditLog, IdempotencyKey |

## Migrations and operations
- History in `prisma/migrations/` (8 migrations; `migrate deploy` is the deploy path, never
  `migrate dev` against production).
- Rollback is forward-only: restore a backup (see `docs/deployment.md`) or rehearse reverse DDL
  with `scripts/rollback-drill.mjs` on a scratch database.
- Backup/restore: `node scripts/backup-db.mjs` + `pg_restore` (verified).
