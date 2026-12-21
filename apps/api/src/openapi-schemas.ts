import type { OpenAPIObject } from "@nestjs/swagger";

/**
 * OpenAPI response contracts (10/10 API quality pass).
 *
 * Controllers are thin HTTP routers without Swagger response decorators, so the
 * response shapes are declared once here as reusable JSON-Schema components and
 * attached centrally by `applyResponseSchemas()` in `openapi.ts` (used by both
 * the live /api/docs document and `scripts/gen-openapi.mjs`).
 *
 * The mapping is explicit per operationId: a new route without a declared
 * response schema fails document generation and the openapi spec, and a mapping
 * for a removed route fails as stale. Every operation also gets the shared
 * `default` error response produced by AllExceptionsFilter.
 */
export type JsonSchema = Record<string, any>;
export type MediaSchema = { description?: string; mediaType?: string; schema: JsonSchema };
export type ResponseSpec = MediaSchema & {
  status?: string;
  extraResponses?: Record<string, MediaSchema>;
};

export const ref = (name: string): JsonSchema => ({ $ref: `#/components/schemas/${name}` });
const nullableRef = (name: string): JsonSchema => ({ allOf: [ref(name)], nullable: true });

const s = (extra: JsonSchema = {}): JsonSchema => ({ type: "string", ...extra });
const dt = (): JsonSchema => ({ type: "string", format: "date-time" });
const ndt = (): JsonSchema => ({ type: "string", format: "date-time", nullable: true });
const ns = (): JsonSchema => ({ type: "string", nullable: true });
const i = (extra: JsonSchema = {}): JsonSchema => ({ type: "integer", ...extra });
const ni = (): JsonSchema => ({ type: "integer", nullable: true });
const n = (): JsonSchema => ({ type: "number" });
const nn = (): JsonSchema => ({ type: "number", nullable: true });
const b = (): JsonSchema => ({ type: "boolean" });
const anyVal = (): JsonSchema => ({ nullable: true });
const arr = (items: JsonSchema, extra: JsonSchema = {}): JsonSchema => ({ type: "array", items, ...extra });
const obj = (properties: Record<string, JsonSchema>, required: string[] = [], extra: JsonSchema = {}): JsonSchema => ({
  type: "object", properties, ...(required.length ? { required } : {}), ...extra,
});
const enumStr = (values: string[]): JsonSchema => ({ type: "string", enum: values });
const intCount = (): JsonSchema => obj({ count: i() }, ["count"]);

const PRIORITY = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];
const INCIDENT_STATUS = ["OPEN", "ASSIGNED", "IN_PROGRESS", "PENDING", "RESOLVED", "CLOSED", "REOPENED"];
const SERVICE_REQUEST_STATUS = ["OPEN", "PENDING_APPROVAL", "APPROVED", "REJECTED", "IN_PROGRESS", "FULFILLED", "CLOSED", "CANCELLED"];
const ARTICLE_STATUS = ["DRAFT", "PUBLISHED", "ARCHIVED"];
const PROBLEM_STATUS = ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"];
const CHANGE_STATUS = ["DRAFT", "PENDING_APPROVAL", "APPROVED", "REJECTED", "SCHEDULED", "IN_PROGRESS", "COMPLETED", "FAILED", "CANCELLED"];
const CHANGE_RISK = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
const APPROVAL_STATUS = ["PENDING", "APPROVED", "REJECTED"];
const AI_PREDICTION_STATUS = ["PENDING", "ACCEPTED", "REJECTED"];
const SLA_EVENT_TYPE = ["RESPONSE_DUE", "RESOLUTION_DUE", "RESPONSE_BREACH", "RESOLUTION_BREACH", "WARNING"];
const WORKFLOW_RUN_STATUS = ["RUNNING", "SUCCEEDED", "FAILED", "DEAD_LETTER", "SKIPPED"];

const userRef = obj({
  id: s(), firstName: s(), lastName: s(), email: s(),
}, ["id", "firstName", "lastName"]);
const userProfile = obj({
  id: s(), email: s(), firstName: s(), lastName: s(),
  phone: ns(), avatarUrl: ns(), isActive: b(), lastLoginAt: ndt(), deletedAt: ndt(), createdAt: dt(), updatedAt: dt(),
  roles: arr(s()), permissions: arr(s()),
}, ["id", "email", "firstName", "lastName", "roles", "permissions"]);

const incident: JsonSchema = obj({
  id: s(), title: s(), description: s(),
  categoryId: ns(), priority: enumStr(PRIORITY), status: enumStr(INCIDENT_STATUS),
  urgency: enumStr(PRIORITY), impact: enumStr(PRIORITY),
  reporterId: s(), assigneeId: ns(), teamId: ns(), problemId: ns(), changeId: ns(), serviceRequestId: ns(),
  assetId: ns(), kbArticleId: ns(), slaPolicyId: ns(),
  responseDueAt: ndt(), resolutionDueAt: ndt(), respondedAt: ndt(), resolvedAt: ndt(), closedAt: ndt(),
  reopenedCount: i(), version: i(), source: s(), deletedAt: ndt(), createdAt: dt(), updatedAt: dt(),
  category: nullableRef("IncidentCategory"), reporter: ref("UserRef"), assignee: nullableRef("UserRef"),
  team: nullableRef("Team"), problem: nullableRef("Problem"), slaPolicy: nullableRef("SLAPolicy"),
  change: nullableRef("ChangeRequest"), serviceRequest: nullableRef("ServiceRequest"),
  asset: nullableRef("Asset"), kbArticle: nullableRef("KnowledgeArticle"),
  comments: arr(ref("IncidentComment")), attachments: arr(ref("IncidentAttachment")),
  history: arr(ref("IncidentHistory")), aiPredictions: arr(ref("AIPrediction")),
  _count: obj({ comments: i(), attachments: i() }, ["comments", "attachments"]),
}, ["id", "title", "description", "priority", "status", "urgency", "impact", "reporterId", "reopenedCount", "version", "source", "createdAt", "updatedAt"]);

const slPolicy = obj({
  id: s(), name: s(), description: ns(), priority: { type: "string", enum: PRIORITY, nullable: true }, categoryId: ns(),
  responseMinutes: i(), resolutionMinutes: i(), businessHoursOnly: b(), timezone: s(), isActive: b(),
  createdAt: dt(), updatedAt: dt(), category: nullableRef("IncidentCategory"),
}, ["id", "name", "responseMinutes", "resolutionMinutes", "businessHoursOnly", "timezone", "isActive", "createdAt", "updatedAt"]);

const problem: JsonSchema = obj({
  id: s(), title: s(), description: s(), rootCause: ns(), workaround: ns(), permanentSolution: ns(),
  status: enumStr(PROBLEM_STATUS), isKnownError: b(), ownerId: ns(), createdAt: dt(), updatedAt: dt(),
  owner: nullableRef("UserRef"), incidents: arr(ref("Incident")), _count: obj({ incidents: i() }, ["incidents"]),
}, ["id", "title", "description", "status", "isKnownError", "createdAt", "updatedAt"]);

const asset: JsonSchema = obj({
  id: s(), name: s(), type: s(), status: s(), serialNumber: ns(), description: ns(), location: ns(),
  assignedUserId: ns(), teamId: ns(), purchaseDate: ndt(), warrantyUntil: ndt(), notes: ns(),
  version: i(), createdAt: dt(), updatedAt: dt(),
  assignedUser: nullableRef("UserRef"), team: nullableRef("TeamBrief"),
}, ["id", "name", "type", "status", "version", "createdAt", "updatedAt"]);

const teamBrief = obj({ id: s(), name: s() }, ["id", "name"]);
const team = obj({
  id: s(), name: s(), description: ns(), managerId: ns(), createdAt: dt(), updatedAt: dt(),
  manager: nullableRef("UserRef"),
  members: arr(obj({ id: s(), userId: s(), roleInTeam: s(), user: ref("UserRef") }, ["id", "userId", "roleInTeam"])),
  _count: obj({ incidents: i() }, ["incidents"]),
}, ["id", "name", "createdAt", "updatedAt"]);

const role = obj({
  id: s(), name: s(), description: ns(), createdAt: dt(), updatedAt: dt(),
  permissions: arr(obj({ permission: ref("Permission") }, ["permission"])),
  _count: obj({ userRoles: i() }, ["userRoles"]),
}, ["id", "name", "createdAt", "updatedAt"]);

const permission = obj({
  id: s(), code: s(), description: ns(), resource: ns(), createdAt: dt(), updatedAt: dt(),
}, ["id", "code", "createdAt", "updatedAt"]);

const knowledgeCategory = obj({
  id: s(), name: s(), description: ns(), createdAt: dt(), updatedAt: dt(),
  _count: obj({ articles: i() }, ["articles"]),
}, ["id", "name", "createdAt", "updatedAt"]);

const knowledgeArticle: JsonSchema = obj({
  id: s(), title: s(), body: s(), summary: ns(), categoryId: ns(), authorId: s(),
  status: enumStr(ARTICLE_STATUS), tags: arr(s()), views: i(), helpfulCount: i(), unhelpfulCount: i(),
  publishedAt: ndt(), createdAt: dt(), updatedAt: dt(),
  category: nullableRef("KnowledgeCategory"), author: ref("UserRef"),
  related: arr(ref("KnowledgeArticle")),
}, ["id", "title"]);

const aiPrediction: JsonSchema = obj({
  id: s(), incidentId: ns(), userId: ns(), type: s(), inputText: ns(), output: anyVal(),
  confidence: nn(), explanation: ns(), model: ns(), provider: s(), status: enumStr(AI_PREDICTION_STATUS),
  createdAt: dt(), incident: nullableRef("Incident"),
}, ["id", "type", "provider", "status", "createdAt"]);

const aiRecommendation: JsonSchema = obj({
  id: s(), incidentId: ns(), articleId: ns(), type: s(), title: s(), body: s(), rank: i(),
  score: nn(), createdAt: dt(),
}, ["id", "type", "title", "body", "rank", "createdAt"]);

const incidentComment = obj({
  id: s(), incidentId: s(), authorId: s(), body: s(), isInternal: b(), createdAt: dt(), updatedAt: dt(),
  author: ref("UserRef"),
}, ["id", "incidentId", "authorId", "body", "isInternal", "createdAt", "updatedAt"]);
const incidentAttachment = obj({
  id: s(), incidentId: s(), uploadedById: s(), fileName: s(), storedName: s(), mimeType: s(),
  sizeBytes: i(), createdAt: dt(),
}, ["id", "incidentId", "uploadedById", "fileName", "storedName", "mimeType", "sizeBytes", "createdAt"]);
const incidentHistory = obj({
  id: s(), incidentId: s(), actorId: ns(), action: s(), field: ns(), oldValue: ns(), newValue: ns(),
  metadata: anyVal(), createdAt: dt(), actor: nullableRef("UserRef"),
}, ["id", "incidentId", "action", "createdAt"]);
const incidentTimeline = obj({
  incidentId: s(), title: s(), status: enumStr(INCIDENT_STATUS),
  links: obj({
    problem: obj({ id: s(), title: s(), status: s() }, ["id", "title", "status"]),
    change: obj({ id: s(), title: s(), status: s() }, ["id", "title", "status"]),
    serviceRequest: obj({ id: s(), title: s(), status: s() }, ["id", "title", "status"]),
    asset: obj({ id: s(), name: s(), status: s() }, ["id", "name", "status"]),
    kbArticle: obj({ id: s(), title: s(), status: s() }, ["id", "title", "status"]),
  }),
  events: arr(obj({ type: s(), at: dt(), summary: s(), actor: s() }, ["type", "at", "summary"])),
}, ["incidentId", "title", "status", "links", "events"]);

const serviceRequestApproval = obj({
  id: s(), serviceRequestId: s(), approverId: s(), status: enumStr(APPROVAL_STATUS), comment: ns(),
  sequence: i(), decidedAt: ndt(), createdAt: dt(), approver: ref("UserRef"),
}, ["id", "serviceRequestId", "approverId", "status", "sequence", "createdAt"]);
const serviceRequest = obj({
  id: s(), title: s(), description: s(), category: s(), status: enumStr(SERVICE_REQUEST_STATUS),
  priority: enumStr(PRIORITY), requesterId: s(), approverId: ns(), assigneeId: ns(), teamId: ns(),
  fulfillmentNotes: ns(), fulfilledAt: ndt(), dueAt: ndt(), version: i(), catalogItemId: ns(),
  createdAt: dt(), updatedAt: dt(),
  requester: ref("UserRef"), approver: nullableRef("UserRef"), assignee: nullableRef("UserRef"),
  team: nullableRef("Team"), catalogItem: nullableRef("ServiceCatalogItemRef"),
  approvals: arr(ref("ServiceRequestApproval")),
}, ["id", "title", "description", "category", "status", "priority", "requesterId", "version", "createdAt", "updatedAt"]);

const changeApproval = obj({
  id: s(), changeId: s(), approverId: s(), status: enumStr(APPROVAL_STATUS), comment: ns(),
  decidedAt: ndt(), createdAt: dt(), approver: ref("UserRef"),
}, ["id", "changeId", "approverId", "status", "createdAt"]);
const changeRequest: JsonSchema = obj({
  id: s(), title: s(), description: s(), category: s(), risk: enumStr(CHANGE_RISK), status: enumStr(CHANGE_STATUS),
  justification: ns(), implementationPlan: ns(), rollbackPlan: ns(), plannedStart: ndt(), plannedEnd: ndt(),
  version: i(), requesterId: s(), createdAt: dt(), updatedAt: dt(),
  requester: ref("UserRef"), approvals: arr(ref("ChangeApproval")),
}, ["id", "title", "description", "category", "risk", "status", "requesterId", "version", "createdAt", "updatedAt"]);

const serviceCatalogItem = obj({
  id: s(), name: s(), description: ns(), category: s(), defaultPriority: enumStr(PRIORITY),
  requiresApproval: b(), fulfillmentTeamId: ns(), estimatedDays: ni(), eligibility: ns(), isActive: b(),
  createdAt: dt(), updatedAt: dt(), fulfillmentTeam: nullableRef("TeamBrief"),
  _count: obj({ requests: i() }, ["requests"]),
}, ["id", "name", "category", "defaultPriority", "requiresApproval", "isActive", "createdAt", "updatedAt"]);

const notification = obj({
  id: s(), userId: s(), type: s(), title: s(), body: ns(), link: ns(), data: anyVal(),
  readAt: ndt(), isRead: b(), createdAt: dt(),
}, ["id", "userId", "type", "title", "isRead", "createdAt"]);
const notificationPreference = obj({
  id: s(), userId: s(), inApp: b(), email: b(), preferences: anyVal(), updatedAt: dt(),
}, ["userId", "inApp", "email"]);

const auditLog = obj({
  id: s(), actorId: ns(), action: s(), resource: s(), resourceId: ns(), metadata: anyVal(),
  ipAddress: ns(), userAgent: ns(), createdAt: dt(), actor: nullableRef("UserRef"),
}, ["id", "action", "resource", "createdAt"]);

const risk = obj({
  id: s(), title: s(), description: ns(), category: s(), likelihood: i(), impactScore: i(),
  inherentScore: i(), riskLevel: s(), residualLikelihood: ni(), residualImpactScore: ni(),
  residualScore: ni(), residualRiskLevel: ns(), mitigationPlan: ns(), contingencyPlan: ns(),
  ownerId: ns(), status: s(), version: i(), reviewDate: ndt(), createdAt: dt(), updatedAt: dt(),
  owner: nullableRef("UserRef"),
}, ["id", "title", "category", "likelihood", "impactScore", "inherentScore", "riskLevel", "status", "version", "createdAt", "updatedAt"]);

const workflowRule = obj({
  id: s(), name: s(), description: ns(), trigger: s(), conditions: anyVal(), actions: anyVal(),
  enabled: b(), version: i(), createdById: ns(), createdAt: dt(), updatedAt: dt(),
  createdBy: nullableRef("UserRef"), _count: obj({ runs: i() }, ["runs"]),
}, ["id", "name", "trigger", "actions", "enabled", "version", "createdAt", "updatedAt"]);
const workflowRun = obj({
  id: s(), ruleId: s(), trigger: s(), entityType: ns(), entityId: ns(), status: enumStr(WORKFLOW_RUN_STATUS),
  attempts: i(), depth: i(), idempotencyKey: s(), context: anyVal(), log: anyVal(), error: ns(),
  startedAt: ndt(), finishedAt: ndt(), createdAt: dt(),
  rule: obj({ id: s(), name: s(), trigger: s() }, ["id", "name", "trigger"]),
}, ["id", "ruleId", "trigger", "status", "attempts", "depth", "idempotencyKey", "createdAt"]);

const serviceScorecard = obj({
  id: s(), userId: ns(), teamId: ns(), periodStart: dt(), periodEnd: dt(), ticketsResolved: i(),
  avgResponseMinutes: nn(), avgResolutionMinutes: nn(), slaCompliance: nn(), reopenedRate: nn(),
  workload: i(), snapshot: anyVal(), createdAt: dt(), user: nullableRef("UserRef"), team: nullableRef("Team"),
}, ["id", "periodStart", "periodEnd", "ticketsResolved", "workload", "createdAt"]);

const scorecardCard = obj({
  userId: s(), name: s(), email: s(), ticketsResolved: i(), total: i(), avgResponseMinutes: n(),
  avgResolutionMinutes: n(), slaCompliance: n(), reopenedRate: n(), workload: i(), note: s(),
}, ["userId", "name", "email", "ticketsResolved", "total", "slaCompliance", "reopenedRate", "workload", "note"]);

const analyticsOverview = obj({
  total: i(), open: i(), critical: i(), resolved: i(), resolvedPlusClosed: i(), overdue: i(),
  slaCompliance: n(), avgResponseMinutes: nn(), avgResolutionMinutes: nn(),
  byPriority: arr({ type: "object" }), byStatus: arr({ type: "object" }), byCategory: arr({ type: "object" }),
  trend: arr(obj({ date: s(), count: i() }, ["date", "count"])),
  agentWorkload: arr(obj({ agent: s(), agentId: s(), assigned: i(), resolved: i() }, ["agent", "agentId", "assigned", "resolved"])),
  teamWorkload: arr({ type: "object" }),
  recentActivity: arr({ type: "object" }),
  definitions: obj({ slaCompliance: s(), avgResponse: s(), avgResolution: s() }, ["slaCompliance", "avgResponse", "avgResolution"], { additionalProperties: { type: "string" } }),
}, ["total", "open", "critical", "resolved", "resolvedPlusClosed", "overdue", "slaCompliance", "avgResponseMinutes", "avgResolutionMinutes", "byPriority", "byStatus", "byCategory", "trend", "agentWorkload", "teamWorkload", "recentActivity", "definitions"]);

const classification = obj({
  category: s(), priority: enumStr(PRIORITY), urgency: enumStr(PRIORITY), impact: enumStr(PRIORITY),
  confidence: n(), explanation: s(),
}, ["category", "priority", "urgency", "impact", "confidence", "explanation"]);

const aiEvaluationMetrics = obj({
  accuracy: nn(), precision: nn(), recall: nn(), f1: nn(), total: i(), correct: i(),
}, []);
const aiEvaluation = obj({
  dataset: obj({ cases: i(), dev: i(), test: i(), split: s() }, ["cases", "dev", "test", "split"]),
  method: s(), overall: ref("AiEvaluationMetrics"), dev: ref("AiEvaluationMetrics"), test: ref("AiEvaluationMetrics"),
}, ["dataset", "method", "overall", "dev", "test"]);

const baseSchemas: Record<string, JsonSchema> = {
  ErrorResponse: obj({
    statusCode: i(), message: s(), timestamp: dt(), requestId: ns(), path: s(),
  }, ["statusCode", "message", "timestamp", "requestId", "path"], { additionalProperties: false }),
  PageMeta: obj({
    total: i({ minimum: 0 }), page: i({ minimum: 1 }), limit: i({ minimum: 1 }), totalPages: i({ minimum: 0 }),
  }, ["total", "page", "limit", "totalPages"], { additionalProperties: false }),
  SuccessResponse: obj({ success: b() }, ["success"], { additionalProperties: false }),
  CountResponse: intCount(),
  UnreadCountResponse: obj({ unread: i() }, ["unread"], { additionalProperties: false }),
  UserRef: userRef,
  UserProfile: userProfile,
  ProfileResponse: obj({
    id: s(), email: s(), firstName: s(), lastName: s(), phone: ns(), avatarUrl: ns(), isActive: b(),
    lastLoginAt: ndt(), createdAt: dt(), updatedAt: dt(), roles: arr(s()),
  }, ["id", "email", "firstName", "lastName", "roles"]),
  User: obj({
    id: s(), email: s(), firstName: s(), lastName: s(), phone: ns(), isActive: b(),
    lastLoginAt: ndt(), createdAt: dt(), updatedAt: dt(), userRoles: arr({ type: "object" }),
    teamMembers: arr({ type: "object" }),
  }, ["id", "email", "firstName", "lastName", "isActive", "createdAt", "updatedAt"]),
  Role: role,
  Permission: permission,
  TeamBrief: teamBrief,
  Team: team,
  TeamMember: obj({ id: s(), teamId: s(), userId: s(), roleInTeam: s(), createdAt: dt() }, ["id", "teamId", "userId", "roleInTeam", "createdAt"]),
  TeamWorkload: obj({
    byStatus: arr(obj({ status: s(), _count: i() }, ["status", "_count"])),
    agents: arr(obj({ userId: s(), name: s(), assigned: i(), resolved: i() }, ["userId", "name", "assigned", "resolved"])),
  }, ["byStatus", "agents"]),
  IncidentCategory: obj({ id: s(), name: s(), description: ns(), color: ns(), createdAt: dt(), updatedAt: dt() }, ["id", "name", "createdAt", "updatedAt"]),
  IncidentPriority: obj({ id: s(), name: s(), level: i(), responseMinutes: ni(), resolutionMinutes: ni(), createdAt: dt(), updatedAt: dt() }, ["id", "name", "level", "createdAt", "updatedAt"]),
  Incident: incident,
  IncidentDetail: { allOf: [ref("Incident"), obj({ history: arr(ref("IncidentHistory")), aiPredictions: arr(ref("AIPrediction")) }, ["history", "aiPredictions"])] },
  IncidentComment: incidentComment,
  IncidentAttachment: incidentAttachment,
  IncidentHistory: incidentHistory,
  IncidentTimeline: incidentTimeline,
  SLAPolicy: slPolicy,
  SLAEvent: obj({
    id: s(), incidentId: s(), policyId: ns(), type: enumStr(SLA_EVENT_TYPE), dueAt: ndt(), breachedAt: ndt(),
    createdAt: dt(), policy: nullableRef("SLAPolicy"), incident: ref("Incident"),
  }, ["id", "incidentId", "type", "createdAt"]),
  SlaCompliance: obj({ resolvedWithDeadline: i(), withinDeadline: i(), compliance: n() }, ["resolvedWithDeadline", "withinDeadline", "compliance"]),
  Holiday: obj({ id: s(), date: dt(), name: s(), region: s(), createdAt: dt() }, ["id", "date", "name", "region", "createdAt"]),
  KnowledgeCategory: knowledgeCategory,
  KnowledgeArticle: knowledgeArticle,
  KnowledgeArticleDetail: { allOf: [ref("KnowledgeArticle"), obj({ related: arr(ref("KnowledgeArticle")) }, ["related"])] },
  ServiceCatalogItemRef: obj({ id: s(), name: s() }, ["id", "name"]),
  ServiceCatalogItem: serviceCatalogItem,
  ServiceRequestApproval: serviceRequestApproval,
  ServiceRequest: serviceRequest,
  Problem: problem,
  ChangeApproval: changeApproval,
  ChangeRequest: changeRequest,
  Notification: notification,
  NotificationPreference: notificationPreference,
  AuditLog: auditLog,
  Risk: risk,
  Asset: asset,
  WorkflowRule: workflowRule,
  WorkflowRun: workflowRun,
  AIPrediction: aiPrediction,
  AIRecommendation: aiRecommendation,
  ServiceScorecard: serviceScorecard,
  HealthResponse: obj({ status: s(), database: enumStr(["up", "down"]), timestamp: dt(), uptime: n() }, ["status", "database", "timestamp", "uptime"]),
  LivenessResponse: obj({ status: s(), uptime: n() }, ["status", "uptime"]),
  ReadinessResponse: obj({ status: enumStr(["ready", "not-ready"]), database: enumStr(["up", "down"]), timestamp: dt() }, ["status", "database", "timestamp"]),
  AuthSessionResponse: obj({ user: ref("UserProfile") }, ["user"]),
  MfaChallengeResponse: obj({ mfaRequired: b(), challengeToken: s() }, ["mfaRequired", "challengeToken"]),
  LoginResponse: { oneOf: [ref("AuthSessionResponse"), ref("MfaChallengeResponse")] },
  MfaStatusResponse: obj({ enabled: b() }, ["enabled"]),
  MfaEnrollResponse: obj({ otpauthUri: s() }, ["otpauthUri"]),
  RecoveryCodesResponse: obj({ recoveryCodes: arr(s()) }, ["recoveryCodes"]),
  StepUpResponse: obj({ stepUpToken: s(), expiresIn: i() }, ["stepUpToken", "expiresIn"]),
  ForgotPasswordResponse: obj({ success: b(), resetToken: s(), resetLink: s(), message: s() }, ["success"]),
  KbFeedbackResponse: obj({ success: b(), duplicate: b() }, ["success"]),
  AuthSession: obj({ id: s(), createdAt: dt(), expiresAt: dt(), device: ns() }, ["id", "createdAt", "expiresAt"]),
  AiClassification: classification,
  AiClassificationResponse: obj({
    id: s(), incidentId: ns(), userId: ns(), type: s(), inputText: ns(), output: anyVal(),
    confidence: nn(), explanation: ns(), model: ns(), provider: s(), status: enumStr(AI_PREDICTION_STATUS),
    createdAt: dt(), suggestion: ref("AiClassification"), aiGenerated: b(), source: s(),
  }, ["id", "type", "provider", "suggestion", "aiGenerated", "source"]),
  AiRecommendationsResponse: obj({
    steps: arr(s()), rootCauseSuggestions: arr(s()), escalationRecommended: b(),
    knowledgeArticles: arr({ allOf: [ref("KnowledgeArticle"), obj({ matchedTerms: arr(s()) }, ["matchedTerms"])] }),
    groundedInKnowledgeBase: b(), saved: arr(ref("AIRecommendation")), aiGenerated: b(), source: s(), disclaimer: s(),
  }, ["steps", "rootCauseSuggestions", "escalationRecommended", "knowledgeArticles", "groundedInKnowledgeBase", "saved", "aiGenerated", "source", "disclaimer"]),
  AiSummaryResponse: obj({ summary: s(), aiGenerated: b(), source: s() }, ["summary", "aiGenerated", "source"]),
  AiChatResponse: obj({ reply: s(), aiGenerated: b(), source: s() }, ["reply", "aiGenerated", "source"]),
  SimilarIncident: obj({ id: s(), title: s(), status: enumStr(INCIDENT_STATUS), priority: enumStr(PRIORITY), score: n() }, ["id", "title", "status", "priority", "score"]),
  AiRouteResponse: obj({
    category: s(), suggestedTeam: nullableRef("TeamBrief"),
    suggestedAgent: { ...obj({ id: s(), name: s(), openAssigned: i() }, ["id", "name", "openAssigned"]), nullable: true },
    reason: s(), aiGenerated: b(), source: s(),
  }, ["category", "suggestedTeam", "suggestedAgent", "reason", "aiGenerated", "source"]),
  AiEvaluationMetrics: aiEvaluationMetrics,
  AiEvaluationResponse: aiEvaluation,
  AiTrendsResponse: obj({
    last30Days: i(), previous30Days: i(), change: nn(), byCategory: arr(obj({ categoryId: ns(), _count: { oneOf: [i(), obj({ _all: i() })] } }, [])),
    summary: s(), aiGenerated: b(), source: s(),
  }, ["last30Days", "previous30Days", "change", "byCategory", "summary", "aiGenerated", "source"]),
  AiRiskResponse: obj({
    method: s(), disclaimer: s(),
    incidents: arr(obj({
      id: s(), title: s(), priority: enumStr(PRIORITY), status: enumStr(INCIDENT_STATUS), createdAt: dt(),
      resolutionDueAt: ndt(), reopenedCount: i(), assigneeId: ns(), score: i(), reasons: arr(s()),
      level: enumStr(["CRITICAL", "HIGH", "MEDIUM", "LOW"]),
    }, ["id", "title", "priority", "status", "createdAt", "reopenedCount", "score", "reasons", "level"])),
  }, ["method", "disclaimer", "incidents"]),
  AiHealthResponse: obj({ ollama: b(), model: s(), fallback: s() }, ["ollama", "model"]),
  AnalyticsOverview: analyticsOverview,
  ScorecardCard: scorecardCard,
  AnalyticsScorecards: obj({
    cards: arr(ref("ScorecardCard")), saved: arr(ref("ServiceScorecard")),
    period: obj({ from: dt(), to: dt() }, ["from", "to"]),
  }, ["cards", "saved", "period"]),
  InfrastructureStatus: obj({
    database: enumStr(["up", "down"]), ollama: enumStr(["up", "down"]), ollamaModels: ns(),
    aiFallback: s(), uptimeSeconds: i(), memoryMb: i(), timestamp: dt(),
    counts: obj({
      users: i(), openIncidents: i(), criticalOpen: i(), overdueIncidents: i(),
      assets: i(), openHighRisks: i(), warrantiesExpiring30d: i(),
    }, ["users", "openIncidents", "criticalOpen", "overdueIncidents", "assets", "openHighRisks", "warrantiesExpiring30d"]),
  }, ["database", "ollama", "ollamaModels", "aiFallback", "uptimeSeconds", "memoryMb", "timestamp", "counts"]),
};

/** Paginated `{data, meta}` envelope for each list endpoint (10/10 contract). */
const listDefinitions: Record<string, { item: string; extraProperties?: Record<string, JsonSchema>; extraRequired?: string[] }> = {
  UserList: { item: "User" },
  RoleList: { item: "Role" },
  PermissionList: { item: "Permission" },
  TeamList: { item: "Team" },
  IncidentCategoryList: { item: "IncidentCategory" },
  IncidentPriorityList: { item: "IncidentPriority" },
  IncidentList: { item: "Incident" },
  IncidentHistoryList: { item: "IncidentHistory" },
  AuthSessionList: { item: "AuthSession" },
  WorkflowRuleList: { item: "WorkflowRule" },
  WorkflowRunList: { item: "WorkflowRun" },
  ServiceRequestList: { item: "ServiceRequest" },
  SLAPolicyList: { item: "SLAPolicy" },
  SLAEventList: { item: "SLAEvent" },
  HolidayList: { item: "Holiday" },
  KnowledgeArticleList: { item: "KnowledgeArticle" },
  KnowledgeCategoryList: { item: "KnowledgeCategory" },
  ServiceCatalogItemList: { item: "ServiceCatalogItem" },
  SimilarIncidentList: { item: "SimilarIncident" },
  AIPredictionList: { item: "AIPrediction" },
  ProblemList: { item: "Problem" },
  ChangeRequestList: { item: "ChangeRequest" },
  NotificationList: { item: "Notification", extraProperties: { unread: i() }, extraRequired: ["unread"] },
  AuditLogList: { item: "AuditLog" },
  RiskList: { item: "Risk" },
  AssetList: { item: "Asset" },
};

export const COMPONENT_SCHEMAS: Record<string, JsonSchema> = (() => {
  const schemas: Record<string, JsonSchema> = { ...baseSchemas };
  for (const [name, def] of Object.entries(listDefinitions)) {
    schemas[name] = obj({
      data: arr(ref(def.item)),
      meta: ref("PageMeta"),
      ...(def.extraProperties || {}),
    }, ["data", "meta", ...(def.extraRequired || [])]);
  }
  return schemas;
})();

const json = (schema: JsonSchema, description?: string): ResponseSpec => ({ mediaType: "application/json", schema, description });
const list = (name: string): ResponseSpec => json(ref(name));
const ok = (name: string, description?: string): ResponseSpec => json(ref(name), description);
const text = (mediaType: string, schema: JsonSchema, description?: string): ResponseSpec => ({ mediaType, schema, description });

const READINESS_SERVICE_UNAVAILABLE: MediaSchema = { mediaType: "application/json", schema: ref("ReadinessResponse"), description: "Database dependency unavailable" };

export const RESPONSE_SCHEMAS: Record<string, ResponseSpec> = {
  // Health & metrics
  HealthController_health: ok("HealthResponse", "Aggregate health (database status reported, always 200)"),
  HealthController_live: ok("LivenessResponse", "Process liveness"),
  HealthController_ready: { ...ok("ReadinessResponse", "Dependency readiness"), extraResponses: { "503": READINESS_SERVICE_UNAVAILABLE } },
  HealthController_scrape: text("text/plain", s(), "Prometheus text exposition format 0.0.4"),

  // Authentication
  AuthController_register: ok("AuthSessionResponse"),
  AuthController_login: ok("LoginResponse", "Session user or an MFA challenge"),
  AuthController_refresh: ok("AuthSessionResponse"),
  AuthController_verifyMfa: ok("AuthSessionResponse"),
  AuthController_logout: ok("SuccessResponse"),
  AuthController_forgot: ok("ForgotPasswordResponse"),
  AuthController_reset: ok("SuccessResponse"),
  AuthController_me: ok("UserProfile"),
  AuthController_profile: ok("ProfileResponse"),
  AuthController_changePw: ok("SuccessResponse"),
  AuthController_sessions: list("AuthSessionList"),
  AuthController_revokeAll: ok("SuccessResponse"),

  // MFA
  MfaController_status: ok("MfaStatusResponse"),
  MfaController_enroll: ok("MfaEnrollResponse"),
  MfaController_activate: ok("RecoveryCodesResponse"),
  MfaController_disable: ok("SuccessResponse"),
  MfaController_regenerate: ok("RecoveryCodesResponse"),
  MfaController_stepUp: ok("StepUpResponse"),

  // Users, roles, permissions, teams
  UsersController_list: list("UserList"),
  UsersController_create: ok("User"),
  UsersController_get: ok("User"),
  UsersController_update: ok("User"),
  UsersController_remove: ok("SuccessResponse"),
  UsersController_resetMfa: ok("SuccessResponse"),
  RolesController_list: list("RoleList"),
  RolesController_create: ok("Role"),
  RolesController_setPerms: ok("CountResponse"),
  RolesController_remove: ok("SuccessResponse"),
  PermsController_list: list("PermissionList"),
  PermsController_create: ok("Permission"),
  TeamsController_list: list("TeamList"),
  TeamsController_create: ok("Team"),
  TeamsController_workload: ok("TeamWorkload"),
  TeamsController_update: ok("Team"),
  TeamsController_remove: ok("SuccessResponse"),
  TeamsController_addMember: ok("TeamMember"),
  TeamsController_removeMember: ok("SuccessResponse"),

  // Incidents
  IncidentsController_list: list("IncidentList"),
  IncidentsController_create: ok("Incident"),
  IncidentsController_related: list("IncidentList"),
  IncidentsController_get: ok("IncidentDetail"),
  IncidentsController_update: ok("Incident"),
  IncidentsController_remove: ok("SuccessResponse"),
  IncidentsController_assign: ok("Incident"),
  IncidentsController_setStatus: ok("Incident"),
  IncidentsController_escalate: ok("Incident"),
  IncidentsController_comment: ok("IncidentComment"),
  IncidentsController_getHistory: list("IncidentHistoryList"),
  IncidentsController_timeline: ok("IncidentTimeline"),
  IncidentsController_upload: ok("IncidentAttachment"),
  IncidentsController_download: text("*/*", { type: "string", format: "binary" }, "Attachment bytes (stored MIME type)"),

  // Categories, priorities, workflows
  CategoriesController_list: list("IncidentCategoryList"),
  CategoriesController_create: ok("IncidentCategory"),
  CategoriesController_update: ok("IncidentCategory"),
  CategoriesController_remove: ok("SuccessResponse"),
  PrioritiesController_list: list("IncidentPriorityList"),
  PrioritiesController_create: ok("IncidentPriority"),
  PrioritiesController_update: ok("IncidentPriority"),
  PrioritiesController_remove: ok("SuccessResponse"),
  WorkflowsController_list: list("WorkflowRuleList"),
  WorkflowsController_runs: list("WorkflowRunList"),
  WorkflowsController_get: ok("WorkflowRule"),
  WorkflowsController_create: ok("WorkflowRule"),
  WorkflowsController_update: ok("WorkflowRule"),
  WorkflowsController_remove: ok("SuccessResponse"),

  // Service requests, SLA, knowledge base, catalog
  SrController_list: list("ServiceRequestList"),
  SrController_create: ok("ServiceRequest"),
  SrController_get: ok("ServiceRequest"),
  SrController_update: ok("ServiceRequest"),
  SrController_remove: ok("SuccessResponse"),
  SrController_approve: ok("ServiceRequest"),
  SlaController_policies: list("SLAPolicyList"),
  SlaController_createPolicy: ok("SLAPolicy"),
  SlaController_updatePolicy: ok("SLAPolicy"),
  SlaController_deletePolicy: ok("SuccessResponse"),
  SlaController_breaches: list("SLAEventList"),
  SlaController_compliance: ok("SlaCompliance"),
  SlaController_holidays: list("HolidayList"),
  SlaController_createHoliday: ok("Holiday"),
  SlaController_updateHoliday: ok("Holiday"),
  SlaController_deleteHoliday: ok("SuccessResponse"),
  SlaController_recalc: ok("Incident"),
  KbController_list: list("KnowledgeArticleList"),
  KbController_fulltext: list("KnowledgeArticleList"),
  KbController_cats: list("KnowledgeCategoryList"),
  KbController_createCat: ok("KnowledgeCategory"),
  KbController_get: ok("KnowledgeArticleDetail"),
  KbController_create: ok("KnowledgeArticle"),
  KbController_update: ok("KnowledgeArticle"),
  KbController_feedback: ok("KbFeedbackResponse"),
  KbController_remove: ok("SuccessResponse"),
  ServiceCatalogController_list: list("ServiceCatalogItemList"),
  ServiceCatalogController_get: ok("ServiceCatalogItem"),
  ServiceCatalogController_create: ok("ServiceCatalogItem"),
  ServiceCatalogController_update: ok("ServiceCatalogItem"),
  ServiceCatalogController_remove: ok("SuccessResponse"),

  // AI
  AiController_classify: ok("AiClassificationResponse"),
  AiController_recs: ok("AiRecommendationsResponse"),
  AiController_summarize: ok("AiSummaryResponse"),
  AiController_chat: ok("AiChatResponse"),
  AiController_similar: list("SimilarIncidentList"),
  AiController_route: ok("AiRouteResponse"),
  AiController_evaluation: ok("AiEvaluationResponse"),
  AiController_trends: ok("AiTrendsResponse"),
  AiController_preds: list("AIPredictionList"),
  AiController_feedback: ok("AIPrediction"),
  AiController_risk: ok("AiRiskResponse"),
  AiController_health: ok("AiHealthResponse"),

  // Problems, changes, notifications, audit
  ProblemsController_list: list("ProblemList"),
  ProblemsController_create: ok("Problem"),
  ProblemsController_get: ok("Problem"),
  ProblemsController_update: ok("Problem"),
  ProblemsController_remove: ok("SuccessResponse"),
  ChangesController_list: list("ChangeRequestList"),
  ChangesController_create: ok("ChangeRequest"),
  ChangesController_get: ok("ChangeRequest"),
  ChangesController_update: ok("ChangeRequest"),
  ChangesController_remove: ok("SuccessResponse"),
  ChangesController_approve: ok("ChangeRequest"),
  NotificationsController_list: list("NotificationList"),
  NotificationsController_count: ok("UnreadCountResponse"),
  NotificationsController_stream: text("text/event-stream", s(), "Server-sent event stream of this user's notifications"),
  NotificationsController_read: ok("CountResponse"),
  NotificationsController_readAll: ok("SuccessResponse"),
  NotificationsController_prefs: ok("NotificationPreference"),
  NotificationsController_updatePrefs: ok("NotificationPreference"),
  NotificationsController_remove: ok("SuccessResponse"),
  AuditController_list: list("AuditLogList"),

  // Analytics
  AnalyticsController_overview: ok("AnalyticsOverview"),
  AnalyticsController_perf: ok("AnalyticsOverview"),
  AnalyticsController_scorecards: ok("AnalyticsScorecards"),
  AnalyticsController_snapshot: json(arr(ref("ServiceScorecard")), "Created scorecard snapshots"),
  AnalyticsController_dashboard: ok("AnalyticsOverview"),

  // Risks, assets, infrastructure
  RisksController_list: list("RiskList"),
  RisksController_create: ok("Risk"),
  RisksController_get: ok("Risk"),
  RisksController_update: ok("Risk"),
  RisksController_remove: ok("SuccessResponse"),
  AssetsController_list: list("AssetList"),
  AssetsController_create: ok("Asset"),
  AssetsController_get: ok("Asset"),
  AssetsController_update: ok("Asset"),
  AssetsController_remove: ok("SuccessResponse"),
  InfrastructureController_status: ok("InfrastructureStatus"),
};

const HTTP_METHODS = ["get", "post", "put", "patch", "delete", "head", "options"];

/**
 * Attach the declared success + default error response schemas to a generated
 * Nest Swagger document. Throws on an unmapped operation, a stale mapping or a
 * component-name collision, so the contract cannot silently drift from routes.
 */
export function applyResponseSchemas(doc: OpenAPIObject): OpenAPIObject {
  const paths = ((doc as any).paths || {}) as Record<string, Record<string, any>>;
  const seen = new Set<string>();
  for (const [path, item] of Object.entries(paths)) {
    for (const method of HTTP_METHODS) {
      const op = item?.[method];
      if (!op) continue;
      const id: string | undefined = op.operationId;
      if (!id) throw new Error(`OpenAPI operation without operationId: ${method.toUpperCase()} ${path}`);
      const spec = RESPONSE_SCHEMAS[id];
      if (!spec) throw new Error(`No OpenAPI response schema declared for ${method.toUpperCase()} ${path} (${id})`);
      seen.add(id);
      const status = spec.status || Object.keys(op.responses || {}).find(code => /^2\d\d$/.test(code)) || "200";
      op.responses = op.responses || {};
      op.responses[status] = {
        ...(op.responses[status] || {}),
        description: spec.description || "Successful response",
        content: { [spec.mediaType || "application/json"]: { schema: spec.schema } },
      };
      for (const [extraStatus, extra] of Object.entries(spec.extraResponses || {})) {
        op.responses[extraStatus] = {
          description: extra.description || "Error response",
          content: { [extra.mediaType || "application/json"]: { schema: extra.schema } },
        };
      }
      if (!op.responses.default) {
        op.responses.default = {
          description: "Error response (AllExceptionsFilter shape)",
          content: { "application/json": { schema: ref("ErrorResponse") } },
        };
      }
    }
  }
  const stale = Object.keys(RESPONSE_SCHEMAS).filter(id => !seen.has(id));
  if (stale.length) throw new Error(`Stale OpenAPI response schema mapping(s): ${stale.join(", ")}`);
  const components = ((doc as any).components ??= {});
  const schemas = (components.schemas ??= {});
  for (const [name, schema] of Object.entries(COMPONENT_SCHEMAS)) {
    if (schemas[name]) throw new Error(`OpenAPI schema component collision: ${name}`);
    schemas[name] = schema;
  }
  return doc;
}
