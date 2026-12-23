import { Injectable, BadRequestException, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma.service";
import { JwtUser } from "../common/auth";
import { pagination, paged, AuditService, slaDeadlines, upcomingHolidayKeys, versionWhere, conflictOrThrow } from "../common/helpers";
import { CreateHolidayDto, CreateSlaPolicyDto, UpdateHolidayDto, UpdateSlaPolicyDto } from "../common/dtos";

/**
 * SLA policy/holiday/breach/compliance rules (extracted from SlaController,
 * 10/10 Phase 2). Deadline recomputation reuses the shared business-hours
 * calculator so holidays are honoured identically everywhere.
 */
@Injectable()
export class SlaService {
  constructor(private db: PrismaService, private audit: AuditService) {}

  async policies(q: any = {}) { const p = pagination(q); const [data, total] = await Promise.all([this.db.sLAPolicy.findMany({ skip: p.skip, take: p.take, include: { category: true }, orderBy: { createdAt: "asc" } }), this.db.sLAPolicy.count()]); return paged(data, total, p.page, p.limit); }
  async createPolicy(dto: CreateSlaPolicyDto, u: JwtUser, req: any) {
    const p = await this.db.sLAPolicy.create({ data: { name: dto.name, description: dto.description, priority: (dto.priority || null) as any, categoryId: dto.categoryId || null, responseMinutes: +dto.responseMinutes, resolutionMinutes: +dto.resolutionMinutes, businessHoursOnly: !!dto.businessHoursOnly, timezone: dto.timezone || "Asia/Kolkata", isActive: dto.isActive !== false } });
    await this.audit.log(u.sub, "SLA_POLICY_CREATED", "SLAPolicy", p.id, { name: p.name }, req); return p;
  }
  async updatePolicy(id: string, dto: UpdateSlaPolicyDto, u?: JwtUser, req?: any) {
    const d: any = {}; for (const k of ["name", "description", "priority", "categoryId", "timezone", "isActive"]) if ((dto as any)[k] !== undefined) d[k] = (dto as any)[k];
    if (dto.responseMinutes !== undefined) d.responseMinutes = +dto.responseMinutes;
    if (dto.resolutionMinutes !== undefined) d.resolutionMinutes = +dto.resolutionMinutes;
    if (dto.businessHoursOnly !== undefined) d.businessHoursOnly = !!dto.businessHoursOnly;
    const p = await this.db.sLAPolicy.update({ where: { id }, data: d });
    if (u) await this.audit.log(u.sub, "SLA_POLICY_UPDATED", "SLAPolicy", id, d, req);
    return p;
  }
  async deletePolicy(id: string, u?: JwtUser, req?: any) { await this.db.sLAPolicy.delete({ where: { id } }); if (u) await this.audit.log(u.sub, "SLA_POLICY_DELETED", "SLAPolicy", id, null, req); return { success: true }; }

  async breaches(q: any) {
    const { skip, take, page, limit } = pagination(q); const where: any = { type: { in: ["RESPONSE_BREACH", "RESOLUTION_BREACH"] } };
    const [data, total] = await Promise.all([this.db.sLAEvent.findMany({ where, skip, take, orderBy: { createdAt: "desc" }, include: { incident: true, policy: true } }), this.db.sLAEvent.count({ where })]);
    return paged(data, total, page, limit);
  }
  async compliance() {
    // Aggregate in the database instead of streaming every resolved incident into Node.
    const [row] = await this.db.$queryRaw<{ due: bigint; ok: bigint }[]>`
      SELECT count(*) AS due,
             count(*) FILTER (WHERE "resolvedAt" <= "resolutionDueAt") AS ok
      FROM "Incident"
      WHERE "resolutionDueAt" IS NOT NULL AND "resolvedAt" IS NOT NULL AND "deletedAt" IS NULL`;
    const due = Number(row?.due ?? 0), ok = Number(row?.ok ?? 0);
    return { resolvedWithDeadline: due, withinDeadline: ok, compliance: due ? +(ok / due * 100).toFixed(2) : 100 };
  }

  async holidays(q: any = {}) { const p = pagination(q); const [data, total] = await Promise.all([this.db.holiday.findMany({ skip: p.skip, take: p.take, orderBy: { date: "asc" } }), this.db.holiday.count()]); return paged(data, total, p.page, p.limit); }
  async createHoliday(dto: CreateHolidayDto, u: JwtUser, req: any) {
    const h = await this.db.holiday.create({ data: { date: new Date(dto.date), name: dto.name, region: dto.region || process.env.SLA_REGION || "IN" } });
    await this.audit.log(u.sub, "HOLIDAY_CREATED", "Holiday", h.id, { date: dto.date, name: dto.name }, req); return h;
  }
  async updateHoliday(id: string, dto: UpdateHolidayDto, u?: JwtUser, req?: any) {
    const h = await this.db.holiday.update({ where: { id }, data: { ...(dto.date ? { date: new Date(dto.date) } : {}), name: dto.name, region: dto.region } });
    if (u) await this.audit.log(u.sub, "HOLIDAY_UPDATED", "Holiday", id, { name: h?.name }, req);
    return h;
  }
  async deleteHoliday(id: string, u?: JwtUser, req?: any) { await this.db.holiday.delete({ where: { id } }); if (u) await this.audit.log(u.sub, "HOLIDAY_DELETED", "Holiday", id, null, req); return { success: true }; }

  async recalc(id: string, u?: JwtUser, req?: any) {
    const inc = await this.db.incident.findUnique({ where: { id } }); if (!inc) throw new NotFoundException();
    const policy = inc.slaPolicyId ? await this.db.sLAPolicy.findUnique({ where: { id: inc.slaPolicyId } }) : null;
    if (!policy) throw new BadRequestException("No SLA policy on incident");
    let upd;
    try { upd = await this.db.incident.update({ where: { id, ...versionWhere(inc) }, data: { ...slaDeadlines(policy, inc.createdAt, await upcomingHolidayKeys(this.db, inc.createdAt)), version: { increment: 1 } } }); }
    catch (e) { conflictOrThrow(e); }
    if (u) await this.audit.log(u.sub, "SLA_RECALCULATED", "Incident", id, { policyId: policy.id }, req);
    return upd;
  }
}
