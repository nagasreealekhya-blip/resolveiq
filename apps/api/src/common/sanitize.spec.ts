import { of } from "rxjs";
import { publicUserSelect, SanitizeResponseInterceptor, stripSensitiveFields } from "./sanitize";

describe("response sanitization", () => {
  it("selects only non-sensitive public user fields", () => {
    expect(Object.keys(publicUserSelect).sort()).toEqual(["email", "firstName", "id", "lastName"]);
  });

  it("strips sensitive keys recursively from nested objects and arrays", () => {
    const raw = {
      id: "u1",
      passwordHash: "$2a$10$secret",
      approvals: [{ id: "a1", approver: { id: "u2", email: "a@b.c", passwordHash: "hash" } }],
      nested: { tokenHash: "t", ok: true },
    };
    const clean: any = stripSensitiveFields(raw);
    expect(clean).not.toBe(raw);
    expect(clean.passwordHash).toBeUndefined();
    expect(clean.approvals[0].approver).toEqual({ id: "u2", email: "a@b.c" });
    expect(clean.nested).toEqual({ ok: true });
    // Source is not mutated.
    expect(raw.passwordHash).toBe("$2a$10$secret");
  });

  it("returns clean values unchanged (same reference) and passes through dates, buffers and streams", () => {
    const clean = { id: "1", nested: { ok: true } };
    expect(stripSensitiveFields(clean)).toBe(clean);
    const date = new Date();
    expect(stripSensitiveFields(date)).toBe(date);
    const buf = Buffer.from("x");
    expect(stripSensitiveFields(buf)).toBe(buf);
    const obs = of({ passwordHash: "x" });
    expect(stripSensitiveFields(obs)).toBe(obs);
    expect(stripSensitiveFields(null)).toBeNull();
    expect(stripSensitiveFields("text")).toBe("text");
  });

  it("interceptor sanitizes controller return values, including SSE observables", async () => {
    const interceptor = new SanitizeResponseInterceptor();
    const out: any = await new Promise(resolve => {
      interceptor.intercept({} as any, { handle: () => of({ user: { id: "u1", passwordHash: "secret" } }) }).subscribe(resolve);
    });
    expect(out).toEqual({ user: { id: "u1" } });

    const sse = of({ type: "notification", data: { id: "n1" } });
    const passed: any = await new Promise(resolve => {
      interceptor.intercept({} as any, { handle: () => sse }).subscribe(resolve);
    });
    expect(passed).toEqual({ type: "notification", data: { id: "n1" } });
  });
});
