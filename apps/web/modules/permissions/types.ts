/** Permission row (API `/permissions`). */
export type Permission = {
  id: string;
  code: string;
  description?: string | null;
  resource?: string | null;
};

export type PermissionForm = { code: string; description: string; resource: string };
