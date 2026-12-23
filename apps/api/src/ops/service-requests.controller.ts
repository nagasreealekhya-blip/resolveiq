import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req, UseInterceptors } from "@nestjs/common";
import { Idempotent, IdempotencyInterceptor } from "../common/idempotency.interceptor";
import { ApiTags } from "@nestjs/swagger";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";
import { ApproveDto, CreateServiceRequestDto, UpdateServiceRequestDto } from "../common/dtos";
import { ServiceRequestsService } from "./service-requests.service";

@ApiTags("service-requests") @Controller("service-requests") export class SrController {
  constructor(private svc: ServiceRequestsService) {}
  @Get() @Permissions("requests:read", "requests:create")
  list(@Query() q: any, @CurrentUser() u: JwtUser) { return this.svc.list(q, u); }

  @Post() @Permissions("requests:create") @Idempotent() @UseInterceptors(IdempotencyInterceptor)
  create(@Body() dto: CreateServiceRequestDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.svc.create(dto, u, req); }

  @Get(":id") @Permissions("requests:read", "requests:create")
  get(@Param("id") id: string, @CurrentUser() u: JwtUser) { return this.svc.get(id, u); }

  @Patch(":id") @Permissions("requests:create", "requests:read")
  update(@Param("id") id: string, @Body() dto: UpdateServiceRequestDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.svc.update(id, dto, u, req); }

  @Post(":id/approve") @Permissions("requests:approve") @Idempotent() @UseInterceptors(IdempotencyInterceptor)
  approve(@Param("id") id: string, @Body() dto: ApproveDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.svc.approve(id, dto, u, req); }

  @Delete(":id") @Permissions("requests:approve") remove(@Param("id") id: string, @CurrentUser() u: JwtUser, @Req() req: any) { return this.svc.remove(id, u, req); }
}
