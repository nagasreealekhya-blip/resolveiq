/**
 * Cross-app contracts: domain enumerations, the standard API envelope and the
 * workflow automation vocabulary. Shared by the API (validation/execution) and
 * the web app (forms/filters) so the two cannot drift apart.
 */

export const ROLES = ["SUPER_ADMIN", "MANAGER", "AGENT", "EMPLOYEE"] as const;
export const INCIDENT_STATUSES = ["OPEN", "ASSIGNED", "IN_PROGRESS", "PENDING", "RESOLVED", "CLOSED", "REOPENED"] as const;
export const PRIORITIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const;
export const TRANSITIONS: Record<string, string[]> = {
  OPEN:["ASSIGNED","CLOSED"], ASSIGNED:["IN_PROGRESS","PENDING","CLOSED"],
  IN_PROGRESS:["PENDING","RESOLVED","ASSIGNED"], PENDING:["IN_PROGRESS","RESOLVED"],
  RESOLVED:["CLOSED","REOPENED"], REOPENED:["ASSIGNED","IN_PROGRESS"], CLOSED:["REOPENED"],
};

/** Workflow automation vocabulary. A rule is data: allowlisted triggers, declarative conditions and allowlisted actions. */
export const WORKFLOW_TRIGGERS = [
  "incident.created",
  "incident.priority_changed",
  "incident.status_changed",
  "service_request.created",
  "sla.breached",
] as const;
export type WorkflowTrigger = typeof WORKFLOW_TRIGGERS[number];

export const CONDITION_FIELDS = ["priority", "category", "teamId", "requestType", "role", "slaStatus", "businessHours"] as const;
export const CONDITION_OPS = ["eq", "in", "exists"] as const;
export type WorkflowCondition = { field: typeof CONDITION_FIELDS[number]; op: typeof CONDITION_OPS[number]; value?: unknown };

export const WORKFLOW_ACTIONS = [
  "assign_team",
  "set_priority",
  "notify_manager",
  "escalate_incident",
  "create_approval_task",
  "recommend_kb",
  "send_email",
  "audit_event",
] as const;
export type WorkflowActionType = typeof WORKFLOW_ACTIONS[number];
export type WorkflowAction = { type: WorkflowActionType; params?: Record<string, unknown> };

/** Envelope returned by every paginated list endpoint. */
export interface Paged<T> { data: T[]; meta: { total: number; page: number; limit: number; totalPages: number } }

/** Shape of the API's normalized error responses (AllExceptionsFilter). */
export interface ApiError { statusCode: number; message: string; timestamp: string; requestId: string | null; path?: string }
