import "reflect-metadata";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import {
  CreateIncidentDto, UpdateIncidentDto, CreateServiceRequestDto, CreateAssetDto,
  CreateRiskDto, CreateSlaPolicyDto, CreateHolidayDto, CreateUserDto, CommentDto,
} from "./dtos";
import { LoginDto, RegisterDto } from "../auth/dto";

/**
 * DTO hardening contract (10/10 Phase 2): UUID/date/length/range constraints
 * plus forbidNonWhitelisted (mirrors the global ValidationPipe options).
 */

const UUID = "123e4567-e89b-12d3-a456-426614174000";
const validateDto = async (cls: any, plain: any) => {
  const inst = plainToInstance(cls, plain);
  const errors = await validate(inst, { whitelist: true, forbidNonWhitelisted: true });
  return errors;
};
const props = async (cls: any, plain: any) => (await validateDto(cls, plain)).map(e => e.property);

describe("DTO hardening: UUID fields", () => {
  it("accepts real UUIDs and nullables, rejects non-UUID ids", async () => {
    expect(await props(CreateIncidentDto, { title: "t", description: "d", categoryId: UUID, assigneeId: UUID, teamId: UUID })).toEqual([]);
    expect(await props(CreateIncidentDto, { title: "t", description: "d", categoryId: "not-a-uuid" })).toContain("categoryId");
    expect(await props(UpdateIncidentDto, { assigneeId: undefined, categoryId: null })).not.toContain("categoryId");
    expect(await props(CreateServiceRequestDto, { title: "t", description: "d", catalogItemId: UUID, approverId: null })).toEqual([]);
    expect(await props(CreateServiceRequestDto, { title: "t", description: "d", approverId: "mgr1" })).toContain("approverId");
    expect(await props(CreateAssetDto, { name: "L", assignedUserId: "user-1" })).toContain("assignedUserId");
  });
  it("UUID arrays validate every element", async () => {
    expect(await props(CreateRiskDto, { title: "t" })).toEqual([]);
    const { CreateProblemDto } = await import("./dtos");
    expect(await props(CreateProblemDto, { title: "t", incidentIds: [UUID] })).toEqual([]);
    expect(await props(CreateProblemDto, { title: "t", incidentIds: [UUID, "bogus"] })).toContain("incidentIds");
  });
});

describe("DTO hardening: lengths, dates, ranges", () => {
  it("rejects overlong titles/bodies/emails/passwords", async () => {
    expect(await props(CreateIncidentDto, { title: "x".repeat(201), description: "d" })).toContain("title");
    expect(await props(CommentDto, { body: "x".repeat(5001) })).toContain("body");
    expect(await props(CommentDto, { body: "ok" })).toEqual([]);
    expect(await props(RegisterDto, { firstName: "A", lastName: "B", email: `${"a".repeat(250)}@x.local`, password: "longenough" })).toContain("email");
    expect(await props(LoginDto, { email: "a@x.local", password: "x".repeat(201) })).toContain("password");
    expect(await props(CreateUserDto, { email: "a@x.local", firstName: "A", lastName: "B", password: "short" })).toContain("password");
  });
  it("rejects malformed dates, accepts ISO dates", async () => {
    expect(await props(CreateHolidayDto, { date: "25/12/2026", name: "X" })).toContain("date");
    expect(await props(CreateHolidayDto, { date: "2026-12-25", name: "X" })).toEqual([]);
    expect(await props(CreateAssetDto, { name: "L", purchaseDate: "yesterday" })).toContain("purchaseDate");
    expect(await props(CreateAssetDto, { name: "L", purchaseDate: "2026-01-15" })).toEqual([]);
  });
  it("rejects out-of-range numbers", async () => {
    expect(await props(CreateSlaPolicyDto, { name: "P", responseMinutes: -5, resolutionMinutes: 60 })).toContain("responseMinutes");
    expect(await props(CreateSlaPolicyDto, { name: "P", responseMinutes: 100001, resolutionMinutes: 60 })).toContain("responseMinutes");
    expect(await props(CreateSlaPolicyDto, { name: "P", responseMinutes: 30, resolutionMinutes: 480 })).toEqual([]);
    expect(await props(CreateRiskDto, { title: "t", likelihood: 9 })).toContain("likelihood");
    expect(await props(CreateRiskDto, { title: "t", likelihood: 0 })).toContain("likelihood");
    expect(await props(CreateRiskDto, { title: "t", likelihood: 4, impactScore: 5 })).toEqual([]);
  });
});

describe("DTO hardening: remaining enum/object/id gaps", () => {
  it("risk status and category are enums, not free strings", async () => {
    expect(await props(CreateRiskDto, { title: "t", status: "WHATEVER" })).toContain("status");
    expect(await props(CreateRiskDto, { title: "t", category: "MADE_UP" })).toContain("category");
    expect(await props(CreateRiskDto, { title: "t", status: "MITIGATING", category: "SECURITY" })).toEqual([]);
    const { UpdateRiskDto } = await import("./dtos");
    expect(await props(UpdateRiskDto, { status: "nope" })).toContain("status");
  });
  it("ids are UUIDs and short strings are length-capped", async () => {
    const { AssignIncidentDto, AddTeamMemberDto, CreatePermissionDto, OptIdDto } = await import("./dtos");
    expect(await props(AssignIncidentDto, { teamId: "team-1" })).toContain("teamId");
    expect(await props(AssignIncidentDto, { teamId: UUID })).toEqual([]);
    expect(await props(AddTeamMemberDto, { userId: UUID, roleInTeam: "x".repeat(65) })).toContain("roleInTeam");
    expect(await props(CreatePermissionDto, { code: "x:y", resource: "x".repeat(101) })).toContain("resource");
    expect(await props(OptIdDto, { id: "not-a-uuid" })).toContain("id");
    expect(await props(OptIdDto, { id: UUID })).toEqual([]);
  });
  it("notification preferences must be an object when provided", async () => {
    const { UpdateNotificationPrefsDto } = await import("./dtos");
    expect(await props(UpdateNotificationPrefsDto, { preferences: { email: true } })).toEqual([]);
    expect(await props(UpdateNotificationPrefsDto, { preferences: "not-an-object" })).toContain("preferences");
  });
});

describe("DTO hardening: forbidNonWhitelisted", () => {
  it("rejects unknown properties (mass-assignment attempts)", async () => {
    const errors = await validateDto(CreateIncidentDto, { title: "t", description: "d", status: "CLOSED", reporterId: "victim", version: 99 });
    const flat = errors.flatMap(e => e.constraints ? Object.values(e.constraints) : []);
    expect(errors.map(e => e.property)).toEqual(expect.arrayContaining(["status", "reporterId", "version"]));
    expect(flat.join(" ")).toMatch(/should not exist|whitelist|not allowed/i);
  });
  it("a fully valid payload passes with transforms applied", async () => {
    const inst = plainToInstance(CreateIncidentDto, { title: "VPN down", description: "d", priority: "HIGH", categoryId: UUID }, { enableImplicitConversion: true });
    expect(await validate(inst, { whitelist: true, forbidNonWhitelisted: true })).toEqual([]);
    expect(inst.categoryId).toBe(UUID);
  });
});
