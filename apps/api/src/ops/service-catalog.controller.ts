import { Controller, Get, Post, Patch, Delete, Body, Param, Query, Req, BadRequestException, NotFoundException } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { PrismaService } from "../prisma.service";
import { Permissions, CurrentUser, JwtUser, isManager } from "../common/auth";
import { pagination, paged, AuditService } from "../common/helpers";
import { CreateCatalogItemDto, UpdateCatalogItemDto } from "../common/dtos";

const catalogInclude = { fulfillmentTeam: { select: { id: true, name: true } }, _count: { select: { requests: true } } };
const ALLOWED = ["name", "description", "category", "defaultPriority", "requiresApproval", "fulfillmentTeamId", "estimatedDays", "eligibility", "isActive"];

/** Service catalog: employees browse active offerings; managers/admins manage them. */
@ApiTags("service-catalog") @Controller("service-catalog") export class ServiceCatalogController {
  constructor(private db: PrismaService, private audit: AuditService) {}

  @Get() @Permissions("catalog:read", "catalog:manage")
  async list(@Query() q: any, @CurrentUser() u: JwtUser) {
    const { skip, take, page, limit } = pagination(q);
    const where: any = {};
    // Inactive items are only visible to staff that can manage the catalog.
    if (!(q.includeInactive === "true" && isManager(u))) where.isActive = true;
    if (q.category) where.category = q.category;
    if (q.search) where.OR = [{ name: { contains: q.search, mode: "insensitive" } }, { description: { contains: q.search, mode: "insensitive" } }];
    const [data, total] = await Promise.all([
      this.db.serviceCatalogItem.findMany({ where, skip, take, orderBy: { name: "asc" }, include: catalogInclude }),
      this.db.serviceCatalogItem.count({ where }),
    ]);
    return paged(data, total, page, limit);
  }

  @Get(":id") @Permissions("catalog:read", "catalog:manage")
  async get(@Param("id") id: string) {
    const item = await this.db.serviceCatalogItem.findUnique({ where: { id }, include: catalogInclude });
    if (!item) throw new NotFoundException("Catalog item not found");
    return item;
  }

  @Post() @Permissions("catalog:manage")
  async create(@Body() dto: CreateCatalogItemDto, @CurrentUser() u: JwtUser, @Req() req: any) {
    if (!dto.name?.trim()) throw new BadRequestException("name required");
    if (await this.db.serviceCatalogItem.findUnique({ where: { name: dto.name } })) throw new BadRequestException("name already exists");
    if (dto.fulfillmentTeamId && !(await this.db.team.findUnique({ where: { id: dto.fulfillmentTeamId } }))) throw new BadRequestException("fulfillmentTeamId does not exist");
    const item = await this.db.serviceCatalogItem.create({
      data: {
        name: dto.name, description: dto.description, category: dto.category || "General", defaultPriority: (dto.defaultPriority || "MEDIUM") as any,
        requiresApproval: !!dto.requiresApproval, fulfillmentTeamId: dto.fulfillmentTeamId || null, estimatedDays: dto.estimatedDays,
        eligibility: dto.eligibility, isActive: dto.isActive ?? true,
      }, include: catalogInclude,
    });
    await this.audit.log(u.sub, "CATALOG_ITEM_CREATED", "ServiceCatalogItem", item.id, { name: item.name }, req);
    return item;
  }

  @Patch(":id") @Permissions("catalog:manage")
  async update(@Param("id") id: string, @Body() dto: UpdateCatalogItemDto, @CurrentUser() u: JwtUser, @Req() req: any) {
    const existing = await this.db.serviceCatalogItem.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Catalog item not found");
    if (dto.name && dto.name !== existing.name) {
      const clash = await this.db.serviceCatalogItem.findUnique({ where: { name: dto.name } });
      if (clash) throw new BadRequestException("name already exists");
    }
    if (dto.fulfillmentTeamId && !(await this.db.team.findUnique({ where: { id: dto.fulfillmentTeamId } }))) throw new BadRequestException("fulfillmentTeamId does not exist");
    const data: any = {};
    for (const k of ALLOWED) if ((dto as any)[k] !== undefined) data[k] = (dto as any)[k];
    const item = await this.db.serviceCatalogItem.update({ where: { id }, data, include: catalogInclude });
    await this.audit.log(u.sub, "CATALOG_ITEM_UPDATED", "ServiceCatalogItem", id, data, req);
    return item;
  }

  /** Soft-delete: existing requests keep their historical link, the item disappears from the catalog. */
  @Delete(":id") @Permissions("catalog:manage")
  async remove(@Param("id") id: string, @CurrentUser() u: JwtUser, @Req() req: any) {
    const existing = await this.db.serviceCatalogItem.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Catalog item not found");
    await this.db.serviceCatalogItem.update({ where: { id }, data: { isActive: false } });
    await this.audit.log(u.sub, "CATALOG_ITEM_RETIRED", "ServiceCatalogItem", id, { name: existing.name }, req);
    return { success: true };
  }
}
