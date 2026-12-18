/** Cross-app contracts: domain enumerations and the standard API envelope. */

export const ROLES = ["SUPER_ADMIN", "MANAGER", "AGENT", "EMPLOYEE"] as const;
export const INCIDENT_STATUSES = ["OPEN", "ASSIGNED", "IN_PROGRESS", "PENDING", "RESOLVED", "CLOSED", "REOPENED"] as const;
export const PRIORITIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const;
export const TRANSITIONS: Record<string, string[]> = {
  OPEN:["ASSIGNED","CLOSED"], ASSIGNED:["IN_PROGRESS","PENDING","CLOSED"],
  IN_PROGRESS:["PENDING","RESOLVED","ASSIGNED"], PENDING:["IN_PROGRESS","RESOLVED"],
  RESOLVED:["CLOSED","REOPENED"], REOPENED:["ASSIGNED","IN_PROGRESS"], CLOSED:["REOPENED"],
};

/** Envelope returned by every paginated list endpoint. */
export interface Paged<T> { data: T[]; meta: { total: number; page: number; limit: number; totalPages: number } }

/** Shape of the API's normalized error responses (AllExceptionsFilter). */
export interface ApiError { statusCode: number; message: string; timestamp: string; requestId: string | null; path?: string }
