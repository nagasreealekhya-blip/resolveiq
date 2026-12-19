import { Module } from "@nestjs/common";
import { ProblemsController } from "./problems.controller";
import { ChangesController } from "./changes.controller";
import { ChangesService } from "./changes.service";
import { NotificationsController } from "./notifications.controller";
import { NotificationsService } from "./notifications.service";
import { ProblemsService } from "./problems.service";
import { AuditLogService } from "./audit-log.service";
import { AuditController } from "./audit.controller";

@Module({ controllers: [ProblemsController, ChangesController, NotificationsController, AuditController], providers: [ChangesService, NotificationsService, ProblemsService, AuditLogService] })
export class MiscModule {}
