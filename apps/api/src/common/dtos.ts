import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsEmail, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, IsUUID, MaxLength, Min, Max, MinLength } from "class-validator";
import { Transform, Type } from "class-transformer";

import { INCIDENT_STATUSES, PRIORITIES } from "./constants";

const emptyToUndef = ({ value }: any) => (value === "" ? undefined : value);

// generic optional strings/ids
export class OptIdDto { @IsOptional() @Transform(emptyToUndef) @IsUUID() id?: string; }

// ---------- Incidents ----------
export class CreateIncidentDto {
  @IsString() @MinLength(1) @MaxLength(200) title!: string;
  @IsString() @MinLength(1) @MaxLength(10000) description!: string;
  @IsOptional() @Transform(emptyToUndef) @IsUUID() categoryId?: string;
  @IsOptional() @IsIn(PRIORITIES) priority?: string;
  @IsOptional() @IsIn(PRIORITIES) urgency?: string;
  @IsOptional() @IsIn(PRIORITIES) impact?: string;
  @IsOptional() @Transform(emptyToUndef) @IsUUID() assigneeId?: string;
  @IsOptional() @Transform(emptyToUndef) @IsUUID() teamId?: string;
  @IsOptional() @IsString() @MaxLength(32) source?: string;
}
export class UpdateIncidentDto {
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  @IsOptional() @IsString() @MaxLength(10000) description?: string;
  @IsOptional() @IsUUID() categoryId?: string | null;
  @IsOptional() @IsIn(PRIORITIES) priority?: string;
  @IsOptional() @IsIn(PRIORITIES) urgency?: string;
  @IsOptional() @IsIn(PRIORITIES) impact?: string;
  @IsOptional() @IsUUID() teamId?: string | null;
  @IsOptional() @IsUUID() problemId?: string | null;
  @IsOptional() @IsUUID() changeId?: string | null;
  @IsOptional() @IsUUID() serviceRequestId?: string | null;
  @IsOptional() @IsUUID() assetId?: string | null;
  @IsOptional() @IsUUID() kbArticleId?: string | null;
}
export class CreateWorkflowDto {
  @IsString() @MinLength(1) @MaxLength(120) name!: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsString() @MaxLength(60) trigger!: string;
  @IsOptional() @IsArray() @ArrayMaxSize(10) conditions?: any[];
  @IsArray() @ArrayMaxSize(10) actions!: any[];
  @IsOptional() @IsBoolean() enabled?: boolean;
}
export class UpdateWorkflowDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsString() @MaxLength(60) trigger?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(10) conditions?: any[];
  @IsOptional() @IsArray() @ArrayMaxSize(10) actions?: any[];
  @IsOptional() @IsBoolean() enabled?: boolean;
}
export class AssignIncidentDto {
  @IsOptional() @IsUUID() assigneeId?: string | null;
  @IsOptional() @IsUUID() teamId?: string;
}
export class StatusIncidentDto { @IsIn(INCIDENT_STATUSES) status!: string; }
export class CommentDto {
  @IsString() @MinLength(1) @MaxLength(5000) body!: string;
  @IsOptional() @IsBoolean() isInternal?: boolean;
}
export class CreateCategoryDto {
  @IsString() @MinLength(1) @MaxLength(200) name!: string;
  @IsOptional() @IsString() @MaxLength(10000) description?: string;
  @IsOptional() @IsString() @MaxLength(32) color?: string;
}
export class UpdateCategoryDto {
  @IsOptional() @IsString() @MaxLength(200) name?: string;
  @IsOptional() @IsString() @MaxLength(10000) description?: string;
  @IsOptional() @IsString() @MaxLength(32) color?: string;
}
export class CreatePriorityDto {
  @IsString() @MinLength(1) @MaxLength(200) name!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(99) level!: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100000) responseMinutes?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100000) resolutionMinutes?: number;
}
export class UpdatePriorityDto {
  @IsOptional() @IsString() @MaxLength(200) name?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(99) level?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100000) responseMinutes?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100000) resolutionMinutes?: number;
}

// ---------- Users / roles / teams ----------
export class CreateUserDto {
  @IsEmail() @MaxLength(254) email!: string;
  @IsString() @MinLength(1) @MaxLength(100) firstName!: string;
  @IsString() @MinLength(1) @MaxLength(100) lastName!: string;
  @IsOptional() @IsString() @MaxLength(32) phone?: string;
  @IsString() @MinLength(8) @MaxLength(200) password!: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(100, { each: true }) roles?: string[];
}
export class UpdateUserDto {
  @IsOptional() @IsString() @MaxLength(100) firstName?: string;
  @IsOptional() @IsString() @MaxLength(100) lastName?: string;
  @IsOptional() @IsEmail() @MaxLength(254) email?: string;
  @IsOptional() @IsString() @MaxLength(32) phone?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsString() @MinLength(8) @MaxLength(200) password?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(100, { each: true }) roles?: string[];
}
export class CreateRoleDto {
  @IsString() @MinLength(1) @MaxLength(200) name!: string;
  @IsOptional() @IsString() @MaxLength(10000) description?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsString({ each: true }) @MaxLength(100, { each: true }) permissionCodes?: string[];
}
export class SetRolePermsDto {
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsString({ each: true }) @MaxLength(100, { each: true }) codes?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsString({ each: true }) @MaxLength(100, { each: true }) permissionCodes?: string[];
}
export class CreatePermissionDto {
  @IsString() @MinLength(1) @MaxLength(100) code!: string;
  @IsOptional() @IsString() @MaxLength(10000) description?: string;
  @IsOptional() @IsString() @MaxLength(100) resource?: string;
}
export class CreateTeamDto {
  @IsString() @MinLength(1) @MaxLength(200) name!: string;
  @IsOptional() @IsString() @MaxLength(10000) description?: string;
  @IsOptional() @IsUUID() managerId?: string | null;
}
export class UpdateTeamDto {
  @IsOptional() @IsString() @MaxLength(200) name?: string;
  @IsOptional() @IsString() @MaxLength(10000) description?: string;
  @IsOptional() @IsUUID() managerId?: string | null;
}
export class AddTeamMemberDto {
  @IsUUID() userId!: string;
  @IsOptional() @IsString() @MaxLength(64) roleInTeam?: string;
}

// ---------- Service requests / SLA / KB ----------
const SR_STATUSES = ["OPEN", "PENDING_APPROVAL", "APPROVED", "REJECTED", "IN_PROGRESS", "FULFILLED", "CLOSED", "CANCELLED"];
export class CreateServiceRequestDto {
  @IsString() @MinLength(1) @MaxLength(200) title!: string;
  @IsString() @MinLength(1) @MaxLength(10000) description!: string;
  @IsOptional() @IsString() @MaxLength(64) category?: string;
  @IsOptional() @IsIn(PRIORITIES) priority?: string;
  @IsOptional() @IsUUID() approverId?: string | null;
  @IsOptional() @IsUUID() assigneeId?: string | null;
  @IsOptional() @IsUUID() teamId?: string | null;
  @IsOptional() @IsUUID() catalogItemId?: string;
  @IsOptional() @IsDateString() dueAt?: string;
}
export class CreateCatalogItemDto {
  @IsString() @MinLength(1) @MaxLength(200) name!: string;
  @IsOptional() @IsString() @MaxLength(10000) description?: string;
  @IsOptional() @IsString() @MaxLength(64) category?: string;
  @IsOptional() @IsIn(PRIORITIES) defaultPriority?: string;
  @IsOptional() @IsBoolean() requiresApproval?: boolean;
  @IsOptional() @IsUUID() fulfillmentTeamId?: string | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(3650) estimatedDays?: number;
  @IsOptional() @IsString() @MaxLength(1000) eligibility?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class UpdateCatalogItemDto {
  @IsOptional() @IsString() @MaxLength(200) name?: string;
  @IsOptional() @IsString() @MaxLength(10000) description?: string;
  @IsOptional() @IsString() @MaxLength(64) category?: string;
  @IsOptional() @IsIn(PRIORITIES) defaultPriority?: string;
  @IsOptional() @IsBoolean() requiresApproval?: boolean;
  @IsOptional() @IsUUID() fulfillmentTeamId?: string | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(3650) estimatedDays?: number;
  @IsOptional() @IsString() @MaxLength(1000) eligibility?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class UpdateServiceRequestDto {
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  @IsOptional() @IsString() @MaxLength(10000) description?: string;
  @IsOptional() @IsString() @MaxLength(64) category?: string;
  @IsOptional() @IsIn(PRIORITIES) priority?: string;
  @IsOptional() @IsIn(SR_STATUSES) status?: string;
  @IsOptional() @IsUUID() assigneeId?: string | null;
  @IsOptional() @IsUUID() teamId?: string | null;
  @IsOptional() @IsString() @MaxLength(5000) fulfillmentNotes?: string | null;
  @IsOptional() @IsUUID() approverId?: string | null;
}
export class ApproveDto {
  @IsOptional() @IsIn(["approve", "reject"]) action?: string;
  @IsOptional() @IsString() @MaxLength(2000) comment?: string;
}
export class CreateSlaPolicyDto {
  @IsString() @MinLength(1) @MaxLength(200) name!: string;
  @IsOptional() @IsString() @MaxLength(10000) description?: string;
  @IsOptional() @Transform(emptyToUndef) @IsIn(PRIORITIES) priority?: string;
  @IsOptional() @Transform(emptyToUndef) @IsUUID() categoryId?: string;
  @Type(() => Number) @IsInt() @Min(0) @Max(100000) responseMinutes!: number;
  @Type(() => Number) @IsInt() @Min(0) @Max(100000) resolutionMinutes!: number;
  @IsOptional() @IsBoolean() businessHoursOnly?: boolean;
  @IsOptional() @IsString() @MaxLength(64) timezone?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class UpdateSlaPolicyDto {
  @IsOptional() @IsString() @MaxLength(200) name?: string;
  @IsOptional() @IsString() @MaxLength(10000) description?: string;
  @IsOptional() @Transform(emptyToUndef) @IsIn(PRIORITIES) priority?: string;
  @IsOptional() @IsUUID() categoryId?: string | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100000) responseMinutes?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100000) resolutionMinutes?: number;
  @IsOptional() @IsBoolean() businessHoursOnly?: boolean;
  @IsOptional() @IsString() @MaxLength(64) timezone?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class CreateHolidayDto {
  @IsDateString() date!: string;
  @IsString() @MinLength(1) @MaxLength(200) name!: string;
  @IsOptional() @IsString() @MaxLength(16) region?: string;
}
export class UpdateHolidayDto {
  @IsOptional() @IsDateString() date?: string;
  @IsOptional() @IsString() @MaxLength(200) name?: string;
  @IsOptional() @IsString() @MaxLength(16) region?: string;
}
export class CreateKbCategoryDto {
  @IsString() @MinLength(1) @MaxLength(200) name!: string;
  @IsOptional() @IsString() @MaxLength(10000) description?: string;
}
export class CreateArticleDto {
  @IsString() @MinLength(1) @MaxLength(200) title!: string;
  @IsString() @MinLength(1) @MaxLength(50000) body!: string;
  @IsOptional() @IsString() @MaxLength(1000) summary?: string;
  @IsOptional() @IsUUID() categoryId?: string | null;
  @IsOptional() @IsIn(["DRAFT", "PUBLISHED", "ARCHIVED"]) status?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(50, { each: true }) tags?: string[];
}
export class UpdateArticleDto {
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  @IsOptional() @IsString() @MaxLength(50000) body?: string;
  @IsOptional() @IsString() @MaxLength(1000) summary?: string;
  @IsOptional() @IsUUID() categoryId?: string | null;
  @IsOptional() @IsIn(["DRAFT", "PUBLISHED", "ARCHIVED"]) status?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(50, { each: true }) tags?: string[];
}
export class KbFeedbackDto { @IsBoolean() helpful!: boolean; }

// ---------- Problems / changes / notifications ----------
export class CreateProblemDto {
  @IsString() @MinLength(1) @MaxLength(200) title!: string;
  @IsOptional() @IsString() @MaxLength(10000) description?: string;
  @IsOptional() @IsString() @MaxLength(5000) rootCause?: string;
  @IsOptional() @IsString() @MaxLength(5000) workaround?: string;
  @IsOptional() @IsString() @MaxLength(5000) permanentSolution?: string;
  @IsOptional() @IsIn(["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"]) status?: string;
  @IsOptional() @IsBoolean() isKnownError?: boolean;
  @IsOptional() @IsUUID() ownerId?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsUUID("all", { each: true }) incidentIds?: string[];
}
export class UpdateProblemDto {
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  @IsOptional() @IsString() @MaxLength(10000) description?: string;
  @IsOptional() @IsString() @MaxLength(5000) rootCause?: string;
  @IsOptional() @IsString() @MaxLength(5000) workaround?: string;
  @IsOptional() @IsString() @MaxLength(5000) permanentSolution?: string;
  @IsOptional() @IsIn(["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"]) status?: string;
  @IsOptional() @IsBoolean() isKnownError?: boolean;
  @IsOptional() @IsUUID() ownerId?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsUUID("all", { each: true }) incidentIds?: string[];
}
const CHANGE_STATUSES = ["DRAFT", "PENDING_APPROVAL", "APPROVED", "REJECTED", "SCHEDULED", "IN_PROGRESS", "COMPLETED", "FAILED", "CANCELLED"];
export class CreateChangeDto {
  @IsString() @MinLength(1) @MaxLength(200) title!: string;
  @IsString() @MinLength(1) @MaxLength(10000) description!: string;
  @IsOptional() @IsString() @MaxLength(64) category?: string;
  @IsOptional() @IsIn(PRIORITIES) risk?: string;
  @IsOptional() @IsString() @MaxLength(5000) justification?: string;
  @IsOptional() @IsString() @MaxLength(5000) implementationPlan?: string;
  @IsOptional() @IsString() @MaxLength(5000) rollbackPlan?: string;
  @IsOptional() @IsDateString() plannedStart?: string;
  @IsOptional() @IsDateString() plannedEnd?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsUUID("all", { each: true }) approverIds?: string[];
}
export class UpdateChangeDto {
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  @IsOptional() @IsString() @MaxLength(10000) description?: string;
  @IsOptional() @IsString() @MaxLength(64) category?: string;
  @IsOptional() @IsIn(PRIORITIES) risk?: string;
  @IsOptional() @IsString() @MaxLength(5000) justification?: string;
  @IsOptional() @IsString() @MaxLength(5000) implementationPlan?: string;
  @IsOptional() @IsString() @MaxLength(5000) rollbackPlan?: string;
  @IsOptional() @IsIn(CHANGE_STATUSES) status?: string;
  @IsOptional() @IsDateString() plannedStart?: string;
  @IsOptional() @IsDateString() plannedEnd?: string;
}
export class UpdateNotificationPrefsDto {
  @IsOptional() @IsBoolean() inApp?: boolean;
  @IsOptional() @IsBoolean() email?: boolean;
  @IsOptional() @IsObject() preferences?: Record<string, any>;
}

// ---------- Domain (assets/risks) ----------
const ASSET_STATUSES = ["IN_USE", "IN_STOCK", "IN_REPAIR", "RETIRED", "LOST"];
const RISK_STATUSES = ["OPEN", "MITIGATING", "ACCEPTED", "CLOSED"];
const RISK_CATEGORIES = ["OPERATIONAL", "SECURITY", "COMPLIANCE", "FINANCIAL", "TECHNICAL"];
export class CreateAssetDto {
  @IsString() @MinLength(1) @MaxLength(200) name!: string;
  @IsOptional() @IsString() @MaxLength(64) type?: string;
  @IsOptional() @IsIn(ASSET_STATUSES) status?: string;
  @IsOptional() @IsString() @MaxLength(100) serialNumber?: string;
  @IsOptional() @IsString() @MaxLength(10000) description?: string;
  @IsOptional() @IsString() @MaxLength(200) location?: string;
  @IsOptional() @IsUUID() assignedUserId?: string | null;
  @IsOptional() @IsUUID() teamId?: string | null;
  @IsOptional() @IsDateString() purchaseDate?: string;
  @IsOptional() @IsDateString() warrantyUntil?: string;
  @IsOptional() @IsString() @MaxLength(5000) notes?: string;
}
export class UpdateAssetDto {
  @IsOptional() @IsString() @MaxLength(200) name?: string;
  @IsOptional() @IsString() @MaxLength(64) type?: string;
  @IsOptional() @IsIn(ASSET_STATUSES) status?: string;
  @IsOptional() @IsString() @MaxLength(100) serialNumber?: string | null;
  @IsOptional() @IsString() @MaxLength(10000) description?: string;
  @IsOptional() @IsString() @MaxLength(200) location?: string;
  @IsOptional() @IsUUID() assignedUserId?: string | null;
  @IsOptional() @IsUUID() teamId?: string | null;
  @IsOptional() @IsDateString() purchaseDate?: string;
  @IsOptional() @IsDateString() warrantyUntil?: string;
  @IsOptional() @IsString() @MaxLength(5000) notes?: string;
}
export class CreateRiskDto {
  @IsString() @MinLength(1) @MaxLength(200) title!: string;
  @IsOptional() @IsString() @MaxLength(10000) description?: string;
  @IsOptional() @IsIn(RISK_CATEGORIES) category?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(5) likelihood?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(5) impactScore?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(5) residualLikelihood?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(5) residualImpactScore?: number;
  @IsOptional() @IsString() @MaxLength(5000) mitigationPlan?: string;
  @IsOptional() @IsString() @MaxLength(5000) contingencyPlan?: string;
  @IsOptional() @IsUUID() ownerId?: string;
  @IsOptional() @IsIn(RISK_STATUSES) status?: string;
  @IsOptional() @IsDateString() reviewDate?: string;
}
export class UpdateRiskDto {
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  @IsOptional() @IsString() @MaxLength(10000) description?: string;
  @IsOptional() @IsIn(RISK_CATEGORIES) category?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(5) likelihood?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(5) impactScore?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(5) residualLikelihood?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(5) residualImpactScore?: number;
  @IsOptional() @IsString() @MaxLength(5000) mitigationPlan?: string;
  @IsOptional() @IsString() @MaxLength(5000) contingencyPlan?: string;
  @IsOptional() @IsUUID() ownerId?: string | null;
  @IsOptional() @IsIn(RISK_STATUSES) status?: string;
  @IsOptional() @IsDateString() reviewDate?: string;
}

// ---------- AI ----------
export class AiTextDto {
  @IsOptional() @IsString() @MaxLength(10000) text?: string;
  @IsOptional() @IsString() @MaxLength(10000) description?: string;
  @IsOptional() @IsString() @MaxLength(10000) message?: string;
  @IsOptional() @IsUUID() incidentId?: string;
}
export class AiFeedbackDto { @IsOptional() @IsBoolean() accept?: boolean; }
export class SnapshotDto { @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(365) days?: number; }
