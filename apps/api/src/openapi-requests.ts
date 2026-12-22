import type { OpenAPIObject } from "@nestjs/swagger";
import type { JsonSchema } from "./openapi-schemas";

/**
 * Request contract schemas (OpenAPI 3.0) for every DTO accepted by the API.
 *
 * Nest's Swagger generator sees class-validator decorators but no @ApiProperty,
 * so generated request DTO components have empty `properties`. This central map
 * mirrors `common/dtos.ts` and the auth/mfa DTO files, is attached by
 * `applyRequestSchemas()`, and fails document generation if a requestBody DTO is
 * undocumented, a mapping is stale, or a requestBody has no schema.
 */
const s = (extra: JsonSchema = {}): JsonSchema => ({ type: "string", ...extra });
const ns = (): JsonSchema => ({ type: "string", nullable: true });
const dt = (): JsonSchema => ({ type: "string", format: "date-time" });
const ndt = (): JsonSchema => ({ type: "string", format: "date-time", nullable: true });
const b = (extra: JsonSchema = {}): JsonSchema => ({ type: "boolean", ...extra });
const i = (extra: JsonSchema = {}): JsonSchema => ({ type: "integer", ...extra });
const n = (extra: JsonSchema = {}): JsonSchema => ({ type: "number", ...extra });
const uuid = (extra: JsonSchema = {}): JsonSchema => ({ type: "string", format: "uuid", ...extra });
const nuuid = (): JsonSchema => ({ type: "string", format: "uuid", nullable: true });
const enumStr = (values: string[], extra: JsonSchema = {}): JsonSchema => ({ type: "string", enum: values, ...extra });
const strArray = (maxItems: number, maxLength: number): JsonSchema => ({
  type: "array",
  maxItems,
  items: { type: "string", maxLength },
});
const uuidArray = (maxItems: number): JsonSchema => ({
  type: "array",
  maxItems,
  items: { type: "string", format: "uuid" },
});
const obj = (properties: Record<string, JsonSchema>, required: string[] = [], extra: JsonSchema = {}): JsonSchema => ({
  type: "object",
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: false,
  ...extra,
});

const PRIORITY = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];
const INCIDENT_STATUS = ["OPEN", "ASSIGNED", "IN_PROGRESS", "PENDING", "RESOLVED", "CLOSED", "REOPENED"];
const SR_STATUS = ["OPEN", "PENDING_APPROVAL", "APPROVED", "REJECTED", "IN_PROGRESS", "FULFILLED", "CLOSED", "CANCELLED"];
const ARTICLE_STATUS = ["DRAFT", "PUBLISHED", "ARCHIVED"];
const PROBLEM_STATUS = ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"];
const CHANGE_STATUS = ["DRAFT", "PENDING_APPROVAL", "APPROVED", "REJECTED", "SCHEDULED", "IN_PROGRESS", "COMPLETED", "FAILED", "CANCELLED"];
const ASSET_STATUS = ["IN_USE", "IN_STOCK", "IN_REPAIR", "RETIRED", "LOST"];
const RISK_STATUS = ["OPEN", "MITIGATING", "ACCEPTED", "CLOSED"];
const RISK_CATEGORY = ["OPERATIONAL", "SECURITY", "COMPLIANCE", "FINANCIAL", "TECHNICAL"];

const email = s({ format: "email", maxLength: 254 });

export const REQUEST_SCHEMAS: Record<string, JsonSchema> = {
  // ---------- Auth / MFA ----------
  RegisterDto: obj({
    firstName: s({ maxLength: 100 }), lastName: s({ maxLength: 100 }), email,
    password: s({ minLength: 8, maxLength: 200 }), phone: s({ maxLength: 32 }),
  }, ["firstName", "lastName", "email", "password"]),
  LoginDto: obj({ email, password: s({ maxLength: 200 }) }, ["email", "password"]),
  VerifyMfaDto: obj({
    challengeToken: s({ maxLength: 2000 }),
    code: s({ minLength: 6, maxLength: 6 }),
    recoveryCode: s({ minLength: 10, maxLength: 100 }),
  }, ["challengeToken"]),
  ForgotDto: obj({ email }, ["email"]),
  ResetDto: obj({ token: s({ maxLength: 500 }), password: s({ minLength: 8, maxLength: 200 }) }, ["token", "password"]),
  ProfileDto: obj({
    firstName: s({ maxLength: 100 }), lastName: s({ maxLength: 100 }), phone: s({ maxLength: 32 }), avatarUrl: s({ maxLength: 2048 }),
  }),
  ChangePwDto: obj({ currentPassword: s({ maxLength: 200 }), newPassword: s({ minLength: 8, maxLength: 200 }) }, ["currentPassword", "newPassword"]),
  MfaPasswordDto: obj({ password: s({ maxLength: 200 }) }, ["password"]),
  MfaCodeDto: obj({ code: s({ minLength: 6, maxLength: 6 }) }, ["code"]),
  MfaDisableDto: obj({ password: s({ maxLength: 200 }), code: s({ minLength: 6, maxLength: 6 }) }, ["password", "code"]),
  MfaRegenerateDto: obj({ password: s({ maxLength: 200 }), code: s({ minLength: 6, maxLength: 6 }) }, ["password", "code"]),
  StepUpDto: obj({ password: s({ maxLength: 200 }), code: s({ minLength: 6, maxLength: 6 }) }, ["password"]),

  // ---------- Users / roles / permissions / teams ----------
  CreateUserDto: obj({
    email, firstName: s({ maxLength: 100 }), lastName: s({ maxLength: 100 }), phone: s({ maxLength: 32 }),
    password: s({ minLength: 8, maxLength: 200 }), roles: strArray(20, 100),
  }, ["email", "firstName", "lastName", "password"]),
  UpdateUserDto: obj({
    firstName: s({ maxLength: 100 }), lastName: s({ maxLength: 100 }), email: s({ format: "email", maxLength: 254 }),
    phone: ns(), isActive: b(), password: s({ minLength: 8, maxLength: 200 }), roles: strArray(20, 100),
  }),
  CreateRoleDto: obj({ name: s({ maxLength: 200 }), description: s({ maxLength: 10000 }), permissionCodes: strArray(200, 100) }, ["name"]),
  SetRolePermsDto: obj({ codes: strArray(200, 100), permissionCodes: strArray(200, 100) }),
  CreatePermissionDto: obj({ code: s({ maxLength: 100 }), description: s({ maxLength: 10000 }), resource: s({ maxLength: 100 }) }, ["code"]),
  CreateTeamDto: obj({ name: s({ maxLength: 200 }), description: s({ maxLength: 10000 }), managerId: nuuid() }, ["name"]),
  UpdateTeamDto: obj({ name: s({ maxLength: 200 }), description: s({ maxLength: 10000 }), managerId: nuuid() }),
  AddTeamMemberDto: obj({ userId: uuid(), roleInTeam: s({ maxLength: 64 }) }, ["userId"]),

  // ---------- Incidents ----------
  CreateIncidentDto: obj({
    title: s({ minLength: 1, maxLength: 200 }), description: s({ minLength: 1, maxLength: 10000 }),
    categoryId: uuid(), priority: enumStr(PRIORITY), urgency: enumStr(PRIORITY), impact: enumStr(PRIORITY),
    assigneeId: uuid(), teamId: uuid(), source: s({ maxLength: 32 }),
  }, ["title", "description"]),
  UpdateIncidentDto: obj({
    title: s({ maxLength: 200 }), description: s({ maxLength: 10000 }), categoryId: nuuid(),
    priority: enumStr(PRIORITY), urgency: enumStr(PRIORITY), impact: enumStr(PRIORITY), teamId: nuuid(),
    problemId: nuuid(), changeId: nuuid(), serviceRequestId: nuuid(), assetId: nuuid(), kbArticleId: nuuid(),
  }),
  AssignIncidentDto: obj({ assigneeId: nuuid(), teamId: uuid() }),
  StatusIncidentDto: obj({ status: enumStr(INCIDENT_STATUS) }, ["status"]),
  CommentDto: obj({ body: s({ minLength: 1, maxLength: 5000 }), isInternal: b() }, ["body"]),

  // ---------- Categories / priorities / workflows ----------
  CreateCategoryDto: obj({ name: s({ maxLength: 200 }), description: s({ maxLength: 10000 }), color: s({ maxLength: 32 }) }, ["name"]),
  UpdateCategoryDto: obj({ name: s({ maxLength: 200 }), description: s({ maxLength: 10000 }), color: s({ maxLength: 32 }) }),
  CreatePriorityDto: obj({
    name: s({ maxLength: 200 }), level: i({ minimum: 1, maximum: 99 }),
    responseMinutes: i({ minimum: 0, maximum: 100000 }), resolutionMinutes: i({ minimum: 0, maximum: 100000 }),
  }, ["name", "level"]),
  UpdatePriorityDto: obj({
    name: s({ maxLength: 200 }), level: i({ minimum: 1, maximum: 99 }),
    responseMinutes: i({ minimum: 0, maximum: 100000 }), resolutionMinutes: i({ minimum: 0, maximum: 100000 }),
  }),
  CreateWorkflowDto: obj({
    name: s({ minLength: 1, maxLength: 120 }), description: s({ maxLength: 500 }), trigger: s({ maxLength: 60 }),
    conditions: { type: "array", maxItems: 10, items: {} }, actions: { type: "array", maxItems: 10, items: {} }, enabled: b(),
  }, ["name", "trigger", "actions"]),
  UpdateWorkflowDto: obj({
    name: s({ minLength: 1, maxLength: 120 }), description: s({ maxLength: 500 }), trigger: s({ maxLength: 60 }),
    conditions: { type: "array", maxItems: 10, items: {} }, actions: { type: "array", maxItems: 10, items: {} }, enabled: b(),
  }),

  // ---------- Service requests / catalog / SLA ----------
  CreateServiceRequestDto: obj({
    title: s({ minLength: 1, maxLength: 200 }), description: s({ minLength: 1, maxLength: 10000 }),
    category: s({ maxLength: 64 }), priority: enumStr(PRIORITY), approverId: nuuid(), assigneeId: nuuid(), teamId: nuuid(),
    catalogItemId: uuid(), dueAt: dt(),
  }, ["title", "description"]),
  UpdateServiceRequestDto: obj({
    title: s({ maxLength: 200 }), description: s({ maxLength: 10000 }), category: s({ maxLength: 64 }),
    priority: enumStr(PRIORITY), status: enumStr(SR_STATUS), assigneeId: nuuid(), teamId: nuuid(),
    fulfillmentNotes: s({ maxLength: 5000, nullable: true }), approverId: nuuid(),
  }),
  ApproveDto: obj({ action: enumStr(["approve", "reject"]), comment: s({ maxLength: 2000 }) }),
  CreateCatalogItemDto: obj({
    name: s({ minLength: 1, maxLength: 200 }), description: s({ maxLength: 10000 }), category: s({ maxLength: 64 }),
    defaultPriority: enumStr(PRIORITY), requiresApproval: b(), fulfillmentTeamId: nuuid(),
    estimatedDays: i({ minimum: 0, maximum: 3650 }), eligibility: s({ maxLength: 1000 }), isActive: b(),
  }, ["name"]),
  UpdateCatalogItemDto: obj({
    name: s({ maxLength: 200 }), description: s({ maxLength: 10000 }), category: s({ maxLength: 64 }),
    defaultPriority: enumStr(PRIORITY), requiresApproval: b(), fulfillmentTeamId: nuuid(),
    estimatedDays: i({ minimum: 0, maximum: 3650 }), eligibility: s({ maxLength: 1000 }), isActive: b(),
  }),
  CreateSlaPolicyDto: obj({
    name: s({ minLength: 1, maxLength: 200 }), description: s({ maxLength: 10000 }), priority: enumStr(PRIORITY),
    categoryId: uuid(), responseMinutes: i({ minimum: 0, maximum: 100000 }), resolutionMinutes: i({ minimum: 0, maximum: 100000 }),
    businessHoursOnly: b(), timezone: s({ maxLength: 64 }), isActive: b(),
  }, ["name", "responseMinutes", "resolutionMinutes"]),
  UpdateSlaPolicyDto: obj({
    name: s({ maxLength: 200 }), description: s({ maxLength: 10000 }), priority: enumStr(PRIORITY), categoryId: nuuid(),
    responseMinutes: i({ minimum: 0, maximum: 100000 }), resolutionMinutes: i({ minimum: 0, maximum: 100000 }),
    businessHoursOnly: b(), timezone: s({ maxLength: 64 }), isActive: b(),
  }),
  CreateHolidayDto: obj({ date: s({ format: "date" }), name: s({ minLength: 1, maxLength: 200 }), region: s({ maxLength: 16 }) }, ["date", "name"]),
  UpdateHolidayDto: obj({ date: s({ format: "date" }), name: s({ maxLength: 200 }), region: s({ maxLength: 16 }) }),

  // ---------- Knowledge base ----------
  CreateKbCategoryDto: obj({ name: s({ minLength: 1, maxLength: 200 }), description: s({ maxLength: 10000 }) }, ["name"]),
  CreateArticleDto: obj({
    title: s({ minLength: 1, maxLength: 200 }), body: s({ minLength: 1, maxLength: 50000 }), summary: s({ maxLength: 1000 }),
    categoryId: nuuid(), status: enumStr(ARTICLE_STATUS), tags: strArray(20, 50),
  }, ["title", "body"]),
  UpdateArticleDto: obj({
    title: s({ maxLength: 200 }), body: s({ maxLength: 50000 }), summary: s({ maxLength: 1000 }),
    categoryId: nuuid(), status: enumStr(ARTICLE_STATUS), tags: strArray(20, 50),
  }),
  KbFeedbackDto: obj({ helpful: b() }, ["helpful"]),

  // ---------- Problems / changes / notifications ----------
  CreateProblemDto: obj({
    title: s({ minLength: 1, maxLength: 200 }), description: s({ maxLength: 10000 }), rootCause: s({ maxLength: 5000 }),
    workaround: s({ maxLength: 5000 }), permanentSolution: s({ maxLength: 5000 }), status: enumStr(PROBLEM_STATUS),
    isKnownError: b(), ownerId: uuid(), incidentIds: uuidArray(100),
  }, ["title"]),
  UpdateProblemDto: obj({
    title: s({ maxLength: 200 }), description: s({ maxLength: 10000 }), rootCause: s({ maxLength: 5000 }),
    workaround: s({ maxLength: 5000 }), permanentSolution: s({ maxLength: 5000 }), status: enumStr(PROBLEM_STATUS),
    isKnownError: b(), ownerId: uuid(), incidentIds: uuidArray(100),
  }),
  CreateChangeDto: obj({
    title: s({ minLength: 1, maxLength: 200 }), description: s({ minLength: 1, maxLength: 10000 }), category: s({ maxLength: 64 }),
    risk: enumStr(PRIORITY), justification: s({ maxLength: 5000 }), implementationPlan: s({ maxLength: 5000 }),
    rollbackPlan: s({ maxLength: 5000 }), plannedStart: dt(), plannedEnd: dt(), approverIds: uuidArray(20),
  }, ["title", "description"]),
  UpdateChangeDto: obj({
    title: s({ maxLength: 200 }), description: s({ maxLength: 10000 }), category: s({ maxLength: 64 }),
    risk: enumStr(PRIORITY), justification: s({ maxLength: 5000 }), implementationPlan: s({ maxLength: 5000 }),
    rollbackPlan: s({ maxLength: 5000 }), status: enumStr(CHANGE_STATUS), plannedStart: dt(), plannedEnd: dt(),
  }),
  UpdateNotificationPrefsDto: obj({ inApp: b(), email: b(), preferences: { type: "object", additionalProperties: true } }),

  // ---------- Assets / risks ----------
  CreateAssetDto: obj({
    name: s({ minLength: 1, maxLength: 200 }), type: s({ maxLength: 64 }), status: enumStr(ASSET_STATUS),
    serialNumber: s({ maxLength: 100 }), description: s({ maxLength: 10000 }), location: s({ maxLength: 200 }),
    assignedUserId: nuuid(), teamId: nuuid(), purchaseDate: dt(), warrantyUntil: dt(), notes: s({ maxLength: 5000 }),
  }, ["name"]),
  UpdateAssetDto: obj({
    name: s({ maxLength: 200 }), type: s({ maxLength: 64 }), status: enumStr(ASSET_STATUS), serialNumber: s({ maxLength: 100, nullable: true }),
    description: s({ maxLength: 10000 }), location: s({ maxLength: 200 }), assignedUserId: nuuid(), teamId: nuuid(),
    purchaseDate: dt(), warrantyUntil: dt(), notes: s({ maxLength: 5000 }),
  }),
  CreateRiskDto: obj({
    title: s({ minLength: 1, maxLength: 200 }), description: s({ maxLength: 10000 }), category: enumStr(RISK_CATEGORY),
    likelihood: n({ minimum: 1, maximum: 5 }), impactScore: n({ minimum: 1, maximum: 5 }),
    residualLikelihood: n({ minimum: 1, maximum: 5 }), residualImpactScore: n({ minimum: 1, maximum: 5 }),
    mitigationPlan: s({ maxLength: 5000 }), contingencyPlan: s({ maxLength: 5000 }), ownerId: uuid(),
    status: enumStr(RISK_STATUS), reviewDate: dt(),
  }, ["title"]),
  UpdateRiskDto: obj({
    title: s({ maxLength: 200 }), description: s({ maxLength: 10000 }), category: enumStr(RISK_CATEGORY),
    likelihood: n({ minimum: 1, maximum: 5 }), impactScore: n({ minimum: 1, maximum: 5 }),
    residualLikelihood: n({ minimum: 1, maximum: 5 }), residualImpactScore: n({ minimum: 1, maximum: 5 }),
    mitigationPlan: s({ maxLength: 5000 }), contingencyPlan: s({ maxLength: 5000 }), ownerId: nuuid(),
    status: enumStr(RISK_STATUS), reviewDate: dt(),
  }),

  // ---------- AI / analytics ----------
  AiTextDto: obj({
    text: s({ maxLength: 10000 }), description: s({ maxLength: 10000 }), message: s({ maxLength: 10000 }), incidentId: uuid(),
  }),
  AiFeedbackDto: obj({ accept: b() }),
  SnapshotDto: obj({ days: i({ minimum: 1, maximum: 365 }) }),
};

/**
 * Populate requestBody DTO components with their documented request schema.
 * Throws when a requestBody lacks a schema/DTO mapping, a mapped DTO is never
 * used by a requestBody, or a mapped component is missing from the document.
 */
export function applyRequestSchemas(doc: OpenAPIObject): OpenAPIObject {
  const paths = ((doc as any).paths || {}) as Record<string, Record<string, any>>;
  const components = ((doc as any).components ??= {});
  const schemas = (components.schemas ??= {}) as Record<string, any>;
  const used = new Set<string>();
  for (const [route, item] of Object.entries(paths)) {
    for (const method of ["get", "post", "put", "patch", "delete", "head", "options"]) {
      const op = item?.[method];
      if (!op) continue;
      if (!op.requestBody) continue;
      const content = op.requestBody.content || {};
      const mediaTypes = Object.keys(content);
      if (!mediaTypes.length) throw new Error(`OpenAPI requestBody without content for ${method.toUpperCase()} ${route} (${op.operationId || "?"})`);
      for (const mediaType of mediaTypes) {
        const schema = content[mediaType]?.schema;
        if (!schema || typeof schema !== "object") throw new Error(`OpenAPI requestBody without schema for ${method.toUpperCase()} ${route} (${mediaType})`);
        if (typeof schema.$ref !== "string" || !schema.$ref.startsWith("#/components/schemas/")) {
          throw new Error(`OpenAPI requestBody must reference a documented DTO component: ${method.toUpperCase()} ${route} (${mediaType})`);
        }
        const name = schema.$ref.slice("#/components/schemas/".length);
        used.add(name);
        if (!REQUEST_SCHEMAS[name]) throw new Error(`No OpenAPI request schema declared for requestBody DTO ${name}`);
        if (!(name in schemas)) schemas[name] = { type: "object", properties: {} };
      }
    }
  }
  const stale = Object.keys(REQUEST_SCHEMAS).filter(name => !used.has(name));
  if (stale.length) throw new Error(`Stale OpenAPI request schema mapping(s): ${stale.sort().join(", ")}`);
  for (const [name, schema] of Object.entries(REQUEST_SCHEMAS)) schemas[name] = schema;
  return doc;
}
