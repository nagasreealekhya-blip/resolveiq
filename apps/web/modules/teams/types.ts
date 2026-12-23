/** Team row (API `/teams`) including the member join rows. */
export type TeamMember = {
  userId: string;
  roleInTeam?: string | null;
  user?: { id: string; firstName: string; lastName: string; email: string } | null;
};

export type Team = {
  id: string;
  name: string;
  description?: string | null;
  managerId?: string | null;
  manager?: { id: string; firstName: string; lastName: string } | null;
  members?: TeamMember[];
};

export type TeamForm = { name: string; description: string; managerId: string };
