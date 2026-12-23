/** Incident priority reference row (API `/priorities`). */
export type IncidentPriority = {
  id: string;
  name: string;
  level: number;
  responseMinutes?: number | null;
  resolutionMinutes?: number | null;
};

/** Form values are kept as strings while editing, then coerced for the API. */
export type PriorityForm = {
  name: string;
  level: string;
  responseMinutes: string;
  resolutionMinutes: string;
};
