/** Service catalog item (API `/service-catalog`). */
export type CatalogItem = {
  id: string;
  name: string;
  description?: string | null;
  category?: string | null;
  defaultPriority?: string | null;
  requiresApproval?: boolean;
  fulfillmentTeamId?: string | null;
  fulfillmentTeam?: { id: string; name: string } | null;
  estimatedDays?: number | null;
  eligibility?: string | null;
  isActive?: boolean;
  _count?: { requests?: number };
};

/** Form values stay as strings/booleans while editing, then are coerced for the API. */
export type CatalogForm = {
  name: string;
  description: string;
  category: string;
  defaultPriority: string;
  requiresApproval: boolean;
  fulfillmentTeamId: string;
  estimatedDays: string;
  eligibility: string;
  isActive: boolean;
};
