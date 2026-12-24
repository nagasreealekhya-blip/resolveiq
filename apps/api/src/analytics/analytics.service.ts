import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma.service";
import { JwtUser, isManager } from "../common/auth";
import { SnapshotDto } from "../common/dtos";
import { getSharedState } from "../common/shared-state";
import { metrics } from "../common/metrics";
import { publicUserSelect } from "../common/sanitize";
import { range } from "./analytics.utils";
import { AuditService } from "../common/helpers";

/**
 * Who may see which incidents in analytics. Mirrors the incident list rule
 * (incidents.service.ts): employee = own reports; agent = own assigned/reported,
 * own teams and the untriaged pool; manager/admin = everything.
 */
type Visibility = { all: boolean; reporterId?: string; agentId?: string; teamIds?: string[] };

/**
 * Analytics aggregates in SQL (10/10 Phase 3). Previously overview() loaded
 * every in-range incident into memory and scorecards() ran one findMany per
 * agent; EXPLAIN on a 100k-row dataset showed the DB scan itself is fine
 * (createdAt index) — the cost was row transfer + JS filtering. Both endpoints
 * now compute counts/averages/compliance/trend in one aggregated query each.
 */
@Injectable() export class AnalyticsService {
  constructor(private db: PrismaService, private audit: AuditService) {}

  /**
   * In-flight overview computations by cache key (single-flight). Under a
   * concurrent miss burst every request would otherwise recompute the same
   * aggregates in parallel; measured at 100 concurrent users the cache still
   * averaged ~1 s per analytics request because all misses started together.
   * Process-local: with several API instances each still computes once.
   */
  private readonly inflightOverview = new Map<string, Promise<any>>();

  /** Resolve the caller's incident visibility once per request; every query below reuses it. */
  private async visibility(u?: JwtUser): Promise<Visibility> {
    if (!u?.sub) return { all: true }; // internal/system caller
    if (isManager(u)) return { all: true };
    if (u.roles?.includes("AGENT")) {
      const rows = await this.db.teamMember.findMany({ where: { userId: u.sub }, select: { teamId: true } });
      return { all: false, agentId: u.sub, teamIds: rows.map(r => r.teamId) };
    }
    return { all: false, reporterId: u.sub };
  }

  /** The same rule as raw SQL for the aggregate queries. */
  private visibilitySql(v: Visibility) {
    if (v.all) return null;
    if (v.reporterId) return Prisma.sql`"reporterId" = ${v.reporterId}`;
    const parts = [Prisma.sql`"assigneeId" = ${v.agentId}`, Prisma.sql`"reporterId" = ${v.agentId}`, Prisma.sql`("assigneeId" IS NULL AND "teamId" IS NULL)`];
    if (v.teamIds?.length) parts.push(Prisma.sql`"teamId" IN (${Prisma.join(v.teamIds)})`);
    return Prisma.join(parts, " OR ");
  }

  /** The same rule as a Prisma `where` fragment for groupBy/findMany. */
  private visibilityWhere(v: Visibility) {
    if (v.all) return {};
    if (v.reporterId) return { reporterId: v.reporterId };
    const OR: any[] = [{ assigneeId: v.agentId }, { reporterId: v.agentId }, { assigneeId: null, teamId: null }];
    if (v.teamIds?.length) OR.push({ teamId: { in: v.teamIds } });
    return { OR };
  }

  /** Shared WHERE for a range/team/priority/status filter (+ caller visibility). */
  private baseWhere(q: any, v: Visibility, from: Date, to: Date) {
    const conds = [
      Prisma.sql`"deletedAt" IS NULL`,
      // Prisma stores JS Dates as UTC wall-time in timestamp columns; raw params arrive as timestamptz,
      // so cast to timestamp AT TIME ZONE 'UTC' to keep identical boundaries to the ORM queries.
      Prisma.sql`"createdAt" >= (${from}::timestamptz AT TIME ZONE 'UTC')`,
      Prisma.sql`"createdAt" <= (${to}::timestamptz AT TIME ZONE 'UTC')`,
    ];
    if (q.teamId) conds.push(Prisma.sql`"teamId" = ${q.teamId}`);
    if (q.priority) conds.push(Prisma.sql`"priority" = ${q.priority}::"Priority"`);
    if (q.status) conds.push(Prisma.sql`"status" = ${q.status}::"IncidentStatus"`);
    const vis = this.visibilitySql(v);
    if (vis) conds.push(Prisma.sql`(${vis})`);
    return Prisma.join(conds, " AND ");
  }
  private baseObject(q: any, v: Visibility, from: Date, to: Date) {
    const base: any = { deletedAt: null, createdAt: { gte: from, lte: to }, ...(q.teamId ? { teamId: q.teamId } : {}), ...(q.priority ? { priority: q.priority } : {}), ...(q.status ? { status: q.status } : {}) };
    const scope = this.visibilityWhere(v);
    if (scope.OR) base.OR = scope.OR; else if (scope.reporterId) base.reporterId = scope.reporterId;
    return base;
  }

  async overview(q: any, u: JwtUser) {
    // Short-TTL cache (Redis-backed when configured, else in-memory): the dashboard is
    // read-heavy and the aggregates are the slowest endpoint. Staleness is bounded by the
    // TTL only - there is no cross-service invalidation, which is a deliberate trade-off.
    // The key carries the caller AND every filter, so one user's scoped result can never
    // be served to another (roles change the visibility rule, so they are in the key too).
    const ttl = parseInt(process.env.ANALYTICS_CACHE_TTL_MS ?? "15000");
    const state = ttl > 0 ? getSharedState() : null;
    const key = state ? `analytics:overview:v1:${u.sub}:${[...(u.roles ?? [])].sort().join(",")}:${JSON.stringify({ from: q.from, to: q.to, days: q.days, teamId: q.teamId, priority: q.priority, status: q.status })}` : "";
    if (state) {
      const hit = await state.get(key);
      if (hit) {
        try {
          metrics.counter("analytics_cache_lookups_total", "Overview cache lookups by result", { result: "hit" });
          return JSON.parse(hit);
        } catch { /* corrupt entry: fall through and recompute */ }
      }
    }
    if (!state) return this.computeOverview(q, u);
    // Single-flight: concurrent misses for the same key share one computation.
    const running = this.inflightOverview.get(key);
    if (running) { metrics.counter("analytics_cache_lookups_total", "Overview cache lookups by result", { result: "coalesced" }); return running; }
    metrics.counter("analytics_cache_lookups_total", "Overview cache lookups by result", { result: "miss" });
    const pending = this.computeOverview(q, u)
      .then(async result => { await state.set(key, JSON.stringify(result), ttl); return result; })
      .finally(() => { this.inflightOverview.delete(key); });
    this.inflightOverview.set(key, pending);
    return pending;
  }

  /** One raw SQL query that replaces three Prisma groupBy calls (priority, status, category). Category names are looked up separately (small table). */
  private async breakdown(q: any, v: Visibility, from: Date, to: Date) {
    const where = this.baseWhere(q, v, from, to);
    const rows = await this.db.$queryRaw<any[]>`
      SELECT 'priority' AS dimension, "priority"::text AS key, count(*)::int AS count
      FROM "Incident" WHERE ${where} AND "deletedAt" IS NULL GROUP BY "priority"
      UNION ALL
      SELECT 'status' AS dimension, "status"::text AS key, count(*)::int AS count
      FROM "Incident" WHERE ${where} AND "deletedAt" IS NULL GROUP BY "status"
      UNION ALL
      SELECT 'category' AS dimension, "categoryId"::text AS key, count(*)::int AS count
      FROM "Incident" WHERE ${where} AND "deletedAt" IS NULL AND "categoryId" IS NOT NULL GROUP BY "categoryId"`;
    const cats = await this.db.incidentCategory.findMany({ select: { id: true, name: true } });
    const catMap = new Map(cats.map(c => [c.id, c.name]));
    const byPriority: { priority: string; _count: number }[] = [];
    const byStatus: { status: string; _count: number }[] = [];
    const byCategory: { category: string; count: number }[] = [];
    for (const r of rows) {
      const count = Number(r.count);
      if (r.dimension === "priority") byPriority.push({ priority: r.key, _count: count });
      else if (r.dimension === "status") byStatus.push({ status: r.key, _count: count });
      else byCategory.push({ category: catMap.get(r.key) ?? "Uncategorized", count });
    }
    return { byPriority, byStatus, byCategory };
  }

  /** One raw SQL query that replaces two groupBy calls (open + resolved per agent). */
  private async agentWorkload(q: any, v: Visibility, from: Date, to: Date) {
    const vis = this.visibilitySql(v);
    const rows = await this.db.$queryRaw<any[]>`
      SELECT "assigneeId" AS id,
        count(*) FILTER (WHERE "status" NOT IN ('RESOLVED','CLOSED')) AS open_n,
        count(*) FILTER (WHERE "status" IN ('RESOLVED','CLOSED') AND "createdAt" >= (${from}::timestamptz AT TIME ZONE 'UTC') AND "createdAt" <= (${to}::timestamptz AT TIME ZONE 'UTC')) AS res_n
      FROM "Incident"
      WHERE "deletedAt" IS NULL AND "assigneeId" IS NOT NULL ${vis ? Prisma.sql`AND (${vis})` : Prisma.empty}
      GROUP BY "assigneeId"`;
    const workload: { agentId: string; agent: string; assigned: number; resolved: number }[] = [];
    // Only fetch agent names for agents that actually have visible incidents.
    const agentIds = rows.map(r => r.id);
    if (agentIds.length) {
      const agents = await this.db.user.findMany({ where: { id: { in: agentIds } }, select: { id: true, firstName: true, lastName: true } });
      const nameMap = new Map(agents.map(a => [a.id, `${a.firstName} ${a.lastName}`]));
      for (const r of rows) {
        workload.push({ agentId: r.id, agent: nameMap.get(r.id) ?? r.id, assigned: Number(r.open_n ?? 0), resolved: Number(r.res_n ?? 0) });
      }
    }
    return workload;
  }

  /** Team workload: only teams referenced by visible incidents. */
  private async teamWorkload(q: any, v: Visibility, from: Date, to: Date) {
    if (v.all) {
      const teams = await this.db.team.findMany({ select: { id: true, name: true, _count: { select: { incidents: true } } } });
      return teams.map(t => ({ id: t.id, name: t.name, _count: { incidents: (t._count as any)?.incidents ?? 0 } }));
    }
    const counts = await this.db.$queryRaw<any[]>`
      SELECT "teamId" AS id, count(*)::int AS n
      FROM "Incident" WHERE "deletedAt" IS NULL AND "teamId" IS NOT NULL ${Prisma.sql`AND (${this.visibilitySql(v)})`}
      GROUP BY "teamId"`;
    if (!counts.length) return [];
    const teamIds = counts.map(r => r.id);
    const teams = await this.db.team.findMany({ where: { id: { in: teamIds } }, select: { id: true, name: true } });
    const countMap = new Map(counts.map(r => [r.id, Number(r.n)]));
    return teams.map(t => ({ id: t.id, name: t.name, _count: { incidents: countMap.get(t.id) ?? 0 } }));
  }

  private async computeOverview(q: any, u: JwtUser) {
    const { from, to } = range(q);
    const v = await this.visibility(u);
    const where = this.baseWhere(q, v, from, to);
    // One combined aggregate + one trend query + three small breakdown queries run in parallel.
    const [aggRows, trendRows, breakdown, workload, teamWork, recent] = await Promise.all([
      this.db.$queryRaw<any[]>`
        SELECT
          count(*)                                                              AS total,
          count(*) FILTER (WHERE "status" IN ('OPEN','ASSIGNED','IN_PROGRESS','PENDING','REOPENED')) AS open,
          count(*) FILTER (WHERE "priority" = 'CRITICAL' AND "status" NOT IN ('RESOLVED','CLOSED'))    AS critical,
          count(*) FILTER (WHERE "status" = 'RESOLVED')                         AS resolved,
          count(*) FILTER (WHERE "status" = 'CLOSED')                           AS closed,
          count(*) FILTER (WHERE "resolvedAt" IS NOT NULL AND "resolutionDueAt" IS NOT NULL) AS with_due,
          count(*) FILTER (WHERE "resolvedAt" IS NOT NULL AND "resolutionDueAt" IS NOT NULL AND "resolvedAt" <= "resolutionDueAt") AS within_due,
          count(*) FILTER (WHERE "resolvedAt" IS NULL AND "resolutionDueAt" < (now() AT TIME ZONE 'UTC')) AS overdue,
          avg(EXTRACT(EPOCH FROM ("respondedAt" - "createdAt")) / 60) FILTER (WHERE "resolvedAt" IS NOT NULL AND "respondedAt" IS NOT NULL) AS avg_resp,
          avg(EXTRACT(EPOCH FROM ("resolvedAt" - "createdAt")) / 60) FILTER (WHERE "resolvedAt" IS NOT NULL) AS avg_res
        FROM "Incident" WHERE ${where}`,
      this.db.$queryRaw<any[]>`
        SELECT to_char(date_trunc('day', "createdAt"), 'YYYY-MM-DD') AS date, count(*)::int AS count
        FROM "Incident" WHERE ${where} GROUP BY 1 ORDER BY 1`,
      this.breakdown(q, v, from, to),
      this.agentWorkload(q, v, from, to),
      this.teamWorkload(q, v, from, to),
      this.db.incidentHistory.findMany({ where: v.all ? {} : { incident: this.visibilityWhere(v) }, orderBy: { createdAt: "desc" }, take: 10, include: { actor: { select: { firstName: true, lastName: true } }, incident: { select: { id: true, title: true } } } }),
    ]);
    const a: any = aggRows[0] || {};
    const total = Number(a.total ?? 0), resolved = Number(a.resolved ?? 0), closed = Number(a.closed ?? 0);
    const withDue = Number(a.with_due ?? 0), within = Number(a.within_due ?? 0);
    const trendArr = trendRows.map((r: any) => ({ date: r.date, count: Number(r.count) }));
    return {
      total, open: Number(a.open ?? 0), critical: Number(a.critical ?? 0), resolved, resolvedPlusClosed: resolved + closed, overdue: Number(a.overdue ?? 0),
      slaCompliance: withDue ? +(within / withDue * 100).toFixed(2) : 100,
      avgResponseMinutes: a.avg_resp != null ? +Number(a.avg_resp).toFixed(1) : null,
      avgResolutionMinutes: a.avg_res != null ? +Number(a.avg_res).toFixed(1) : null,
      byPriority: breakdown.byPriority, byStatus: breakdown.byStatus, byCategory: breakdown.byCategory, trend: trendArr, agentWorkload: workload, teamWorkload: teamWork, recentActivity: recent,
      definitions: { slaCompliance: "resolved incidents with resolvedAt <= resolutionDueAt ÷ resolved with deadline ×100", avgResponse: "respondedAt-createdAt for resolved incidents (minutes)", avgResolution: "resolvedAt-createdAt (minutes)" },
    };
  }

  performance(q: any, u?: JwtUser) { return this.overview(q, (u || {}) as any); }

  async scorecards(q: any, u?: JwtUser) {
    const { from, to } = range(q);
    const v = await this.visibility(u);
    // Non-managers only get cards for agents they may see: themselves or members of their own teams.
    const agentWhere: any = { userRoles: { some: { role: { name: { in: ["AGENT", "MANAGER"] } } } } };
    if (!v.all) {
      if (v.reporterId) agentWhere.id = v.reporterId;
      else {
        const members = v.teamIds?.length ? await this.db.teamMember.findMany({ where: { teamId: { in: v.teamIds } }, select: { userId: true } }) : [];
        agentWhere.id = { in: [...new Set([v.agentId!, ...members.map((m: any) => m.userId)])] };
      }
    }
    const agents = await this.db.user.findMany({ where: agentWhere, select: { id: true, firstName: true, lastName: true, email: true } });
    const vis = this.visibilitySql(v);
    // One grouped aggregate for all agents (was: one findMany per agent + JS filtering).
    const rows = await this.db.$queryRaw<any[]>`
      SELECT "assigneeId",
        count(*)                                                                                    AS total,
        count(*) FILTER (WHERE "resolvedAt" IS NOT NULL)                                            AS resolved_n,
        avg(EXTRACT(EPOCH FROM ("respondedAt" - "createdAt")) / 60) FILTER (WHERE "resolvedAt" IS NOT NULL AND "respondedAt" IS NOT NULL) AS avg_resp,
        avg(EXTRACT(EPOCH FROM ("resolvedAt" - "createdAt")) / 60) FILTER (WHERE "resolvedAt" IS NOT NULL) AS avg_res,
        count(*) FILTER (WHERE "resolvedAt" IS NOT NULL AND "resolutionDueAt" IS NOT NULL AND "resolvedAt" <= "resolutionDueAt") AS within_n,
        count(*) FILTER (WHERE "resolvedAt" IS NOT NULL AND "resolutionDueAt" IS NOT NULL)          AS with_due_n,
        COALESCE(sum("reopenedCount"), 0)                                                           AS reopened_sum,
        count(*) FILTER (WHERE "status" NOT IN ('RESOLVED','CLOSED'))                               AS workload
      FROM "Incident"
      WHERE "assigneeId" IS NOT NULL AND "deletedAt" IS NULL AND "createdAt" >= (${from}::timestamptz AT TIME ZONE 'UTC') AND "createdAt" <= (${to}::timestamptz AT TIME ZONE 'UTC')
        ${vis ? Prisma.sql`AND (${vis})` : Prisma.empty}
      GROUP BY "assigneeId"`;
    const byAgent = new Map(rows.map((r: any) => [r.assigneeId, r]));
    const cards = agents.map(a => {
      const r: any = byAgent.get(a.id);
      const total = r ? Number(r.total) : 0, withDue = r ? Number(r.with_due_n) : 0, within = r ? Number(r.within_n) : 0;
      return {
        userId: a.id, name: `${a.firstName} ${a.lastName}`, email: a.email,
        ticketsResolved: r ? Number(r.resolved_n) : 0, total,
        avgResponseMinutes: r?.avg_resp != null ? Number(r.avg_resp) : undefined,
        avgResolutionMinutes: r?.avg_res != null ? Number(r.avg_res) : undefined,
        slaCompliance: withDue ? within / withDue * 100 : 100,
        reopenedRate: total ? Number(r.reopened_sum) / total : 0,
        workload: r ? Number(r.workload) : 0,
        note: "Raw metrics shown; complexity/workload differences not normalized — use workload alongside averages.",
      };
    });
    const savedWhere: any = v.all ? {} : v.reporterId ? { userId: v.reporterId } : { OR: [{ userId: { in: agents.map(a => a.id) } }, ...(v.teamIds?.length ? [{ teamId: { in: v.teamIds } }] : [])] };
    const saved = await this.db.serviceScorecard.findMany({ where: savedWhere, orderBy: { createdAt: "desc" }, take: 20, include: { user: { select: publicUserSelect }, team: true } });
    return { cards, saved, period: { from, to } };
  }

  async snapshot(dto: SnapshotDto, u: JwtUser, req?: any) {
    const s = await this.scorecards({ days: dto.days || 30 }, u);
    // One transaction: a partial snapshot would silently skew historical comparisons.
    const created = await this.db.$transaction(s.cards.map(c => this.db.serviceScorecard.create({ data: { userId: c.userId, periodStart: new Date(Date.now() - 30 * 864e5), periodEnd: new Date(), ticketsResolved: c.ticketsResolved, avgResponseMinutes: c.avgResponseMinutes, avgResolutionMinutes: c.avgResolutionMinutes, slaCompliance: c.slaCompliance, reopenedRate: c.reopenedRate, workload: c.workload, snapshot: c } })));
    await this.audit.log(u.sub, "SCORECARD_SNAPSHOT_CREATED", "ServiceScorecard", undefined, { count: created.length, days: dto.days || 30 }, req);
    return created;
  }
}
