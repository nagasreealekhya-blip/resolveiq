/** User row (API `/users`) with role joins. */
export type RoleRef = { role: { id: string; name: string } };

export type User = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  isActive?: boolean;
  userRoles?: RoleRef[];
};

export type UserForm = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  password: string;
  roles: string[];
};
