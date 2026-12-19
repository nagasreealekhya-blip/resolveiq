import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma.service";
import { pagination, paged } from "../common/helpers";
import { CreatePermissionDto } from "../common/dtos";

/** Permission catalogue reads/writes (extracted from the controller). */
@Injectable()
export class PermissionsService {
  constructor(private db: PrismaService) {}
  async list(q: any) {
    const p = pagination(q);
    const [data, total] = await Promise.all([this.db.permission.findMany({ skip: p.skip, take: p.take, orderBy: { code: "asc" } }), this.db.permission.count()]);
    return paged(data, total, p.page, p.limit);
  }
  async create(dto: CreatePermissionDto) {
    return this.db.permission.create({ data: { code: dto.code, description: dto.description, resource: dto.resource } });
  }
}
