import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { assertAccess, myTeamIds, scrubInternalComments } from "./incident-access";

const user = (sub: string, roles: string[], permissions: string[] = []) => ({ sub, email: sub + "@example.com", roles, permissions }) as any;
const incident = (over: any = {}) => ({ id: "inc1", reporterId: "emp1", assigneeId: null, teamId: null, deletedAt: null, ...over });
function db(inc: any, teams: string[] = ["team1"]) {
  return {
    incident: { findFirst: jest.fn(async () => inc) },
    teamMember: { findMany: jest.fn(async () => teams.map(teamId => ({ teamId }))) },
  } as any;
}

describe("assertAccess (incident authorization matrix)", () => {
  it("allows SUPER_ADMIN and MANAGER on any incident", async () => {
    for (const roles of [["SUPER_ADMIN"], ["MANAGER"]]) {
      const inc = incident({ teamId: "other-team", assigneeId: "someone" });
      await expect(assertAccess(db(inc), user("u", roles), "inc1")).resolves.toBe(inc);
    }
  });

  it("allows the reporter (employee) but denies other employees", async () => {
    const inc = incident();
    await expect(assertAccess(db(inc), user("emp1", ["EMPLOYEE"]), "inc1")).resolves.toBe(inc);
    await expect(assertAccess(db(inc), user("emp2", ["EMPLOYEE"]), "inc1")).rejects.toThrow(ForbiddenException);
  });

  it("allows an assigned agent", async () => {
    const inc = incident({ assigneeId: "agent1", teamId: "team9" });
    await expect(assertAccess(db(inc), user("agent1", ["AGENT"]), "inc1")).resolves.toBe(inc);
  });

  it("allows the untriaged pool to agents but not employees", async () => {
    const inc = incident({ assigneeId: null, teamId: null });
    await expect(assertAccess(db(inc), user("agent1", ["AGENT"]), "inc1")).resolves.toBe(inc);
    await expect(assertAccess(db(inc), user("emp2", ["EMPLOYEE"]), "inc1")).rejects.toThrow(ForbiddenException);
  });

  it("enforces team isolation: own team allowed, cross-team denied", async () => {
    const inc = incident({ teamId: "team1", assigneeId: "agent9" });
    await expect(assertAccess(db(inc, ["team1"]), user("agent1", ["AGENT"]), "inc1")).resolves.toBe(inc);
    await expect(assertAccess(db(inc, ["team2"]), user("agent1", ["AGENT"]), "inc1")).rejects.toThrow(ForbiddenException);
  });

  it("denies agents on an incident assigned to someone else in another team", async () => {
    const inc = incident({ teamId: "team2", assigneeId: "agent9" });
    await expect(assertAccess(db(inc, ["team1"]), user("agent1", ["AGENT"]), "inc1")).rejects.toThrow(ForbiddenException);
  });

  it("returns 404 (not 403) for missing or soft-deleted incidents", async () => {
    await expect(assertAccess(db(null), user("admin", ["SUPER_ADMIN"]), "nope")).rejects.toThrow(NotFoundException);
  });

  it("myTeamIds only applies to non-manager agents", async () => {
    const d = db(incident(), ["team1", "team2"]);
    await expect(myTeamIds(d, user("agent1", ["AGENT"]))).resolves.toEqual(["team1", "team2"]);
    expect(await myTeamIds(d, user("m1", ["MANAGER"]))).toEqual([]);
    expect(await myTeamIds(d, user("e1", ["EMPLOYEE"]))).toEqual([]);
  });
});

describe("scrubInternalComments (internal-note leakage)", () => {
  const payload = () => ({ id: "inc1", comments: [{ body: "public", isInternal: false }, { body: "secret", isInternal: true }] });

  it("removes internal notes for employees/reporters", () => {
    const out = scrubInternalComments(payload() as any, user("emp1", ["EMPLOYEE"]));
    expect(out.comments!.map((c: any) => c.body)).toEqual(["public"]);
  });

  it("keeps internal notes for agents, managers and admins", () => {
    for (const roles of [["AGENT"], ["MANAGER"], ["SUPER_ADMIN"]]) {
      const out = scrubInternalComments(payload() as any, user("staff", roles));
      expect(out.comments).toHaveLength(2);
    }
  });

  it("is a no-op when there are no comments", () => {
    expect(scrubInternalComments({ id: "x" } as any, user("emp1", ["EMPLOYEE"]))).toEqual({ id: "x" });
  });
});
