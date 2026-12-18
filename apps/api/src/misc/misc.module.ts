import { Module } from "@nestjs/common";
import { ProblemsController } from "./problems.controller";
import { ChangesController } from "./changes.controller";
import { ChangesService } from "./changes.service";
import { NotificationsController } from "./notifications.controller";
import { AuditController } from "./audit.controller";

@Module({ controllers: [ProblemsController, ChangesController, NotificationsController, AuditController], providers: [ChangesService] })
export class MiscModule {}
