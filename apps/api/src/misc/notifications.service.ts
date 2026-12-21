import { Injectable, Optional } from "@nestjs/common";
import { Observable } from "rxjs";
import { PrismaService } from "../prisma.service";
import { JwtUser } from "../common/auth";
import { pagination, paged } from "../common/helpers";
import { NotificationStream, StreamEvent } from "../common/notification-stream";
import { UpdateNotificationPrefsDto } from "../common/dtos";

/** Notification reads/writes and per-user preferences (extracted from the controller). */
@Injectable()
export class NotificationsService {
  constructor(private db: PrismaService, @Optional() private hub?: NotificationStream) {}
  async list(q: any, u: JwtUser) {
    const p = pagination(q); const where: any = { userId: u.sub }; if (q.unread === "true") where.isRead = false;
    const [data, total] = await Promise.all([this.db.notification.findMany({ where, skip: p.skip, take: p.take, orderBy: { createdAt: "desc" } }), this.db.notification.count({ where })]);
    return { ...paged(data, total, p.page, p.limit), unread: await this.db.notification.count({ where: { userId: u.sub, isRead: false } }) };
  }
  async unreadCount(u: JwtUser) { return { unread: await this.db.notification.count({ where: { userId: u.sub, isRead: false } }) }; }
  async markRead(id: string, u: JwtUser) { return this.db.notification.updateMany({ where: { id, userId: u.sub }, data: { isRead: true, readAt: new Date() } }); }
  async markAllRead(u: JwtUser) { await this.db.notification.updateMany({ where: { userId: u.sub, isRead: false }, data: { isRead: true, readAt: new Date() } }); return { success: true }; }
  async preferences(u: JwtUser) { const preference = await this.db.notificationPreference.findUnique({ where: { userId: u.sub } }); return preference ?? { userId: u.sub, inApp: true, email: false }; }
  async updatePreferences(dto: UpdateNotificationPrefsDto, u: JwtUser) { return this.db.notificationPreference.upsert({ where: { userId: u.sub }, update: { inApp: dto.inApp, email: dto.email, preferences: dto.preferences }, create: { userId: u.sub, inApp: dto.inApp !== false, email: !!dto.email, preferences: dto.preferences } }); }
  async remove(id: string, u: JwtUser) { await this.db.notification.deleteMany({ where: { id, userId: u.sub } }); return { success: true }; }
  /** SSE stream of this user's notifications (keep-alive included by NotificationStream). */
  stream(u: JwtUser): Observable<StreamEvent> { return this.hub ? this.hub.subscribe(u.sub) : new Observable<StreamEvent>(s => { s.complete(); }); }
}
