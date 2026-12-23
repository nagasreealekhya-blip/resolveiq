import { BadRequestException, NotFoundException } from "@nestjs/common";
import { TeamsService } from "./teams.service";

function setup(over: any = {}) {
  const db: any = {
    team: {
      findMany: jest.fn(async () => []),
      count: jest.fn(async () => 0),
      create: jest.fn(async ({ data }: any) => ({ id: "t1", ...data })),
      update: jest.fn(async ({ where, data }: any) => ({ id: where.id, ...data })),
      delete: jest.fn(async () => ({})),
      ...(over.team || {}),
    },
    teamMember: {
      findMany: jest.fn(async () => []),
      upsert: jest.fn(async ({ create }: any) => ({ id: "m1", ...create })),
      deleteMany: jest.fn(async () => ({ count: 1 })),
      ...(over.teamMember || {}),
    },
    incident: {
      groupBy: jest.fn(async () => []),
      count: jest.fn(async () => 0),
      ...(over.incident || {}),
    },
    ...Object.fromEntries(Object.entries(over).filter(([k]) => !["team", "teamMember", "incident"].includes(k))),
  };
  const audit = { log: jest.fn(async () => {}) };
  const actor = { sub: "admin1", email: "a@x", roles: ["SUPER_ADMIN"], permissions: ["*"] };
  return { svc: new TeamsService(db, audit as any), db, audit, actor, req: { ip: "127.0.0.1" } as any };
}

describe("TeamsService behaviour", () => {
  it("lists teams name-ordered and enveloped", async () => {
    const { svc, db } = setup();
    const out: any = await svc.list({});
    expect(out.meta).toEqual({ total: 0, page: 1, limit: 20, totalPages: 0 });
    expect(db.team.findMany).toHaveBeenCalledWith(expect.objectContaining({ orderBy: { name: "asc" } }));
  });

  it("aggregates workload in two grouped queries instead of per-agent counts", async () => {
    const { svc, db } = setup({
      teamMember: { findMany: jest.fn(async () => [
        { userId: "a1", user: { firstName: "Ada", lastName: "One" } },
        { userId: "a2", user: { firstName: "Bob", lastName: "Two" } },
      ]) },
      incident: {
        groupBy: jest.fn(async ({ where }: any) => {
          if (where.status === "RESOLVED") return [{ assigneeId: "a1", _count: 4 }];
          if (where.status?.notIn) return [{ assigneeId: "a1", _count: 2 }, { assigneeId: "a2", _count: 1 }];
          return [{ status: "OPEN", _count: 3 }];
        }),
        count: jest.fn(async () => 0),
      },
    });
    const out: any = await svc.workload("t1");
    expect(out.byStatus).toEqual([{ status: "OPEN", _count: 3 }]);
    expect(out.agents).toEqual([
      { userId: "a1", name: "Ada One", assigned: 2, resolved: 4 },
      { userId: "a2", name: "Bob Two", assigned: 1, resolved: 0 },
    ]);
    expect(db.incident.count).not.toHaveBeenCalled();
  });

  it("creates a team and audits it", async () => {
    const { svc, audit, actor, req } = setup();
    const t: any = await svc.create({ name: "Network", description: "net ops" } as any, actor, req);
    expect(t.name).toBe("Network");
    expect(audit.log).toHaveBeenCalledWith("admin1", "TEAM_CREATED", "Team", "t1", { name: "Network" }, req);
  });

  it("maps a missing team on update to 404 instead of a Prisma 500", async () => {
    const { svc, actor, req } = setup({ team: { update: jest.fn(async () => { const e: any = new Error("not found"); e.code = "P2025"; throw e; }) } });
    await expect(svc.update("missing", { name: "x" } as any, actor, req)).rejects.toBeInstanceOf(NotFoundException);
  });

  it("updates a team and audits it", async () => {
    const { svc, audit, actor, req } = setup();
    const t: any = await svc.update("t1", { name: "NetOps" } as any, actor, req);
    expect(t.name).toBe("NetOps");
    expect(audit.log).toHaveBeenCalledWith("admin1", "TEAM_UPDATED", "Team", "t1", { name: "NetOps" }, req);
  });

  it("refuses to delete a team with open incidents", async () => {
    const { svc, db, actor, req } = setup({ incident: { count: jest.fn(async () => 2) } });
    await expect(svc.remove("t1", actor, req)).rejects.toBeInstanceOf(BadRequestException);
    expect(db.team.delete).not.toHaveBeenCalled();
  });

  it("deletes an empty team and audits it", async () => {
    const { svc, db, audit, actor, req } = setup();
    await expect(svc.remove("t1", actor, req)).resolves.toEqual({ success: true });
    expect(db.team.delete).toHaveBeenCalledWith({ where: { id: "t1" } });
    expect(audit.log).toHaveBeenCalledWith("admin1", "TEAM_DELETED", "Team", "t1", { name: undefined }, req); // mock delete returns {}
  });

  it("adds a member idempotently and audits it", async () => {
    const { svc, db, audit, actor, req } = setup();
    const m: any = await svc.addMember("t1", { userId: "u1" } as any, actor, req);
    expect(db.teamMember.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { teamId_userId: { teamId: "t1", userId: "u1" } } }));
    expect(m.roleInTeam).toBe("AGENT");
    expect(audit.log).toHaveBeenCalledWith("admin1", "TEAM_MEMBER_ADDED", "Team", "t1", { userId: "u1" }, req);
  });

  it("removes a member and audits it", async () => {
    const { svc, db, audit, actor, req } = setup();
    await expect(svc.removeMember("t1", "u1", actor, req)).resolves.toEqual({ success: true });
    expect(db.teamMember.deleteMany).toHaveBeenCalledWith({ where: { teamId: "t1", userId: "u1" } });
    expect(audit.log).toHaveBeenCalledWith("admin1", "TEAM_MEMBER_REMOVED", "Team", "t1", { userId: "u1" }, req);
  });
});
