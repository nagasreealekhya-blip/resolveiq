import { AnalyticsService } from "./analytics.service";
import { MemoryState, setSharedState } from "../common/shared-state";
import { metrics } from "../common/metrics";

/**
 * SQL-aggregation contract for overview/scorecards (10/10 Phase 3):
 * counts/averages/compliance come from raw aggregated queries (no loading
 * every incident into memory); trend is a date_trunc group-by; scorecards are
 * one grouped query for all agents. Mocks distinguish raw queries by SQL text.
 *
 * The overview cache is disabled for these contract tests (they assert DB calls);
 * the cache itself is covered by its own describe at the end of the file.
 */
const prevCacheTtl = process.env.ANALYTICS_CACHE_TTL_MS;
beforeAll(() => { process.env.ANALYTICS_CACHE_TTL_MS = "0"; });
afterAll(() => { if (prevCacheTtl === undefined) delete process.env.ANALYTICS_CACHE_TTL_MS; else process.env.ANALYTICS_CACHE_TTL_MS = prevCacheTtl; setSharedState(null); });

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

const breakdownRows = [
  { dimension: "priority", key: "HIGH", count: 40n, label: null },
  { dimension: "status", key: "OPEN", count: 40n, label: null },
  { dimension: "category", key: "c1", count: 30n, label: "Network" },
];

function setup(over: any = {}) {
  const db: any = {
    $queryRaw: jest.fn(async (strings: any, ..._values: any[]) => {
      const sql = Array.isArray(strings) ? strings.join(" ") : String(strings);
      if (sql.includes("date_trunc")) return [{ date: "2026-12-01", count: 12 }, { date: "2026-12-02", count: 3 }];
      if (sql.includes("reopened_sum")) return [
        { assigneeId: "agent1", total: 10n, resolved_n: 6n, avg_resp: 30.5, avg_res: 900.25, within_n: 5n, with_due_n: 6n, reopened_sum: 3n, workload: 2n },
      ];
      if (sql.includes("UNION ALL")) return breakdownRows;
      if (sql.includes("count(*) FILTER") && sql.includes("assigneeId")) return [
        { id: "agent1", open_n: 2n, res_n: 0n },
      ];
      if (sql.includes("count(*)") && sql.includes("teamId") && sql.includes("GROUP BY")) return [
        { id: "team1", n: 5n },
      ];
      return [aggRow];
    }),
    incident: {
      groupBy: jest.fn(async () => []),
      count: jest.fn(async () => 0),
      findMany: jest.fn(async () => []),
    },
    incidentCategory: { findMany: jest.fn(async () => [{ id: "c1", name: "Network" }]) },
    teamMember: { findMany: jest.fn(async () => [{ teamId: "team1", userId: "agent2" }]) },
    user: { findMany: jest.fn(async () => []) },
    team: { findMany: jest.fn(async () => []) },
    incidentHistory: { findMany: jest.fn(async () => []) },
    serviceScorecard: { findMany: jest.fn(async () => []), create: jest.fn(async ({ data }: any) => ({ id: "s1", ...data })) },
    $transaction: jest.fn(async (ops: any) => Array.isArray(ops) ? Promise.all(ops) : ops()),
    ...over,
  };
  const audit: any = { log: jest.fn(async () => {}) };
  return { svc: new AnalyticsService(db, audit), db, audit };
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
    const out: any = await svc.performance({ days: "7" }, manager);
    expect(out.total).toBe(100);
  });
});

describe("AnalyticsService visibility (agent / manager / admin / employee)", () => {
  const agent: any = { sub: "agent1", email: "a@x.local", roles: ["AGENT"], permissions: ["analytics:read"] };
  const admin: any = { sub: "admin1", email: "admin@x.local", roles: ["SUPER_ADMIN"], permissions: ["*"] };

  it("scopes an agent's aggregates to own, team and untriaged incidents", async () => {
    const { svc, db } = setup();
    await svc.overview({}, agent);
    const allSql = allSqlOf(db).map((c: { text: string }) => c.text).join("\n");
    expect(allSql).toContain('"assigneeId" =');
    expect(allSql).toContain('"teamId" IN');
    expect(allSql).toContain('"assigneeId" IS NULL AND "teamId" IS NULL');
    expect(allValuesOf(db)).toEqual(expect.arrayContaining(["agent1", "team1"]));
    expect(db.teamMember.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "agent1" } }));
    // Every incident aggregate carries the agent visibility rule (parameterised: $n placeholders).
    expect(allValuesOf(db)).toEqual(expect.arrayContaining(["agent1"]));
    expect(allValuesOf(db)).toEqual(expect.arrayContaining(["team1"]));
    expect(db.incidentHistory.findMany.mock.calls[0][0].where.incident.OR).toBeDefined();
  });

  it("omits the team clause for an agent with no team memberships (never emits IN ())", async () => {
    const { svc, db } = setup({ teamMember: { findMany: jest.fn(async () => []) } });
    await svc.overview({}, agent);
    const allSql = allSqlOf(db).map((c: { text: string }) => c.text).join("\n");
    expect(allSql).not.toContain('"teamId" IN');
    expect(allSql).toContain('"assigneeId" =');
  });

  it("does not scope managers or admins", async () => {
    for (const staff of [manager, admin]) {
      const { svc, db } = setup();
      await svc.overview({}, staff);
      const allSql = allSqlOf(db).map((c: { text: string }) => c.text).join("\n");
      expect(allSql).not.toContain('"assigneeId" =');
      expect(allSql).not.toContain('"teamId" IN');
      expect(db.teamMember.findMany).not.toHaveBeenCalled();
      expect(db.incidentHistory.findMany.mock.calls[0][0].where).toEqual({});
    }
  });

  it("performance() passes the caller through instead of an empty user", async () => {
    const { svc, db } = setup();
    await svc.performance({ days: "7" }, agent);
    expect(allValuesOf(db)).toContain("agent1");
  });

  it("scopes scorecards: agent cards are limited to self/team members and rows to visible incidents", async () => {
    const { svc, db } = setup({
      user: { findMany: jest.fn(async () => [{ id: "agent1", firstName: "Ada", lastName: "Agent", email: "ada@x.local" }]) },
    });
    const out: any = await svc.scorecards({ days: "30" }, agent);
    const userWhere = db.user.findMany.mock.calls[0][0].where;
    expect(userWhere.id.in).toEqual(expect.arrayContaining(["agent1", "agent2"]));
    const scorecardSql = allSqlOf(db).find((c: { text: string }) => c.text.includes("reopened_sum"))!;
    expect(scorecardSql.text).toContain('"assigneeId" =');
    expect(scorecardSql.values).toEqual(expect.arrayContaining(["agent1", "team1"]));
    expect(db.serviceScorecard.findMany.mock.calls[0][0].where.OR).toEqual(expect.arrayContaining([{ teamId: { in: ["team1"] } }]));
    expect(out.cards[0].userId).toBe("agent1");
  });

  it("does not scope scorecards for managers", async () => {
    const { svc, db } = setup();
    await svc.scorecards({ days: "30" }, manager);
    expect(db.user.findMany.mock.calls[0][0].where.id).toBeUndefined();
    expect(db.serviceScorecard.findMany.mock.calls[0][0].where).toEqual({});
  });

  it("snapshot() reuses the caller-scoped scorecards", async () => {
    const { svc } = setup();
    const spy = jest.spyOn(svc, "scorecards");
    await svc.snapshot({ days: 30 } as any, agent);
    expect(spy.mock.calls[0][1]).toBe(agent);
  });
});

describe("AnalyticsService.overview (employee dashboard scoping)", () => {
  it("scopes agent workload, team workload and recent activity to the employee's own incidents", async () => {
    const { svc, db } = setup();
    await svc.overview({}, employee);
    const allSql = allSqlOf(db).map((c: { text: string }) => c.text).join("\n");
    // Every incident aggregate (headline, trend, breakdown, workload, team) carries the reporterId filter.
    expect(allSql).toContain('"reporterId"');
    expect(allValuesOf(db)).toContain("emp1");
    expect(db.incident.findMany).not.toHaveBeenCalled(); // no all-rows fetch
    expect(db.incidentHistory.findMany.mock.calls[0][0].where).toEqual({ incident: { reporterId: "emp1" } });
    // The team workload query returns team1 from the mock, so findMany is called with that team id.
    expect(db.team.findMany.mock.calls[0][0].where).toEqual({ id: { in: ["team1"] } });
  });
  it("does not scope staff dashboards", async () => {
    const { svc, db } = setup();
    await svc.overview({}, manager);
    const allSql = allSqlOf(db).map((c: { text: string }) => c.text).join("\n");
    expect(allSql).not.toContain('"reporterId"');
    expect(db.incidentHistory.findMany.mock.calls[0][0].where).toEqual({});
    expect(db.team.findMany.mock.calls[0][0].where).toBeUndefined();
  });
  it("hides agents with no incidents of the employee's own", async () => {
    const dbOver = {
      user: { findMany: jest.fn(async () => [{ id: "agent1", firstName: "Ada", lastName: "Agent" }, { id: "agent2", firstName: "Bob", lastName: "Idle" }]) },
      $queryRaw: jest.fn(async (strings: any) => {
        const sql = Array.isArray(strings) ? strings.join(" ") : String(strings);
        if (sql.includes("date_trunc")) return [{ date: "2026-12-01", count: 12 }, { date: "2026-12-02", count: 3 }];
        if (sql.includes("UNION ALL")) return breakdownRows;
        if (sql.includes("count(*) FILTER") && sql.includes("assigneeId")) return []; // no visible incidents for this employee
        if (sql.includes("count(*)") && sql.includes("teamId") && sql.includes("GROUP BY")) return [];
        return [aggRow];
      }),
    };
    const { svc } = setup(dbOver);
    const out: any = await svc.overview({}, employee);
    expect(out.agentWorkload).toEqual([]);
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
    const out: any = await svc.scorecards({ days: "30" }, manager);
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

  it("snapshot persists every card in a single transaction", async () => {
    const { svc, db } = setup({
      user: { findMany: jest.fn(async () => [{ id: "agent1", firstName: "Ada", lastName: "Agent", email: "ada@x.local" }]) },
    });
    const spy = jest.spyOn(svc, "scorecards");
    await svc.snapshot({ days: 30 } as any, manager);
    expect(spy.mock.calls[0][1]).toBe(manager);
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(db.serviceScorecard.create).toHaveBeenCalledTimes(1);
  });
});

describe("AnalyticsService.overview cache", () => {
  const prevTtl = process.env.ANALYTICS_CACHE_TTL_MS;
  beforeEach(() => { process.env.ANALYTICS_CACHE_TTL_MS = "15000"; setSharedState(new MemoryState()); });
  afterEach(() => { if (prevTtl === undefined) delete process.env.ANALYTICS_CACHE_TTL_MS; else process.env.ANALYTICS_CACHE_TTL_MS = prevTtl; setSharedState(null); });

  it("serves a repeated identical query from cache without hitting the DB again", async () => {
    const { svc, db } = setup();
    const first: any = await svc.overview({ days: "30" }, manager);
    const calls = db.$queryRaw.mock.calls.length;
    const second: any = await svc.overview({ days: "30" }, manager);
    expect(db.$queryRaw.mock.calls.length).toBe(calls); // no second round of queries
    expect(second.total).toBe(first.total);
  });

  it("never serves one user's scoped result to another user", async () => {
    const { svc, db } = setup();
    await svc.overview({}, manager);
    const calls = db.$queryRaw.mock.calls.length;
    await svc.overview({}, employee);
    expect(db.$queryRaw.mock.calls.length).toBeGreaterThan(calls); // separate cache entry
  });

  it("keys on roles and every filter, not just the user", async () => {
    const { svc, db } = setup();
    await svc.overview({}, manager);
    await svc.overview({}, { ...manager, roles: ["AGENT"] });
    await svc.overview({ priority: "HIGH" }, manager);
    await svc.overview({ teamId: "t1" }, manager);
    await svc.overview({ status: "OPEN" }, manager);
    await svc.overview({ days: "7" }, manager);
    // Manager calls use 4 $queryRaw (teamWorkload uses db.team.findMany, not $queryRaw).
    // The AGENT-role call uses 5 $queryRaw (teamWorkload uses $queryRaw for non-all visibility).
    // 5 manager calls × 4 + 1 agent call × 5 = 25.
    expect(db.$queryRaw.mock.calls.length).toBe(25);
  });

  it("disables the cache when the TTL is 0", async () => {
    process.env.ANALYTICS_CACHE_TTL_MS = "0";
    const { svc, db } = setup();
    await svc.overview({}, manager);
    await svc.overview({}, manager);
    // 2 manager calls × 4 $queryRaw each, no caching
    expect(db.$queryRaw.mock.calls.length).toBe(8);
  });

  it("recomputes when a cached entry is corrupt", async () => {
    setSharedState(new MemoryState());
    const state = new MemoryState();
    setSharedState(state);
    const { svc, db } = setup();
    await svc.overview({}, manager);
    const key = [...(state as any).map.keys()][0];
    await state.set(key, "{not json", 15000);
    const calls = db.$queryRaw.mock.calls.length;
    await expect(svc.overview({}, manager)).resolves.toMatchObject({ total: 100 });
    expect(db.$queryRaw.mock.calls.length).toBeGreaterThan(calls);
  });

  it("coalesces concurrent misses for the same key into one computation", async () => {
    const { svc, db } = setup();
    await Promise.all([svc.overview({ days: "30" }, manager), svc.overview({ days: "30" }, manager), svc.overview({ days: "30" }, manager)]);
    // One computation shared by all three callers = 4 raw queries for managers (aggregate, trend, breakdown, agent workload; teamWorkload uses db.team.findMany).
    expect(db.$queryRaw.mock.calls.length).toBe(4);
  });

  it("does not cache a failed computation and clears it from the in-flight map", async () => {
    let fail = true;
    const { svc } = setup({
      $queryRaw: jest.fn(async (strings: any) => {
        if (fail) throw new Error("db down");
        const sql = Array.isArray(strings) ? strings.join(" ") : String(strings);
        if (sql.includes("date_trunc")) return [];
        return [aggRow];
      }),
    });
    await expect(svc.overview({}, manager)).rejects.toThrow("db down");
    fail = false;
    await expect(svc.overview({}, manager)).resolves.toMatchObject({ total: 100 });
  });

  it("records cache hit and coalesced lookups in metrics", async () => {
    const { svc } = setup();
    const hits = () => metrics.value("analytics_cache_lookups_total", { result: "hit" }) ?? 0;
    const coalesced = () => metrics.value("analytics_cache_lookups_total", { result: "coalesced" }) ?? 0;
    const h0 = hits(), c0 = coalesced();
    await Promise.all([svc.overview({}, manager), svc.overview({}, manager)]);
    await svc.overview({}, manager);
    expect(coalesced()).toBe(c0 + 1);
    expect(hits()).toBe(h0 + 1);
  });
});
