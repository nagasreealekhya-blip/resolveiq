import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { JwtAuthGuard, PermissionsGuard, Permissions, invalidateClaimsCache, signAccess } from "./auth";
import { MemoryState, setSharedState } from "./shared-state";

process.env.JWT_SECRET = "test-secret-for-unit-tests";

function httpCtx(req: any, required?: string[]): any {
  const handler = function () {};
  if (required) Reflect.defineMetadata("permissions", required, handler);
  return {
    getHandler: () => handler,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => req }),
  };
}
const user = (roles: string[], permissions: string[]) => ({ sub: "u1", email: "u1@example.com", roles, permissions });

describe("PermissionsGuard", () => {
  const guard = new PermissionsGuard();
  it("allows handlers without @Permissions", () => {
    expect(guard.canActivate(httpCtx({}))).toBe(true);
  });
  it("allows a user holding the required permission", () => {
    expect(guard.canActivate(httpCtx({ user: user(["AGENT"], ["incidents:read"]) }, ["incidents:read"]))).toBe(true);
  });
  it("denies a user without the required permission", () => {
    expect(() => guard.canActivate(httpCtx({ user: user(["EMPLOYEE"], ["kb:read"]) }, ["incidents:read"]))).toThrow(ForbiddenException);
  });
  it("uses OR semantics for alternative permissions", () => {
    expect(guard.canActivate(httpCtx({ user: user(["AGENT"], ["requests:read"]) }, ["requests:approve", "requests:read"]))).toBe(true);
  });
  it("lets SUPER_ADMIN through and honors the * wildcard", () => {
    expect(guard.canActivate(httpCtx({ user: user(["SUPER_ADMIN"], []) }, ["anything:at:all"]))).toBe(true);
    expect(guard.canActivate(httpCtx({ user: user(["X"], ["*"]) }, ["anything:at:all"]))).toBe(true);
  });
  it("rejects an unauthenticated request", () => {
    expect(() => guard.canActivate(httpCtx({}, ["incidents:read"]))).toThrow(UnauthorizedException);
  });
});

describe("JwtAuthGuard", () => {
  const freshUser = (over: any = {}) => ({
    id: "u1", email: "u1@example.com", isActive: true, deletedAt: null,
    userRoles: [{ role: { name: "AGENT", permissions: [{ permission: { code: "incidents:read" } }] } }],
    ...over,
  });
  const makeGuard = (row: any) => {
    const findUnique = jest.fn(async () => row);
    const guard = new JwtAuthGuard({ user: { findUnique } } as any);
    return { guard, findUnique };
  };
  const token = () => signAccess({ sub: "u1", email: "u1@example.com", roles: ["AGENT"], permissions: ["stale:claim"] });

  beforeEach(() => setSharedState(new MemoryState()));

  it("reloads fresh claims from the DB instead of trusting the JWT snapshot", async () => {
    const { guard } = makeGuard(freshUser());
    const req: any = { cookies: { access_token: token() }, headers: {} };
    await expect(guard.canActivate(httpCtx(req))).resolves.toBe(true);
    expect(req.user.permissions).toEqual(["incidents:read"]);
    expect(req.user.permissions).not.toContain("stale:claim");
  });
  it("rejects inactive or deleted users", async () => {
    for (const row of [freshUser({ isActive: false }), freshUser({ deletedAt: new Date() })]) {
      const { guard } = makeGuard(row);
      await expect(guard.canActivate(httpCtx({ cookies: { access_token: token() }, headers: {} }))).rejects.toThrow(UnauthorizedException);
      setSharedState(new MemoryState());
    }
  });
  it("serves repeat requests from the short-lived claims cache", async () => {
    const { guard, findUnique } = makeGuard(freshUser());
    const ctx = httpCtx({ cookies: { access_token: token() }, headers: {} });
    await guard.canActivate(ctx);
    await guard.canActivate(httpCtx({ cookies: { access_token: token() }, headers: {} }));
    expect(findUnique).toHaveBeenCalledTimes(1);
  });
  it("global invalidation (role permission change) bypasses cached claims", async () => {
    const { guard, findUnique } = makeGuard(freshUser());
    await guard.canActivate(httpCtx({ cookies: { access_token: token() }, headers: {} }));
    await invalidateClaimsCache();
    await guard.canActivate(httpCtx({ cookies: { access_token: token() }, headers: {} }));
    expect(findUnique).toHaveBeenCalledTimes(2);
  });
  it("per-user invalidation (demotion) bypasses only that user's cached claims", async () => {
    const { guard, findUnique } = makeGuard(freshUser());
    await guard.canActivate(httpCtx({ cookies: { access_token: token() }, headers: {} }));
    await invalidateClaimsCache("u1");
    await guard.canActivate(httpCtx({ cookies: { access_token: token() }, headers: {} }));
    expect(findUnique).toHaveBeenCalledTimes(2);
  });
  it("rejects a missing or invalid token", async () => {
    const { guard } = makeGuard(freshUser());
    await expect(guard.canActivate(httpCtx({ cookies: {}, headers: {} }))).rejects.toThrow(UnauthorizedException);
    await expect(guard.canActivate(httpCtx({ cookies: { access_token: "not-a-jwt" }, headers: {} }))).rejects.toThrow(UnauthorizedException);
  });
  it("skips public handlers", async () => {
    const { guard, findUnique } = makeGuard(null);
    const handler = function () {};
    Reflect.defineMetadata("isPublic", true, handler);
    const ctx: any = { getHandler: () => handler, getClass: () => class {}, switchToHttp: () => ({ getRequest: () => ({}) }) };
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(findUnique).not.toHaveBeenCalled();
  });
});
