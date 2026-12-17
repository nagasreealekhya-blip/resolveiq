import { BadRequestException, Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma.service";
import { JwtUser, invalidateClaimsCache } from "../common/auth";
import { unknownCodes } from "../common/helpers";

@Injectable() export class RolePermissionsService {
  constructor(private db: PrismaService) {}

  /**
   * Replace a role's permissions atomically.
   * - Unknown codes are rejected before any write.
   * - The audit row is written in the same transaction, so a change cannot commit without its record.
   * - Cached claims are invalidated only after the transaction succeeds (a rollback leaves the cache intact).
   */
  async apply(roleId: string, codes: string[], actor?: JwtUser, req?: any): Promise<number> {
    const unique = [...new Set(codes)];
    const perms = unique.length ? await this.db.permission.findMany({ where: { code: { in: unique } } }) : [];
    const missing = unknownCodes(unique, perms.map(p => p.code));
    if (missing.length) throw new BadRequestException("Unknown permission code(s): " + missing.join(", "));

    await this.db.$transaction(async tx => {
      const prev = await tx.rolePermission.findMany({ where: { roleId }, include: { permission: true } });
      await tx.rolePermission.deleteMany({ where: { roleId } });
      if (perms.length) await tx.rolePermission.createMany({ data: perms.map(p => ({ roleId, permissionId: p.id })) });
      if (actor) await tx.auditLog.create({ data: { actorId: actor.sub, action: "ROLE_PERMISSIONS_CHANGED", resource: "Role", resourceId: roleId, metadata: { before: prev.map(r => r.permission.code), after: unique }, ipAddress: req?.ip, userAgent: req?.headers?.["user-agent"] } });
    });

    invalidateClaimsCache(); // permissions changed: affects every holder of this role
    return perms.length;
  }
}
