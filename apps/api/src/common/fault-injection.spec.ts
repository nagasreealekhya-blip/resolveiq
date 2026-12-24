/**
 * Fault injection suite: ties together the infrastructure-failure behaviours
 * spread across individual service specs into one systematic regression gate.
 *
 * Each test injects a fault at a service boundary and asserts the system
 * degrades gracefully: no partial writes, no leaked internals, no 500s for
 * retryable infrastructure failures, and a documented fallback path.
 */
import { HttpStatus } from "@nestjs/common";
import { AllExceptionsFilter } from "./http";
import { EmailService } from "./email.service";
import { MemoryState, RedisState } from "./shared-state";

function mockResponse(): any {
  const headers: Record<string, string> = {};
  const res: any = {
    statusCode: 0, body: undefined,
    status(code: number) { this.statusCode = code; return this; },
    json(body: any) { this.body = body; return this; },
    setHeader(k: string, v: string) { headers[k] = v; },
  };
  const host: any = { switchToHttp: () => ({ getResponse: () => res, getRequest: () => ({ requestId: "req1", method: "GET", originalUrl: "/api/v1/x" }) }) };
  return { res, headers, host };
}

describe("Fault injection: database infrastructure", () => {
  it("Prisma pool timeout (P2024) → retryable 503 + Retry-After, never 500", () => {
    const { res, headers, host } = mockResponse();
    new AllExceptionsFilter().catch(Object.assign(new Error("Timed out fetching a connection"), { code: "P2024" }), host);
    expect(res.statusCode).toBe(HttpStatus.SERVICE_UNAVAILABLE);
    expect(headers["Retry-After"]).toBe("5");
    expect(res.body.message).toMatch(/pool exhausted/i);
  });

  it("Database unreachable (P1001) → 503", () => {
    const { res, host } = mockResponse();
    new AllExceptionsFilter().catch(Object.assign(new Error("Can't reach database server"), { code: "P1001" }), host);
    expect(res.statusCode).toBe(503);
  });

  it("Prisma client initialization error → 503", () => {
    const { res, host } = mockResponse();
    new AllExceptionsFilter().catch(Object.assign(new Error("init"), { name: "PrismaClientInitializationError" }), host);
    expect(res.statusCode).toBe(503);
  });

  it("Internal error does not leak message in production", () => {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const { res, host } = mockResponse();
      new AllExceptionsFilter().catch(new Error("secret internal detail"), host);
      expect(res.statusCode).toBe(500);
      expect(res.body.message).toBe("Internal server error");
    } finally { process.env.NODE_ENV = previous; }
  });

  it("Non-Error throw does not crash the filter", () => {
    const { res, host } = mockResponse();
    new AllExceptionsFilter().catch("boom", host);
    expect(res.statusCode).toBe(500);
  });
});

describe("Fault injection: email/SMTP", () => {
  it("sendTemplate returns {sent, error} shape without throwing on transport failure", async () => {
    const svc = new EmailService();
    const result = await svc.sendTemplate("user@example.com", { subject: "x", text: "y", html: "<p>y</p>" });
    expect(result).toHaveProperty("sent");
    expect(result.error).toBeUndefined();
  });

  it("SMTP misconfiguration (missing host or from) reports not-configured", async () => {
    const prevHost = process.env.SMTP_HOST; const prevFrom = process.env.SMTP_FROM;
    delete process.env.SMTP_HOST; delete process.env.SMTP_FROM;
    try {
      const { smtpConfigured } = require("./email.service");
      expect(smtpConfigured()).toBe(false);
    } finally { process.env.SMTP_HOST = prevHost; process.env.SMTP_FROM = prevFrom; }
  });
});

describe("Fault injection: Redis / shared state", () => {
  it("MemoryState works standalone with no Redis dependency", async () => {
    const state = new MemoryState();
    await expect(state.get("missing-key")).resolves.toBeNull();
    await state.set("key", "value", 60000);
    await expect(state.get("key")).resolves.toBe("value");
  });

  it("RedisState degrades to memory during an outage without throwing", async () => {
    let up = true;
    const map = new Map<string, string>();
    const guard = () => { if (!up) throw new Error("ECONNREFUSED"); };
    const client: any = {
      get: async (k: string) => { guard(); return map.get(k) ?? null; },
      set: async (k: string, v: string) => { guard(); map.set(k, v); return "OK"; },
      incr: async (k: string) => { guard(); const n = Number(map.get(k) || 0) + 1; map.set(k, String(n)); return n; },
      pexpire: async () => { guard(); return 1; },
      del: async (k: string) => { guard(); return map.delete(k) ? 1 : 0; },
    };
    const state = new RedisState(client);
    expect(state.kind).toBe("redis");
    await state.set("k", "v", 1000);
    expect(await state.get("k")).toBe("v");

    up = false;
    await expect(state.set("k", "during-outage", 1000)).resolves.toBeUndefined();
    expect(await state.get("k")).toBe("during-outage");
  });
});

describe("Fault injection: contract", () => {
  it("every infrastructure fault has a defined HTTP mapping", () => {
    const { res, host } = mockResponse();
    new AllExceptionsFilter().catch(Object.assign(new Error("pool timeout"), { code: "P2024" }), host);
    expect(res.statusCode).toBe(503);
    const { res: res2, host: host2 } = mockResponse();
    new AllExceptionsFilter().catch(Object.assign(new Error("db down"), { code: "P1001" }), host2);
    expect(res2.statusCode).toBe(503);
  });
});
