import { Controller, Get, Patch, Delete, Body, Param, Query, Sse } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";
import { UpdateNotificationPrefsDto } from "../common/dtos";
import { NotificationsService } from "./notifications.service";

@ApiTags("notifications") @Controller("notifications") export class NotificationsController {
  constructor(private notifications: NotificationsService) {}
  @Get() @Permissions("notifications:read") list(@Query() q: any, @CurrentUser() u: JwtUser) { return this.notifications.list(q, u); }
  @Get("unread-count") @Permissions("notifications:read") count(@CurrentUser() u: JwtUser) { return this.notifications.unreadCount(u); }
  /** Server-sent events: the web client listens here and falls back to polling when the stream is unavailable. */
  @Sse("stream") @Permissions("notifications:read") stream(@CurrentUser() u: JwtUser) { return this.notifications.stream(u); }
  @Patch(":id/read") @Permissions("notifications:read") read(@Param("id") id: string, @CurrentUser() u: JwtUser) { return this.notifications.markRead(id, u); }
  @Patch("read-all") @Permissions("notifications:read") readAll(@CurrentUser() u: JwtUser) { return this.notifications.markAllRead(u); }
  @Get("preferences") @Permissions("notifications:read") prefs(@CurrentUser() u: JwtUser) { return this.notifications.preferences(u); }
  @Patch("preferences") @Permissions("notifications:read") updatePrefs(@Body() dto: UpdateNotificationPrefsDto, @CurrentUser() u: JwtUser) { return this.notifications.updatePreferences(dto, u); }
  @Delete(":id") @Permissions("notifications:read") remove(@Param("id") id: string, @CurrentUser() u: JwtUser) { return this.notifications.remove(id, u); }
}
