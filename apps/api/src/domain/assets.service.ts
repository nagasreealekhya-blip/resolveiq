import { Injectable, BadRequestException, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma.service";
import { JwtUser } from "../common/auth";
import { pagination, paged, AuditService, versionWhere, conflictOrThrow } from "../common/helpers";
import { CreateAssetDto, UpdateAssetDto } from "../common/dtos";

/**
 * Asset business rules (extracted from AssetsController, 10/10 Phase 2):
 * status validation, duplicate-serial -> 400 mapping, audit-after-write.
 * The controller only routes HTTP to these methods.
 */
@Injectable()
export class AssetsService {
  constructor(private db: PrismaService, private audit: AuditService) {}
  private include = {
    assignedUser: { select: { id: true, firstName: true, lastName: true, email: true } },
    team: { select: { id: true, name: true } },
  };
  private statuses = ["IN_USE", "IN_STOCK", "IN_REPAIR", "RETIRED", "LOST"];

  private data(dto: any) {
    const d: any = {};
    for (const k of ["name", "type", "status", "serialNumber", "description", "location", "assignedUserId", "teamId", "notes"]) if (dto[k] !== undefined) d[k] = dto[k] || null;
    if (dto.purchaseDate !== undefined) d.purchaseDate = dto.purchaseDate ? new Date(dto.purchaseDate) : null;
    if (dto.warrantyUntil !== undefined) d.warrantyUntil = dto.warrantyUntil ? new Date(dto.warrantyUntil) : null;
    return d;
  }
  private assertStatus(status?: string) {
    if (status && !this.statuses.includes(status)) throw new BadRequestException("Invalid asset status: " + this.statuses.join(", "));
  }
  private mapUnique(e: any): never {
    if (e?.code === "P2002") throw new BadRequestException("serialNumber already exists");
    throw e;
  }

  async list(q: any) {
    const p = pagination(q); const where: any = {};
    if (q.status) where.status = q.status;
    if (q.type) where.type = q.type;
    if (q.assignedUserId) where.assignedUserId = q.assignedUserId;
    if (q.teamId) where.teamId = q.teamId;
    if (q.search) where.OR = [{ name: { contains: q.search, mode: "insensitive" } }, { serialNumber: { contains: q.search, mode: "insensitive" } }, { description: { contains: q.search, mode: "insensitive" } }];
    const [data, total] = await Promise.all([
      this.db.asset.findMany({ where, skip: p.skip, take: p.take, orderBy: { createdAt: "desc" }, include: this.include }),
      this.db.asset.count({ where }),
    ]);
    return paged(data, total, p.page, p.limit);
  }
  async create(dto: CreateAssetDto, u: JwtUser, req: any) {
    if (!dto.name?.trim()) throw new BadRequestException("name required");
    this.assertStatus(dto.status);
    let a;
    try { a = await this.db.asset.create({ data: this.data(dto), include: this.include }); }
    catch (e: any) { this.mapUnique(e); }
    await this.audit.log(u.sub, "ASSET_CREATED", "Asset", a!.id, { name: a!.name }, req);
    return a;
  }
  async get(id: string) {
    const a = await this.db.asset.findUnique({ where: { id }, include: this.include });
    if (!a) throw new NotFoundException("Asset not found");
    return a;
  }
  async update(id: string, dto: UpdateAssetDto, u: JwtUser, req: any) {
    this.assertStatus(dto.status);
    const cur = await this.db.asset.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException("Asset not found");
    let a;
    try { a = await this.db.asset.update({ where: { id, ...versionWhere(cur) }, data: { ...this.data(dto), version: { increment: 1 } }, include: this.include }); }
    catch (e: any) { if (e?.code === "P2025") conflictOrThrow(e); this.mapUnique(e); }
    await this.audit.log(u.sub, "ASSET_UPDATED", "Asset", id, { status: a!.status }, req);
    return a;
  }
  async remove(id: string, u: JwtUser, req: any) {
    await this.db.asset.delete({ where: { id } });
    await this.audit.log(u.sub, "ASSET_DELETED", "Asset", id, null, req);
    return { success: true };
  }
}
