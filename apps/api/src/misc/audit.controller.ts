import { Controller, Get, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Permissions } from "../common/auth";
import { AuditLogService } from "./audit-log.service";

@ApiTags("audit") @Controller("audit-logs") export class AuditController {
  constructor(private auditLogs: AuditLogService) {}
  @Get() @Permissions("audit:read") list(@Query() q: any) { return this.auditLogs.list(q); }
}
