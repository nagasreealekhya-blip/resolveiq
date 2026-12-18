import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma.service";
import { JwtUser } from "../common/auth";
import { AuditService, pagination, paged } from "../common/helpers";
import { CreateRoleDto, SetRolePermsDto } from "../common/dtos";
import { RolePermissionsService } from "./role-permissions.service";

/**
 * Role administration (extracted from RolesController, 10/10 Phase 5):
 * envelope list, validated create + permission apply, 404-checked permission
 * update, and a delete that refuses assigned roles and maps the concurrent
 * assignment race (P2003) to 409.
 */
@Injectable()
export class RolesService {
  constructor(private db: PrismaService, private audit: AuditService, private rolePerms: RolePermissionsService) {}

  async list(q: any) {
    const p = pagination(q);
    const [data, total] = await Promise.all([
      this.db.role.findMany({ skip: p.skip, take: p.take, include: { permissions: { include: { permission: true } }, _count: { select: { userRoles: true } } }, orderBy: { name: "asc" } }),
      this.db.role.count(),
    ]);
    return paged(data, total, p.page, p.limit);
  }

  async create(dto: CreateRoleDto, a: JwtUser, req: any) {
    if (!dto.name?.trim()) throw new BadRequestException("name required");
    const r = await this.db.role.create({ data: { name: dto.name, description: dto.description } });
    if (dto.permissionCodes) await this.rolePerms.apply(r.id, dto.permissionCodes, a, req);
    await this.audit.log(a.sub, "ROLE_CREATED", "Role", r.id, { name: dto.name }, req);
    return r;
  }

  async setPerms(id: string, dto: SetRolePermsDto, a: JwtUser, req: any) {
    const role = await this.db.role.findUnique({ where: { id } });
    if (!role) throw new NotFoundException("Role not found");
    const codes = dto.codes ?? dto.permissionCodes ?? [];
    const count = await this.rolePerms.apply(id, codes, a, req);
    return { success: true, count };
  }

  async remove(id: string, a: JwtUser, req: any) {
    const role = await this.db.role.findUnique({ where: { id } });
    if (!role) throw new NotFoundException("Role not found");
    const assigned = await this.db.userRole.count({ where: { roleId: id } });
    if (assigned) throw new ConflictException(`Role is assigned to ${assigned} user(s); reassign them first`);
    try { await this.db.role.delete({ where: { id } }); }
    catch (e: any) { if (e?.code === "P2003") throw new ConflictException("Role was assigned concurrently; reassign those users first"); throw e; }
    await this.audit.log(a.sub, "ROLE_DELETED", "Role", id, { name: role.name }, req);
    return { success: true };
  }
}
