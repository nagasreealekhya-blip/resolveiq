import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma.service";
import { JwtUser } from "../common/auth";
import { SnapshotDto } from "../common/dtos";
import { range } from "./analytics.utils";

/**
 * Analytics aggregates in SQL (10/10 Phase 3). Previously overview() loaded
 * every in-range incident into memory and scorecards() ran one findMany per
 * agent; EXPLAIN on a 100k-row dataset showed the DB scan itself is fine
 * (createdAt index) — the cost was row transfer + JS filtering. Both endpoints
 * now compute counts/averages/compliance/trend in one aggregated query each.
 */
@Injectable() export class AnalyticsService {
  constructor(private db: PrismaService) {}

  /** True for employees without a staff role: every dashboard query is scoped to their own reported incidents. */
  private selfScoped(u: JwtUser) {
    return !!u?.roles?.includes("EMPLOYEE") && !u.roles.includes("AGENT") && !u.roles.includes("MANAGER") && !u.roles.includes("SUPER_ADMIN");
  }

  /** Shared WHERE for a range/team/priority/status filter (+ employee self-scope). */
  private baseWhere(q: any, u: JwtUser, from: Date, to: Date) {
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
    // Employees see only their own reported incidents on dashboard metrics
    if (this.selfScoped(u)) conds.push(Prisma.sql`"reporterId" = ${u.sub}`);
    return Prisma.join(conds, " AND ");
  }
  private baseObject(q: any, u: JwtUser, from: Date, to: Date) {
    const base: any = { deletedAt: null, createdAt: { gte: from, lte: to }, ...(q.teamId ? { teamId: q.teamId } : {}), ...(q.priority ? { priority: q.priority } : {}), ...(q.status ? { status: q.status } : {}) };
    if (this.selfScoped(u)) base.reporterId = u.sub;
    return base;
  }

  async overview(q: any, u: JwtUser) {
    const { from, to } = range(q);
    const base = this.baseObject(q, u, from, to);
    const where = this.baseWhere(q, u, from, to);
    const [aggRows, trendRows] = await Promise.all([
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
    ]);
    const a: any = aggRows[0] || {};
    const total = Number(a.total ?? 0), resolved = Number(a.resolved ?? 0), closed = Number(a.closed ?? 0);
    const withDue = Number(a.with_due ?? 0), within = Number(a.within_due ?? 0);
    const trendArr = trendRows.map((r: any) => ({ date: r.date, count: Number(r.count) }));

    const [byPriority, byStatus, byCategoryRaw] = await Promise.all([
      this.db.incident.groupBy({ by: ["priority"], where: base, _count: true }),
      this.db.incident.groupBy({ by: ["status"], where: base, _count: true }),
      this.db.incident.groupBy({ by: ["categoryId"], where: base, _count: true }),
    ]);
    const cats = await this.db.incidentCategory.findMany();
    const byCategory = byCategoryRaw.map(r => ({ category: cats.find(c => c.id === r.categoryId)?.name || "Uncategorized", count: (r._count as any) }));

    const self = this.selfScoped(u);
    const agentWork = await this.db.user.findMany({ where: { userRoles: { some: { role: { name: "AGENT" } } } }, select: { id: true, firstName: true, lastName: true } });
    // Aggregated workload (2 groupBy queries instead of 2N counts); employees only see their own incidents.
    const ownScope = self ? { reporterId: u.sub } : {};
    const [openByAgent, resByAgent] = await Promise.all([
      this.db.incident.groupBy({ by: ["assigneeId"], where: { deletedAt: null, status: { notIn: ["RESOLVED", "CLOSED"] }, assigneeId: { not: null }, ...ownScope }, _count: true }),
      this.db.incident.groupBy({ by: ["assigneeId"], where: { status: { in: ["RESOLVED", "CLOSED"] }, createdAt: { gte: from, lte: to }, assigneeId: { not: null }, ...ownScope }, _count: true }),
    ]);
    const openMap = new Map(openByAgent.map(r => [r.assigneeId, (r._count as any)])); const resMap = new Map(resByAgent.map(r => [r.assigneeId, (r._count as any)]));
    const workload = agentWork.map(a2 => ({ agent: `${a2.firstName} ${a2.lastName}`, agentId: a2.id, assigned: openMap.get(a2.id) || 0, resolved: resMap.get(a2.id) || 0 }))
      .filter(w => !self || w.assigned > 0 || w.resolved > 0); // don't reveal which agents exist/work, only those on my incidents
    let teamWork;
    if (self) {
      // Only teams of the employee's own incidents, with counts limited to those incidents.
      const myTeamCounts = await this.db.incident.groupBy({ by: ["teamId"], where: { deletedAt: null, reporterId: u.sub, teamId: { not: null } }, _count: { _all: true } });
      const countMap = new Map(myTeamCounts.map(r => [r.teamId, r._count._all]));
      const teams = await this.db.team.findMany({ where: { id: { in: [...countMap.keys()] as string[] } }, select: { id: true, name: true } });
      teamWork = teams.map(t => ({ id: t.id, name: t.name, _count: { incidents: countMap.get(t.id) || 0 } }));
    } else {
      teamWork = await this.db.team.findMany({ select: { id: true, name: true, _count: { select: { incidents: true } } } });
    }
    const recent = await this.db.incidentHistory.findMany({ where: self ? { incident: { reporterId: u.sub } } : {}, orderBy: { createdAt: "desc" }, take: 10, include: { actor: { select: { firstName: true, lastName: true } }, incident: { select: { id: true, title: true } } } });
    return {
      total, open: Number(a.open ?? 0), critical: Number(a.critical ?? 0), resolved, resolvedPlusClosed: resolved + closed, overdue: Number(a.overdue ?? 0),
      slaCompliance: withDue ? +(within / withDue * 100).toFixed(2) : 100,
      avgResponseMinutes: a.avg_resp != null ? +Number(a.avg_resp).toFixed(1) : null,
      avgResolutionMinutes: a.avg_res != null ? +Number(a.avg_res).toFixed(1) : null,
      byPriority, byStatus, byCategory, trend: trendArr, agentWorkload: workload, teamWorkload: teamWork, recentActivity: recent,
      definitions: { slaCompliance: "resolved incidents with resolvedAt <= resolutionDueAt ÷ resolved with deadline ×100", avgResponse: "respondedAt-createdAt for resolved incidents (minutes)", avgResolution: "resolvedAt-createdAt (minutes)" },
    };
  }

  performance(q: any) { return this.overview(q, {} as any); }

  async scorecards(q: any) {
    const { from, to } = range(q);
    const agents = await this.db.user.findMany({ where: { userRoles: { some: { role: { name: { in: ["AGENT", "MANAGER"] } } } } }, select: { id: true, firstName: true, lastName: true, email: true } });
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
    const saved = await this.db.serviceScorecard.findMany({ orderBy: { createdAt: "desc" }, take: 20, include: { user: true, team: true } });
    return { cards, saved, period: { from, to } };
  }

  async snapshot(dto: SnapshotDto, _u: JwtUser) {
    const s = await this.scorecards({ days: dto.days || 30 });
    const created: any[] = [];
    for (const c of s.cards) created.push(await this.db.serviceScorecard.create({ data: { userId: c.userId, periodStart: new Date(Date.now() - 30 * 864e5), periodEnd: new Date(), ticketsResolved: c.ticketsResolved, avgResponseMinutes: c.avgResponseMinutes, avgResolutionMinutes: c.avgResolutionMinutes, slaCompliance: c.slaCompliance, reopenedRate: c.reopenedRate, workload: c.workload, snapshot: c } }));
    return created;
  }
}
