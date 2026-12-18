import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../prisma.service";

/**
 * Data-retention cleanup (10/10 Phase 3) — policy in docs/retention.md.
 * Daily job deleting aged operational rows in bounded chunks (1000/run/table):
 * expired tokens, old login history, read notifications, AI conversations,
 * stale non-accepted predictions, SLA events, incident history of long-deleted
 * incidents, and expired idempotency reservations (also swept on begin()).
 * AuditLog is NEVER auto-deleted here (compliance record — archive via dump).
 * Disable with RETENTION_DISABLED=1.
 */
export const RETENTION_DAYS = {
  refreshToken: 30,        // after expiry
  passwordResetToken: 30,  // after expiry
  loginHistory: 180,
  notificationRead: 90,    // after readAt; unread notifications are kept
  aiConversation: 180,
  aiPredictionUnaccepted: 180,
  slaEvent: 365,
  incidentHistoryAfterSoftDelete: 365,
} as const;

const DAY = 864e5;
const CHUNK = 1000;
const MAX_ROUNDS = 10;

@Injectable()
export class RetentionService implements OnModuleInit, OnModuleDestroy {
  private timer: any;
  private bootTimer: any;
  private readonly logger = new Logger("Retention");
  constructor(private db: PrismaService) {}

  onModuleInit() {
    if (process.env.RETENTION_DISABLED === "1") { this.logger.warn("retention cleanup disabled via RETENTION_DISABLED=1"); return; }
    this.timer = setInterval(() => { this.runOnce().catch(e => this.logger.error(`retention run failed: ${e?.message || e}`)); }, DAY);
    this.timer.unref?.();
    // First sweep shortly after boot so fresh deploys converge without waiting a day.
    this.bootTimer = setTimeout(() => { this.runOnce().catch(() => {}); }, 60_000);
    this.bootTimer.unref?.();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); if (this.bootTimer) clearTimeout(this.bootTimer); }

  private async deleteChunked(label: string, findIds: () => Promise<{ id: string }[]>, remove: (ids: string[]) => Promise<any>, results: Record<string, number>) {
    let total = 0;
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const rows = await findIds();
      if (!rows.length) break;
      const ids = rows.map(r => r.id);
      await remove(ids);
      total += ids.length;
      if (ids.length < CHUNK) break;
    }
    if (total) results[label] = total;
    return total;
  }

  async runOnce(now = new Date()): Promise<Record<string, number>> {
    const results: Record<string, number> = {};
    const ago = (days: number) => new Date(now.getTime() - days * DAY);
    await this.deleteChunked("refreshToken", async () => this.db.refreshToken.findMany({ where: { expiresAt: { lt: ago(RETENTION_DAYS.refreshToken) } }, select: { id: true }, take: CHUNK }),
      (ids) => this.db.refreshToken.deleteMany({ where: { id: { in: ids } } }), results);
    await this.deleteChunked("passwordResetToken", async () => this.db.passwordResetToken.findMany({ where: { expiresAt: { lt: ago(RETENTION_DAYS.passwordResetToken) } }, select: { id: true }, take: CHUNK }),
      (ids) => this.db.passwordResetToken.deleteMany({ where: { id: { in: ids } } }), results);
    await this.deleteChunked("loginHistory", async () => this.db.loginHistory.findMany({ where: { createdAt: { lt: ago(RETENTION_DAYS.loginHistory) } }, select: { id: true }, take: CHUNK }),
      (ids) => this.db.loginHistory.deleteMany({ where: { id: { in: ids } } }), results);
    await this.deleteChunked("notification", async () => this.db.notification.findMany({ where: { readAt: { lt: ago(RETENTION_DAYS.notificationRead) } }, select: { id: true }, take: CHUNK }),
      (ids) => this.db.notification.deleteMany({ where: { id: { in: ids } } }), results);
    await this.deleteChunked("aiConversation", async () => this.db.aIConversation.findMany({ where: { createdAt: { lt: ago(RETENTION_DAYS.aiConversation) } }, select: { id: true }, take: CHUNK }),
      (ids) => this.db.aIConversation.deleteMany({ where: { id: { in: ids } } }), results);
    await this.deleteChunked("aiPrediction", async () => this.db.aIPrediction.findMany({ where: { status: { not: "ACCEPTED" }, createdAt: { lt: ago(RETENTION_DAYS.aiPredictionUnaccepted) } }, select: { id: true }, take: CHUNK }),
      (ids) => this.db.aIPrediction.deleteMany({ where: { id: { in: ids } } }), results);
    await this.deleteChunked("slaEvent", async () => this.db.sLAEvent.findMany({ where: { createdAt: { lt: ago(RETENTION_DAYS.slaEvent) } }, select: { id: true }, take: CHUNK }),
      (ids) => this.db.sLAEvent.deleteMany({ where: { id: { in: ids } } }), results);
    await this.deleteChunked("incidentHistory", async () => this.db.incidentHistory.findMany({ where: { incident: { deletedAt: { lt: ago(RETENTION_DAYS.incidentHistoryAfterSoftDelete) } } }, select: { id: true }, take: CHUNK }),
      (ids) => this.db.incidentHistory.deleteMany({ where: { id: { in: ids } } }), results);
    await this.db.idempotencyKey.deleteMany({ where: { expiresAt: { lt: now } } }).then(r => { if (r.count) results.idempotencyKey = r.count; }).catch(() => {});

    if (Object.keys(results).length) this.logger.log(`retention sweep: ${JSON.stringify(results)}`);
    return results;
  }
}
