/** Single source of truth for domain enumerations used by DTOs, controllers and helpers. */

export const ROLES = ["SUPER_ADMIN", "MANAGER", "AGENT", "EMPLOYEE"] as const;

export const PRIORITIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const;

export const INCIDENT_STATUSES = ["OPEN", "ASSIGNED", "IN_PROGRESS", "PENDING", "RESOLVED", "CLOSED", "REOPENED"] as const;

/** Allowed incident status transitions (state machine). */
export const TRANSITIONS: Record<string, string[]> = {
  OPEN: ["ASSIGNED", "CLOSED"],
  ASSIGNED: ["IN_PROGRESS", "PENDING", "CLOSED"],
  IN_PROGRESS: ["PENDING", "RESOLVED", "ASSIGNED"],
  PENDING: ["IN_PROGRESS", "RESOLVED"],
  RESOLVED: ["CLOSED", "REOPENED"],
  REOPENED: ["ASSIGNED", "IN_PROGRESS"],
  CLOSED: ["REOPENED"],
};
