/** Form state for an SLA policy. Numeric fields are strings until validation. */
export type PolicyForm = {
  name: string;
  description: string;
  priority: string;
  categoryId: string;
  responseMinutes: string;
  resolutionMinutes: string;
  businessHoursOnly: boolean;
  timezone: string;
  isActive: boolean;
};

/** Form state for an SLA holiday skipped by business-hours calculations. */
export type HolidayForm = { date: string; name: string; region: string };
