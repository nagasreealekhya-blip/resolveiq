import { AnalyticsService } from "./analytics.service";

/**
 * SQL-aggregation contract for overview/scorecards (10/10 Phase 3):
 * counts/averages/compliance come from ONE aggregated raw query (no loading
 * every incident into memory); trend is a date_trunc group-by; scorecards are
 * one grouped query for all agents. Mocks distinguish the two raw queries by
 * their SQL text.
 */

/** Flatten a $queryRaw tagged-template call (incl. nested Prisma.Sql fragments) to text + bound values. */
function flattenCall(call: any[]): { text: string; values: any[] } {
  const [strings, ...vals] = call;
  let text = "";
  const values: any[] = [];
  const collect = (v: any) => {
    if (v && typeof v === "object" && Array.isArray(v.strings) && Array.isArray(v.values)) v.values.forEach(collect);
    else values.push(v);
  };
  vals.forEach(collect);
  (strings as string[]).forEach((s, i) => {
    text += s;
    const v = vals[i];
    if (v && typeof v === "object" && typeof v.text === "string") text += v.text;
    else if (v !== undefined) text += "?";
  });
  return { text, values };
}
const allSqlOf = (db: any): { text: string; values: any[] }[] => db.$queryRaw.mock.calls.map(flattenCall);
const allValuesOf = (db: any) => allSqlOf(db).flatMap((c: { text: string; values: any[] }) => c.values);

const manager: any = { sub: "mgr1", email: "m@x.local", roles: ["MANAGER"], permissions: ["*"] };
const employee: any = { sub: "emp1", email: "e@x.local", roles: ["EMPLOYEE"], permissions: [] };

const aggRow = {
  total: 100n, open: 40n, critical: 5n, resolved: 30n, closed: 20n,
  with_due: 25n, within_due: 20n, overdue: 7n, avg_resp: 42.34, avg_res: 1500.06,
};

function setup(over: any = {}) {
  const db: any = {
    $queryRaw: jest.fn(async (strings: any, ..._values: any[]) => {
      const sql = Array.isArray(strings) ? strings.join(" ") : String(strings);
      if (sql.includes("date_trunc")) return [{ date: "2026-12-01", count: 12 }, { date: "2026-12-02", count: 3 }];
      if (sql.includes("reopened_sum")) return [
        { assigneeId: "agent1", total: 10n, resolved_n: 6n, avg_resp: 30.5, avg_res: 900.25, within_n: 5n, with_due_n: 6n, reopened_sum: 3n, workload: 2n },
      ];
      return [aggRow];
    }),
    incident: {
      groupBy: jest.fn(async () => []),
      count: jest.fn(async () => 0),
      findMany: jest.fn(async () => []),
    },
    incidentCategory: { findMany: jest.fn(async () => [{ id: "c1", name: "Network" }]) },
    user: { findMany: jest.fn(async () => []) },
    team: { findMany: jest.fn(async () => []) },
    incidentHistory: { findMany: jest.fn(async () => []) },
    serviceScorecard: { findMany: jest.fn(async () => []), create: jest.fn(async ({ data }: any) => ({ id: "s1", ...data })) },
    ...over,
  };
  return { svc: new AnalyticsService(db), db };
}

describe("AnalyticsService.overview (SQL aggregates)", () => {
  it("computes headline metrics from the single aggregate row (BigInt-safe)", async () => {
    const { svc } = setup();
    const out: any = await svc.overview({ days: "30" }, manager);
    expect(out.total).toBe(100);
    expect(out.open).toBe(40);
    expect(out.critical).toBe(5);
    expect(out.resolvedPlusClosed).toBe(50);
    expect(out.overdue).toBe(7);
    expect(out.slaCompliance).toBe(80); // 20/25
    expect(out.avgResponseMinutes).toBe(42.3);
    expect(out.avgResolutionMinutes).toBe(1500.1);
    expect(out.trend).toEqual([{ date: "2026-12-01", count: 12 }, { date: "2026-12-02", count: 3 }]);
    expect(out.definitions.slaCompliance).toMatch(/resolvedAt <= resolutionDueAt/);
  });
  it("defaults compliance to 100 and averages to null when nothing resolved", async () => {
    const { svc } = setup({
      $queryRaw: jest.fn(async () => [{ ...aggRow, total: 0n, with_due: 0n, within_due: 0n, avg_resp: null, avg_res: null }]),
    });
    const out: any = await svc.overview({}, manager);
    expect(out.slaCompliance).toBe(100);
    expect(out.avgResponseMinutes).toBeNull();
    expect(out.avgResolutionMinutes).toBeNull();
  });
  it("employees are scoped in SQL (reporterId parameter) and never load all incidents", async () => {
    const { svc, db } = setup();
    await svc.overview({}, employee);
    const allSql = allSqlOf(db).map((c: { text: string }) => c.text).join("\n");
    expect(allSql).toContain('"reporterId" =');
    expect(allValuesOf(db)).toContain("emp1");
    expect(db.incident.findMany).not.toHaveBeenCalled(); // the old all-rows fetch is gone
    expect(db.incident.count).not.toHaveBeenCalled(); // counts folded into the aggregate
  });
  it("team/priority/status filters become SQL conditions", async () => {
    const { svc, db } = setup();
    await svc.overview({ teamId: "t1", priority: "HIGH", status: "OPEN" }, manager);
    const allSql = allSqlOf(db).map((c: { text: string }) => c.text).join("\n");
    expect(allSql).toContain('"teamId" =');
    expect(allSql).toContain('"priority" =');
    expect(allValuesOf(db)).toEqual(expect.arrayContaining(["t1", "HIGH", "OPEN"]));
  });
  it("performance() delegates to overview for any caller", async () => {
    const { svc } = setup();
    const out: any = await svc.performance({ days: "7" });
    expect(out.total).toBe(100);
  });
});

describe("AnalyticsService.overview (employee dashboard scoping)", () => {
  it("scopes agent workload, team workload and recent activity to the employee's own incidents", async () => {
    const { svc, db } = setup();
    await svc.overview({}, employee);
    // Every incident groupBy (open/resolved workload + team) carries the owner filter.
    expect(db.incident.groupBy.mock.calls.length).toBeGreaterThanOrEqual(3);
    for (const call of db.incident.groupBy.mock.calls) expect(call[0].where.reporterId).toBe("emp1");
    expect(db.incidentHistory.findMany.mock.calls[0][0].where).toEqual({ incident: { reporterId: "emp1" } });
    expect(db.team.findMany.mock.calls[0][0].where).toEqual({ id: { in: [] } });
  });
  it("does not scope staff dashboards", async () => {
    const { svc, db } = setup();
    await svc.overview({}, manager);
    for (const call of db.incident.groupBy.mock.calls) expect(call[0].where.reporterId).toBeUndefined();
    expect(db.incidentHistory.findMany.mock.calls[0][0].where).toEqual({});
    expect(db.team.findMany.mock.calls[0][0].where).toBeUndefined();
  });
  it("hides agents with no incidents of the employee's own", async () => {
    const dbOver = {
      user: { findMany: jest.fn(async () => [{ id: "agent1", firstName: "Ada", lastName: "Agent" }, { id: "agent2", firstName: "Bob", lastName: "Idle" }]) },
      incident: { groupBy: jest.fn(async ({ where }: any) => (where.status?.notIn ? [{ assigneeId: "agent1", _count: 2 }] : [])) },
    };
    const { svc } = setup(dbOver);
    const out: any = await svc.overview({}, employee);
    expect(out.agentWorkload).toEqual([{ agent: "Ada Agent", agentId: "agent1", assigned: 2, resolved: 0 }]);
  });
});

describe("AnalyticsService.scorecards (grouped aggregate)", () => {
  it("one grouped query feeds every card; agents without incidents get zeroed cards", async () => {
    const dbOver = {
      user: { findMany: jest.fn(async () => [
        { id: "agent1", firstName: "Ada", lastName: "Agent", email: "ada@x.local" },
        { id: "agent2", firstName: "Bob", lastName: "Idle", email: "bob@x.local" },
      ]) },
    };
    const { svc, db } = setup(dbOver);
    const out: any = await svc.scorecards({ days: "30" });
    const [ada, bob] = out.cards;
    expect(ada).toMatchObject({ userId: "agent1", ticketsResolved: 6, total: 10, workload: 2 });
    expect(ada.avgResponseMinutes).toBe(30.5);
    expect(ada.avgResolutionMinutes).toBe(900.25);
    expect(ada.slaCompliance).toBeCloseTo(83.333, 2); // 5/6
    expect(ada.reopenedRate).toBeCloseTo(0.3); // 3 reopened / 10 total
    expect(bob).toMatchObject({ userId: "agent2", ticketsResolved: 0, total: 0, workload: 0, slaCompliance: 100, reopenedRate: 0 });
    expect(bob.avgResponseMinutes).toBeUndefined();
    expect(db.incident.findMany).not.toHaveBeenCalled(); // no per-agent fetches remain
  });
});
