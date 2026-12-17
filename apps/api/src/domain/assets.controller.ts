import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req, BadRequestException, NotFoundException } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma.service";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";
import { pagination, paged, AuditService } from "../common/helpers";
import { CreateAssetDto, UpdateAssetDto } from "../common/dtos";

const assetInclude = {
  assignedUser: { select: { id: true, firstName: true, lastName: true, email: true } },
  team: { select: { id: true, name: true } },
};
function assetData(dto: any) {
  const d: any = {};
  for (const k of ["name", "type", "status", "serialNumber", "description", "location", "assignedUserId", "teamId", "notes"]) if (dto[k] !== undefined) d[k] = dto[k] || null;
  if (dto.purchaseDate !== undefined) d.purchaseDate = dto.purchaseDate ? new Date(dto.purchaseDate) : null;
  if (dto.warrantyUntil !== undefined) d.warrantyUntil = dto.warrantyUntil ? new Date(dto.warrantyUntil) : null;
  return d;
}
const ASSET_STATUSES = ["IN_USE", "IN_STOCK", "IN_REPAIR", "RETIRED", "LOST"];

@ApiTags("assets") @Controller("assets") export class AssetsController {
  constructor(private db: PrismaService, private audit: AuditService) {}
  @Get() @Permissions("assets:read")
  async list(@Query() q: any) {
    const p = pagination(q); const where: any = {};
    if (q.status) where.status = q.status;
    if (q.type) where.type = q.type;
    if (q.assignedUserId) where.assignedUserId = q.assignedUserId;
    if (q.teamId) where.teamId = q.teamId;
    if (q.search) where.OR = [{ name: { contains: q.search, mode: "insensitive" } }, { serialNumber: { contains: q.search, mode: "insensitive" } }, { description: { contains: q.search, mode: "insensitive" } }];
    const [data, total] = await Promise.all([
      this.db.asset.findMany({ where, skip: p.skip, take: p.take, orderBy: { createdAt: "desc" }, include: assetInclude }),
      this.db.asset.count({ where }),
    ]);
    return paged(data, total, p.page, p.limit);
  }
  @Post() @Permissions("assets:manage")
  async create(@Body() dto: CreateAssetDto, @CurrentUser() u: JwtUser, @Req() req: any) {
    if (!dto.name?.trim()) throw new BadRequestException("name required");
    if (dto.status && !ASSET_STATUSES.includes(dto.status)) throw new BadRequestException("Invalid asset status: " + ASSET_STATUSES.join(", "));
    let a;
    try { a = await this.db.asset.create({ data: assetData(dto), include: assetInclude }); }
    catch (e: any) { if (e?.code === "P2002") throw new BadRequestException("serialNumber already exists"); throw e; }
    await this.audit.log(u.sub, "ASSET_CREATED", "Asset", a.id, { name: a.name }, req);
    return a;
  }
  @Get(":id") @Permissions("assets:read")
  async get(@Param("id") id: string) {
    const a = await this.db.asset.findUnique({ where: { id }, include: assetInclude });
    if (!a) throw new NotFoundException("Asset not found");
    return a;
  }
  @Patch(":id") @Permissions("assets:manage")
  async update(@Param("id") id: string, @Body() dto: UpdateAssetDto, @CurrentUser() u: JwtUser, @Req() req: any) {
    if (dto.status && !ASSET_STATUSES.includes(dto.status)) throw new BadRequestException("Invalid asset status: " + ASSET_STATUSES.join(", "));
    let a;
    try { a = await this.db.asset.update({ where: { id }, data: assetData(dto), include: assetInclude }); }
    catch (e: any) { if (e?.code === "P2002") throw new BadRequestException("serialNumber already exists"); throw e; }
    await this.audit.log(u.sub, "ASSET_UPDATED", "Asset", id, { status: a.status }, req);
    return a;
  }
  @Delete(":id") @Permissions("assets:manage")
  async remove(@Param("id") id: string, @CurrentUser() u: JwtUser, @Req() req: any) {
    await this.db.asset.delete({ where: { id } });
    await this.audit.log(u.sub, "ASSET_DELETED", "Asset", id, null, req);
    return { success: true };
  }
}
