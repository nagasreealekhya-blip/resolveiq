import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req, Res, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiTags } from "@nestjs/swagger";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";
import { AssignIncidentDto, CommentDto, CreateIncidentDto, StatusIncidentDto, UpdateIncidentDto } from "../common/dtos";
import { IncidentsService } from "./incidents.service";

/** HTTP routing only — incident business rules live in IncidentsService. */
@ApiTags("incidents") @Controller("incidents") export class IncidentsController {
  constructor(private incidents: IncidentsService) {}
  @Get() @Permissions("incidents:read")
  list(@Query() q: any, @CurrentUser() u: JwtUser) { return this.incidents.list(q, u); }
  @Post() @Permissions("incidents:create")
  create(@Body() dto: CreateIncidentDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.incidents.create(dto, u, req); }
  @Get("related/:id") @Permissions("incidents:read")
  related(@Param("id") id: string, @CurrentUser() u: JwtUser) { return this.incidents.related(id, u); }
  @Get(":id") @Permissions("incidents:read")
  get(@Param("id") id: string, @CurrentUser() u: JwtUser) { return this.incidents.get(id, u); }
  @Patch(":id") @Permissions("incidents:update")
  update(@Param("id") id: string, @Body() dto: UpdateIncidentDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.incidents.update(id, dto, u, req); }
  @Patch(":id/assign") @Permissions("incidents:assign", "incidents:update")
  assign(@Param("id") id: string, @Body() dto: AssignIncidentDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.incidents.assign(id, dto, u, req); }
  @Patch(":id/status") @Permissions("incidents:update")
  setStatus(@Param("id") id: string, @Body() dto: StatusIncidentDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.incidents.setStatus(id, dto, u, req); }
  @Post(":id/escalate") @Permissions("incidents:update", "incidents:assign")
  escalate(@Param("id") id: string, @CurrentUser() u: JwtUser, @Req() req: any) { return this.incidents.escalate(id, u, req); }
  @Post(":id/comments") @Permissions("incidents:comment", "incidents:update")
  comment(@Param("id") id: string, @Body() dto: CommentDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.incidents.comment(id, dto, u, req); }
  @Get(":id/history") @Permissions("incidents:read")
  getHistory(@Param("id") id: string, @CurrentUser() u: JwtUser) { return this.incidents.getHistory(id, u); }
  @Get(":id/timeline") @Permissions("incidents:read")
  timeline(@Param("id") id: string, @CurrentUser() u: JwtUser, @Query("limit") limit?: string) { return this.incidents.timeline(id, u, limit ? parseInt(limit, 10) || undefined : undefined); }
  @Post(":id/attachments") @Permissions("incidents:update", "incidents:create")
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: 10 * 1024 * 1024 } }))
  upload(@Param("id") id: string, @UploadedFile() file: any, @CurrentUser() u: JwtUser, @Req() req: any) { return this.incidents.upload(id, file, u, req); }
  @Get(":id/attachments/:attId/download") @Permissions("incidents:read", "incidents:update")
  async download(@Param("id") id: string, @Param("attId") attId: string, @CurrentUser() u: JwtUser, @Res() res: any) {
    const opened = await this.incidents.resolveDownload(id, attId, u);
    if (opened.kind === "local") return res.download(opened.path, opened.fileName);
    // Object storage: stream the body with the original file name.
    res.setHeader("Content-Type", opened.contentType || opened.mimeType || "application/octet-stream");
    res.setHeader("Content-Disposition", `attachment; filename="${opened.fileName.replace(/["\\\r\n]/g, "_")}"`);
    if (opened.contentLength) res.setHeader("Content-Length", String(opened.contentLength));
    opened.body.pipe(res);
  }
  @Delete(":id") @Permissions("incidents:delete")
  remove(@Param("id") id: string, @CurrentUser() u: JwtUser, @Req() req: any) { return this.incidents.remove(id, u, req); }
}
