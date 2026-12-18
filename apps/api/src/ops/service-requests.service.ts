import { BadRequestException, ForbiddenException, Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma.service";
import { versionWhere, conflictOrThrow } from "../common/helpers";
import { srInclude } from "./sr-include";

@Injectable() export class ServiceRequestsService {
  constructor(private db: PrismaService) {}

  /** Approvers must exist, be active, be MANAGER/SUPER_ADMIN, and not be the requester. */
  async assertValidApprover(approverId: string, requesterId: string) {
    if (approverId === requesterId) throw new BadRequestException("Requester cannot be their own approver");
    const ap = await this.db.user.findFirst({ where: { id: approverId, deletedAt: null, isActive: true }, include: { userRoles: { include: { role: true } } } });
    if (!ap) throw new BadRequestException("approverId does not exist");
    const roles = ap.userRoles.map(r => r.role.name);
    if (!roles.includes("MANAGER") && !roles.includes("SUPER_ADMIN")) throw new BadRequestException("Approver must hold MANAGER or SUPER_ADMIN role");
  }

  /** Record an approval decision and flip the request status in one transaction. */
  async recordDecision(id: string, status: "APPROVED" | "REJECTED", comment: string | undefined, actorId: string, isAdminActor: boolean) {
    try {
      return await this.db.$transaction(async tx => {
        const decided = await tx.serviceRequestApproval.updateMany({ where: { serviceRequestId: id, approverId: actorId, status: "PENDING" }, data: { status, comment, decidedAt: new Date() } });
        if (decided.count === 0 && !isAdminActor) throw new ForbiddenException("No pending approval assigned to you for this request");
        const cur = await tx.serviceRequest.findUnique({ where: { id } });
        return tx.serviceRequest.update({ where: { id, ...versionWhere(cur) }, data: { status: status as any, version: { increment: 1 } }, include: srInclude });
      });
    } catch (e) { conflictOrThrow(e); }
  }
}
