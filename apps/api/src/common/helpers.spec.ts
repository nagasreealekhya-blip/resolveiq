import { Logger } from "@nestjs/common";
import { AuditService, durationMs, unknownCodes } from "./helpers";

describe("durationMs", () => {
  it("parses JWT-style durations", () => {
    expect(durationMs("15m", 0)).toBe(15 * 60000);
    expect(durationMs("900", 0)).toBe(900 * 1000);
    expect(durationMs("1h", 0)).toBe(3600000);
    expect(durationMs("7d", 0)).toBe(7 * 86400000);
    expect(durationMs("250ms", 0)).toBe(250);
  });
  it("falls back on missing or invalid input", () => {
    expect(durationMs(undefined, 42)).toBe(42);
    expect(durationMs("nonsense", 42)).toBe(42);
  });
});

describe("unknownCodes", () => {
  it("returns deduplicated unknown codes", () => {
    expect(unknownCodes(["a", "b", "a", "z"], ["a", "b"])).toEqual(["z"]);
    expect(unknownCodes([], ["a"])).toEqual([]);
  });
});

describe("AuditService", () => {
  it("writes the audit row", async () => {
    const db: any = { auditLog: { create: jest.fn(async () => ({})) } };
    await new AuditService(db).log("u1", "LOGIN", "User", "u1", { ok: true }, { ip: "1.2.3.4", headers: { "user-agent": "jest" } });
    expect(db.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ actorId: "u1", action: "LOGIN", resource: "User", ipAddress: "1.2.3.4", userAgent: "jest" }) });
  });
  it("never throws on a write failure, but logs it with recovery context instead of swallowing it", async () => {
    const err = jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    const db: any = { auditLog: { create: jest.fn(async () => { throw new Error("db down"); }) } };
    await expect(new AuditService(db).log("u1", "ROLE_CHANGED", "Role", "r1", { after: ["x"] })).resolves.toBeUndefined();
    expect(err).toHaveBeenCalledWith(expect.stringContaining("audit write failed"));
    expect(err.mock.calls[0][0]).toContain("action=ROLE_CHANGED");
    expect(err.mock.calls[0][0]).toContain("id=r1");
    expect(err.mock.calls[0][0]).toContain("db down");
    err.mockRestore();
  });
});
