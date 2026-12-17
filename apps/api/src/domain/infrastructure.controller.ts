import { Controller, Get } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma.service";
import { Permissions } from "../common/auth";

@ApiTags("infrastructure") @Controller("infrastructure") export class InfrastructureController {
  constructor(private db: PrismaService) {}
  /** Infrastructure monitoring snapshot. Guarded by `infrastructure:read` (MANAGER/SUPER_ADMIN; not employees/agents). */
  @Get("status") @Permissions("infrastructure:read")
  async status() {
    let dbOk = false;
    try { await this.db.$queryRaw`SELECT 1`; dbOk = true; } catch {}
    let ollama = false, ollamaModel: string | null = null;
    try {
      const r = await fetch((process.env.OLLAMA_URL || "http://localhost:11434") + "/api/tags");
      ollama = r.ok;
      if (r.ok) { const j: any = await r.json(); ollamaModel = (j.models || []).map((m: any) => m.name).join(", ") || null; }
    } catch {}
    const [users, openIncidents, criticalOpen, overdue, assets, risksHigh, warrantyExpiring] = await Promise.all([
      this.db.user.count({ where: { deletedAt: null } }),
      this.db.incident.count({ where: { deletedAt: null, status: { notIn: ["RESOLVED", "CLOSED"] } } }),
      this.db.incident.count({ where: { deletedAt: null, priority: "CRITICAL", status: { notIn: ["RESOLVED", "CLOSED"] } } }),
      this.db.incident.count({ where: { deletedAt: null, resolvedAt: null, resolutionDueAt: { lt: new Date() } } }),
      this.db.asset.count(),
      this.db.risk.count({ where: { status: "OPEN", riskLevel: { in: ["HIGH", "CRITICAL"] } } }),
      this.db.asset.count({ where: { warrantyUntil: { lt: new Date(Date.now() + 30 * 864e5), gt: new Date() } } }),
    ]);
    return {
      database: dbOk ? "up" : "down",
      ollama: ollama ? "up" : "down",
      ollamaModels: ollamaModel,
      aiFallback: ollama ? "provider-optional" : "heuristic-fallback-active",
      uptimeSeconds: Math.round(process.uptime()),
      memoryMb: Math.round(process.memoryUsage().rss / 1048576),
      timestamp: new Date().toISOString(),
      counts: { users, openIncidents, criticalOpen, overdueIncidents: overdue, assets, openHighRisks: risksHigh, warrantiesExpiring30d: warrantyExpiring },
    };
  }
}
