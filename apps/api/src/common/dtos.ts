import { Allow, IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsNumber, IsOptional, IsString, MinLength } from "class-validator";
import { Transform, Type } from "class-transformer";

import { INCIDENT_STATUSES, PRIORITIES } from "./constants";

const emptyToUndef = ({ value }: any) => (value === "" ? undefined : value);

// generic optional strings/ids
export class OptIdDto { @IsOptional() @Transform(emptyToUndef) @IsString() id?: string; }

// ---------- Incidents ----------
export class CreateIncidentDto {
  @IsString() @MinLength(1) title!: string;
  @IsString() @MinLength(1) description!: string;
  @IsOptional() @Transform(emptyToUndef) @IsString() categoryId?: string;
  @IsOptional() @IsIn(PRIORITIES) priority?: string;
  @IsOptional() @IsIn(PRIORITIES) urgency?: string;
  @IsOptional() @IsIn(PRIORITIES) impact?: string;
  @IsOptional() @Transform(emptyToUndef) @IsString() assigneeId?: string;
  @IsOptional() @Transform(emptyToUndef) @IsString() teamId?: string;
  @IsOptional() @IsString() source?: string;
}
export class UpdateIncidentDto {
  @IsOptional() @IsString() title?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() categoryId?: string | null;
  @IsOptional() @IsIn(PRIORITIES) priority?: string;
  @IsOptional() @IsIn(PRIORITIES) urgency?: string;
  @IsOptional() @IsIn(PRIORITIES) impact?: string;
  @IsOptional() @IsString() teamId?: string | null;
  @IsOptional() @IsString() problemId?: string | null;
}
export class AssignIncidentDto {
  @IsOptional() @IsString() assigneeId?: string | null;
  @IsOptional() @IsString() teamId?: string;
}
export class StatusIncidentDto { @IsIn(INCIDENT_STATUSES) status!: string; }
export class CommentDto {
  @IsString() @MinLength(1) body!: string;
  @IsOptional() @IsBoolean() isInternal?: boolean;
}
export class CreateCategoryDto {
  @IsString() @MinLength(1) name!: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() color?: string;
}
export class UpdateCategoryDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() color?: string;
}
export class CreatePriorityDto {
  @IsString() @MinLength(1) name!: string;
  @Type(() => Number) @IsInt() level!: number;
  @IsOptional() @Type(() => Number) @IsInt() responseMinutes?: number;
  @IsOptional() @Type(() => Number) @IsInt() resolutionMinutes?: number;
}
export class UpdatePriorityDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @Type(() => Number) @IsInt() level?: number;
  @IsOptional() @Type(() => Number) @IsInt() responseMinutes?: number;
  @IsOptional() @Type(() => Number) @IsInt() resolutionMinutes?: number;
}

// ---------- Users / roles / teams ----------
export class CreateUserDto {
  @IsEmail() email!: string;
  @IsString() @MinLength(1) firstName!: string;
  @IsString() @MinLength(1) lastName!: string;
  @IsOptional() @IsString() phone?: string;
  @IsString() @MinLength(8) password!: string;
  @IsOptional() @IsArray() @IsString({ each: true }) roles?: string[];
}
export class UpdateUserDto {
  @IsOptional() @IsString() firstName?: string;
  @IsOptional() @IsString() lastName?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() phone?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsString() @MinLength(8) password?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) roles?: string[];
}
export class CreateRoleDto {
  @IsString() @MinLength(1) name!: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) permissionCodes?: string[];
}
export class SetRolePermsDto {
  @IsOptional() @IsArray() @IsString({ each: true }) codes?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) permissionCodes?: string[];
}
export class CreatePermissionDto {
  @IsString() @MinLength(1) code!: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() resource?: string;
}
export class CreateTeamDto {
  @IsString() @MinLength(1) name!: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() managerId?: string | null;
}
export class UpdateTeamDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() managerId?: string | null;
}
export class AddTeamMemberDto {
  @IsString() userId!: string;
  @IsOptional() @IsString() roleInTeam?: string;
}

// ---------- Service requests / SLA / KB ----------
const SR_STATUSES = ["OPEN", "PENDING_APPROVAL", "APPROVED", "REJECTED", "IN_PROGRESS", "FULFILLED", "CLOSED", "CANCELLED"];
export class CreateServiceRequestDto {
  @IsString() @MinLength(1) title!: string;
  @IsString() @MinLength(1) description!: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsIn(PRIORITIES) priority?: string;
  @IsOptional() @IsString() approverId?: string | null;
  @IsOptional() @IsString() assigneeId?: string | null;
  @IsOptional() @IsString() teamId?: string | null;
  @IsOptional() @IsString() catalogItemId?: string;
  @IsOptional() @IsString() dueAt?: string;
}
export class CreateCatalogItemDto {
  @IsString() @MinLength(1) name!: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsIn(PRIORITIES) defaultPriority?: string;
  @IsOptional() @IsBoolean() requiresApproval?: boolean;
  @IsOptional() @IsString() fulfillmentTeamId?: string | null;
  @IsOptional() @Type(() => Number) @IsInt() estimatedDays?: number;
  @IsOptional() @IsString() eligibility?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class UpdateCatalogItemDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsIn(PRIORITIES) defaultPriority?: string;
  @IsOptional() @IsBoolean() requiresApproval?: boolean;
  @IsOptional() @IsString() fulfillmentTeamId?: string | null;
  @IsOptional() @Type(() => Number) @IsInt() estimatedDays?: number;
  @IsOptional() @IsString() eligibility?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class UpdateServiceRequestDto {
  @IsOptional() @IsString() title?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsIn(PRIORITIES) priority?: string;
  @IsOptional() @IsIn(SR_STATUSES) status?: string;
  @IsOptional() @IsString() assigneeId?: string | null;
  @IsOptional() @IsString() teamId?: string | null;
  @IsOptional() @IsString() fulfillmentNotes?: string | null;
  @IsOptional() @IsString() approverId?: string | null;
}
export class ApproveDto {
  @IsOptional() @IsIn(["approve", "reject"]) action?: string;
  @IsOptional() @IsString() comment?: string;
}
export class CreateSlaPolicyDto {
  @IsString() @MinLength(1) name!: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @Transform(emptyToUndef) @IsIn(PRIORITIES) priority?: string;
  @IsOptional() @Transform(emptyToUndef) @IsString() categoryId?: string;
  @Type(() => Number) @IsInt() responseMinutes!: number;
  @Type(() => Number) @IsInt() resolutionMinutes!: number;
  @IsOptional() @IsBoolean() businessHoursOnly?: boolean;
  @IsOptional() @IsString() timezone?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class UpdateSlaPolicyDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @Transform(emptyToUndef) @IsIn(PRIORITIES) priority?: string;
  @IsOptional() @IsString() categoryId?: string | null;
  @IsOptional() @Type(() => Number) @IsInt() responseMinutes?: number;
  @IsOptional() @Type(() => Number) @IsInt() resolutionMinutes?: number;
  @IsOptional() @IsBoolean() businessHoursOnly?: boolean;
  @IsOptional() @IsString() timezone?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class CreateHolidayDto {
  @IsString() date!: string;
  @IsString() @MinLength(1) name!: string;
  @IsOptional() @IsString() region?: string;
}
export class UpdateHolidayDto {
  @IsOptional() @IsString() date?: string;
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() region?: string;
}
export class CreateKbCategoryDto {
  @IsString() @MinLength(1) name!: string;
  @IsOptional() @IsString() description?: string;
}
export class CreateArticleDto {
  @IsString() @MinLength(1) title!: string;
  @IsString() @MinLength(1) body!: string;
  @IsOptional() @IsString() summary?: string;
  @IsOptional() @IsString() categoryId?: string | null;
  @IsOptional() @IsIn(["DRAFT", "PUBLISHED", "ARCHIVED"]) status?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) tags?: string[];
}
export class UpdateArticleDto {
  @IsOptional() @IsString() title?: string;
  @IsOptional() @IsString() body?: string;
  @IsOptional() @IsString() summary?: string;
  @IsOptional() @IsString() categoryId?: string | null;
  @IsOptional() @IsIn(["DRAFT", "PUBLISHED", "ARCHIVED"]) status?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) tags?: string[];
}
export class KbFeedbackDto { @IsBoolean() helpful!: boolean; }

// ---------- Problems / changes / notifications ----------
export class CreateProblemDto {
  @IsString() @MinLength(1) title!: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() rootCause?: string;
  @IsOptional() @IsString() workaround?: string;
  @IsOptional() @IsString() permanentSolution?: string;
  @IsOptional() @IsIn(["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"]) status?: string;
  @IsOptional() @IsBoolean() isKnownError?: boolean;
  @IsOptional() @IsString() ownerId?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) incidentIds?: string[];
}
export class UpdateProblemDto {
  @IsOptional() @IsString() title?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() rootCause?: string;
  @IsOptional() @IsString() workaround?: string;
  @IsOptional() @IsString() permanentSolution?: string;
  @IsOptional() @IsIn(["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"]) status?: string;
  @IsOptional() @IsBoolean() isKnownError?: boolean;
  @IsOptional() @IsString() ownerId?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) incidentIds?: string[];
}
const CHANGE_STATUSES = ["DRAFT", "PENDING_APPROVAL", "APPROVED", "REJECTED", "SCHEDULED", "IN_PROGRESS", "COMPLETED", "FAILED", "CANCELLED"];
export class CreateChangeDto {
  @IsString() @MinLength(1) title!: string;
  @IsString() @MinLength(1) description!: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsIn(PRIORITIES) risk?: string;
  @IsOptional() @IsString() justification?: string;
  @IsOptional() @IsString() implementationPlan?: string;
  @IsOptional() @IsString() rollbackPlan?: string;
  @IsOptional() @IsString() plannedStart?: string;
  @IsOptional() @IsString() plannedEnd?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) approverIds?: string[];
}
export class UpdateChangeDto {
  @IsOptional() @IsString() title?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsIn(PRIORITIES) risk?: string;
  @IsOptional() @IsString() justification?: string;
  @IsOptional() @IsString() implementationPlan?: string;
  @IsOptional() @IsString() rollbackPlan?: string;
  @IsOptional() @IsIn(CHANGE_STATUSES) status?: string;
  @IsOptional() @IsString() plannedStart?: string;
  @IsOptional() @IsString() plannedEnd?: string;
}
export class UpdateNotificationPrefsDto {
  @IsOptional() @IsBoolean() inApp?: boolean;
  @IsOptional() @IsBoolean() email?: boolean;
  @Allow() preferences?: any;
}

// ---------- Domain (assets/risks) ----------
const ASSET_STATUSES = ["IN_USE", "IN_STOCK", "IN_REPAIR", "RETIRED", "LOST"];
export class CreateAssetDto {
  @IsString() @MinLength(1) name!: string;
  @IsOptional() @IsString() type?: string;
  @IsOptional() @IsIn(ASSET_STATUSES) status?: string;
  @IsOptional() @IsString() serialNumber?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() location?: string;
  @IsOptional() @IsString() assignedUserId?: string | null;
  @IsOptional() @IsString() teamId?: string | null;
  @IsOptional() @IsString() purchaseDate?: string;
  @IsOptional() @IsString() warrantyUntil?: string;
  @IsOptional() @IsString() notes?: string;
}
export class UpdateAssetDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() type?: string;
  @IsOptional() @IsIn(ASSET_STATUSES) status?: string;
  @IsOptional() @IsString() serialNumber?: string | null;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() location?: string;
  @IsOptional() @IsString() assignedUserId?: string | null;
  @IsOptional() @IsString() teamId?: string | null;
  @IsOptional() @IsString() purchaseDate?: string;
  @IsOptional() @IsString() warrantyUntil?: string;
  @IsOptional() @IsString() notes?: string;
}
export class CreateRiskDto {
  @IsString() @MinLength(1) title!: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @Type(() => Number) @IsNumber() likelihood?: number;
  @IsOptional() @Type(() => Number) @IsNumber() impactScore?: number;
  @IsOptional() @Type(() => Number) @IsNumber() residualLikelihood?: number;
  @IsOptional() @Type(() => Number) @IsNumber() residualImpactScore?: number;
  @IsOptional() @IsString() mitigationPlan?: string;
  @IsOptional() @IsString() contingencyPlan?: string;
  @IsOptional() @IsString() ownerId?: string;
  @IsOptional() @IsString() status?: string;
  @IsOptional() @IsString() reviewDate?: string;
}
export class UpdateRiskDto {
  @IsOptional() @IsString() title?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @Type(() => Number) @IsNumber() likelihood?: number;
  @IsOptional() @Type(() => Number) @IsNumber() impactScore?: number;
  @IsOptional() @Type(() => Number) @IsNumber() residualLikelihood?: number;
  @IsOptional() @Type(() => Number) @IsNumber() residualImpactScore?: number;
  @IsOptional() @IsString() mitigationPlan?: string;
  @IsOptional() @IsString() contingencyPlan?: string;
  @IsOptional() @IsString() ownerId?: string | null;
  @IsOptional() @IsString() status?: string;
  @IsOptional() @IsString() reviewDate?: string;
}

// ---------- AI ----------
export class AiTextDto {
  @IsOptional() @IsString() text?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() message?: string;
  @IsOptional() @IsString() incidentId?: string;
}
export class AiFeedbackDto { @IsOptional() @IsBoolean() accept?: boolean; }
export class SnapshotDto { @IsOptional() @Type(() => Number) @IsInt() days?: number; }
