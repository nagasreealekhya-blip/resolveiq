import { UnauthorizedException } from "@nestjs/common";
import { AuthService, hashToken } from "./auth.service";
import { accessTtl } from "../common/auth";

process.env.JWT_SECRET = "test-secret-for-unit-tests";

const dbUser = (over: any = {}) => ({
  id: "u1", email: "u1@example.com", firstName: "U", lastName: "One", passwordHash: "secret-hash",
  userRoles: [{ role: { name: "AGENT", permissions: [{ permission: { code: "incidents:read" } }] } }],
  ...over,
});

function setup(opts: { user?: any; stored?: any } = {}) {
  const res = { cookie: jest.fn() };
  const db: any = {
    user: { findUnique: jest.fn(async () => opts.user ?? null) },
    refreshToken: {
      findUnique: jest.fn(async () => opts.stored ?? null),
      create: jest.fn(async ({ data }: any) => ({ id: "new-token", ...data })),
      update: jest.fn(async () => ({})),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
  };
  const audit = { log: jest.fn(async () => {}) };
  return { svc: new AuthService(db, audit as any), db, audit, res };
}

describe("AuthService", () => {
  describe("token + user helpers", () => {
    it("hashes tokens deterministically (SHA-256 hex)", () => {
      expect(hashToken("abc")).toBe(hashToken("abc"));
      expect(hashToken("abc")).toMatch(/^[a-f0-9]{64}$/);
      expect(hashToken("abc")).not.toBe(hashToken("abd"));
    });
    it("loadUser strips passwordHash/userRoles and derives roles + permissions", async () => {
      const { svc } = setup({ user: dbUser() });
      const u: any = await svc.loadUser("u1");
      expect(u.passwordHash).toBeUndefined();
      expect(u.userRoles).toBeUndefined();
      expect(u.roles).toEqual(["AGENT"]);
      expect(u.permissions).toEqual(["incidents:read"]);
    });
    it("loadUser returns null for a missing user", async () => {
      const { svc } = setup();
      await expect(svc.loadUser("nope")).resolves.toBeNull();
    });
    it("issue stores only the hashed refresh token and sets httpOnly cookies", async () => {
      const { svc, db, res } = setup();
      const user = { id: "u1", email: "u1@example.com", roles: ["AGENT"], permissions: ["incidents:read"] };
      await svc.issue(user, res);
      const created = db.refreshToken.create.mock.calls[0][0].data;
      expect(created.tokenHash).toMatch(/^[a-f0-9]{64}$/);
      expect(created.expiresAt.getTime()).toBeGreaterThan(Date.now() + 6 * 864e5);
      expect(res.cookie).toHaveBeenCalledWith("access_token", expect.any(String), expect.objectContaining({ httpOnly: true, sameSite: "lax", path: "/" }));
      expect(res.cookie).toHaveBeenCalledWith("refresh_token", expect.any(String), expect.objectContaining({ httpOnly: true, path: "/api/v1/auth" }));
    });
    it("cookie maxAge follows JWT_EXPIRES_IN", async () => {
      const prev = process.env.JWT_EXPIRES_IN;
      process.env.JWT_EXPIRES_IN = "2h";
      try {
        const { svc, res } = setup();
        await svc.issue({ id: "u1", email: "e", roles: [], permissions: [] }, res);
        expect(res.cookie).toHaveBeenCalledWith("access_token", expect.any(String), expect.objectContaining({ maxAge: 2 * 3600 * 1000 }));
      } finally { if (prev === undefined) delete process.env.JWT_EXPIRES_IN; else process.env.JWT_EXPIRES_IN = prev; }
    });
    it("falls back to 15m when JWT_EXPIRES_IN is malformed (e.g. the string 'undefined')", async () => {
      const prev = process.env.JWT_EXPIRES_IN;
      // Assigning an unset variable to process.env stores the literal string "undefined".
      process.env.JWT_EXPIRES_IN = String(prev);
      try {
        expect(accessTtl()).toBe(prev && /^\d+(ms|s|m|h|d)?$/.test(prev) ? prev : "15m");
        const { svc, res } = setup();
        await svc.issue({ id: "u1", email: "e", roles: [], permissions: [] }, res);
        expect(res.cookie).toHaveBeenCalledWith("access_token", expect.any(String), expect.objectContaining({ maxAge: 15 * 60 * 1000 }));
      } finally { if (prev === undefined) delete process.env.JWT_EXPIRES_IN; else process.env.JWT_EXPIRES_IN = prev; }
    });
  });

  describe("refresh rotation", () => {
    it("rejects a missing token", async () => {
      const { svc, db, res } = setup();
      await expect(svc.rotate(undefined, res)).rejects.toThrow(UnauthorizedException);
      expect(db.refreshToken.findUnique).not.toHaveBeenCalled();
    });
    it("rejects an unknown token", async () => {
      const { svc, res } = setup();
      await expect(svc.rotate("raw", res)).rejects.toThrow("Refresh token invalid/expired");
    });
    it("revokes the whole family and audits when a rotated token is reused", async () => {
      const { svc, db, audit, res } = setup({ stored: { id: "t1", userId: "u1", revokedAt: new Date(), expiresAt: new Date(Date.now() + 1e6), user: dbUser() } });
      await expect(svc.rotate("raw", res, { ip: "127.0.0.1" })).rejects.toThrow("reuse detected");
      expect(db.refreshToken.updateMany).toHaveBeenCalledWith({ where: { userId: "u1", revokedAt: null }, data: { revokedAt: expect.any(Date) } });
      expect(audit.log).toHaveBeenCalledWith("u1", "REFRESH_TOKEN_REUSE_DETECTED", "User", "u1", null, expect.anything());
      expect(db.refreshToken.create).not.toHaveBeenCalled();
    });
    it("rejects expired tokens and inactive users without issuing", async () => {
      for (const stored of [
        { id: "t1", userId: "u1", revokedAt: null, expiresAt: new Date(Date.now() - 1000), user: dbUser({ isActive: true, deletedAt: null }) },
        { id: "t1", userId: "u1", revokedAt: null, expiresAt: new Date(Date.now() + 1e6), user: dbUser({ isActive: false, deletedAt: null }) },
        { id: "t1", userId: "u1", revokedAt: null, expiresAt: new Date(Date.now() + 1e6), user: dbUser({ isActive: true, deletedAt: new Date() }) },
      ]) {
        const { svc, db, res } = setup({ stored, user: stored.user });
        await expect(svc.rotate("raw", res)).rejects.toThrow(UnauthorizedException);
        expect(db.refreshToken.create).not.toHaveBeenCalled();
      }
    });
    it("rotates a valid token: issues a new one and revokes the old with replacedById", async () => {
      const stored = { id: "t1", userId: "u1", revokedAt: null, expiresAt: new Date(Date.now() + 1e6), user: dbUser({ isActive: true, deletedAt: null }) };
      const { svc, db, res } = setup({ stored, user: dbUser() });
      const u: any = await svc.rotate("raw", res);
      expect(u.id).toBe("u1");
      expect(db.refreshToken.create).toHaveBeenCalledTimes(1);
      expect(db.refreshToken.update).toHaveBeenCalledWith({ where: { id: "t1" }, data: { revokedAt: expect.any(Date), replacedById: "new-token" } });
    });
  });
});
