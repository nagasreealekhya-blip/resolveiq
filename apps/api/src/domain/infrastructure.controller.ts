import { Controller, Get } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Permissions } from "../common/auth";
import { InfrastructureService } from "./infrastructure.service";

@ApiTags("infrastructure") @Controller("infrastructure") export class InfrastructureController {
  constructor(private infrastructure: InfrastructureService) {}
  /** Infrastructure monitoring snapshot. Guarded by `infrastructure:read` (MANAGER/SUPER_ADMIN; not employees/agents). */
  @Get("status") @Permissions("infrastructure:read")
  status() { return this.infrastructure.status(); }
}
