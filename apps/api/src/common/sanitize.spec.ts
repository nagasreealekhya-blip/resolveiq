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

  it("returns the same array reference when no element changes", () => {
    const arr = [{ id: "1" }, [{ ok: true }], new Date(), Buffer.from("x")];
    expect(stripSensitiveFields(arr)).toBe(arr);
    const empty: any[] = [];
    expect(stripSensitiveFields(empty)).toBe(empty);
  });

  it("rebuilds an array only when an element changes, cleaning nested arrays too", () => {
    const raw: any[] = [{ id: "1", passwordHash: "h" }, [{ secretCipher: "c", keep: 2 }]];
    const clean: any = stripSensitiveFields(raw);
    expect(clean).not.toBe(raw);
    expect(clean).toEqual([{ id: "1" }, [{ keep: 2 }]]);
    expect(raw[0].passwordHash).toBe("h");
  });

  it("passes through non-plain objects and primitives", () => {
    const map = new Map([["passwordHash", "x"]]);
    expect(stripSensitiveFields(map)).toBe(map);
    const nullProto = Object.assign(Object.create(null), { passwordHash: "x" });
    expect(stripSensitiveFields(nullProto)).toBe(nullProto);
    class Custom { passwordHash = "x"; }
    const custom = new Custom();
    expect(stripSensitiveFields(custom)).toBe(custom);
    expect(stripSensitiveFields(42)).toBe(42);
    expect(stripSensitiveFields(true)).toBe(true);
    expect(stripSensitiveFields(undefined)).toBeUndefined();
  });

  it("marks the parent changed when a nested value changes but the key itself is not sensitive", () => {
    const raw = { wrapper: { inner: { tokenHash: "t", ok: 1 } } };
    const clean: any = stripSensitiveFields(raw);
    expect(clean).not.toBe(raw);
    expect(clean).toEqual({ wrapper: { inner: { ok: 1 } } });
  });

  it("strips every documented sensitive key", () => {
    const raw = { passwordHash: "1", secretCipher: "2", secretIv: "3", secretTag: "4", tokenHash: "5", keep: "6" };
    expect(stripSensitiveFields(raw)).toEqual({ keep: "6" });
  });
});
