import { HttpException, HttpStatus, NotFoundException } from "@nestjs/common";
import { AllExceptionsFilter } from "./http";

/**
 * The global error filter: one response shape, and infrastructure failures mapped
 * to their true HTTP semantics (pool exhaustion and an unreachable database are
 * retryable 503s, never 500s or 200s).
 */
function run(exception: unknown) {
  const headers: Record<string, string> = {};
  const res: any = {
    statusCode: 0, body: undefined,
    status(code: number) { this.statusCode = code; return this; },
    json(body: any) { this.body = body; return this; },
    setHeader(k: string, v: string) { headers[k] = v; },
  };
  const host: any = { switchToHttp: () => ({ getResponse: () => res, getRequest: () => ({ requestId: "req1", method: "GET", originalUrl: "/api/v1/x" }) }) };
  new AllExceptionsFilter().catch(exception, host);
  return { res, headers };
}

describe("AllExceptionsFilter", () => {
  it("keeps HttpException status and message", () => {
    const { res } = run(new NotFoundException("Incident not found"));
    expect(res.statusCode).toBe(404);
    expect(res.body.message).toBe("Incident not found");
    expect(res.body).toMatchObject({ statusCode: 404, requestId: "req1", path: "/api/v1/x" });
  });

  it("maps a Prisma pool timeout (P2024) to a retryable 503, not a 500", () => {
    const { res, headers } = run(Object.assign(new Error("Timed out fetching a connection"), { code: "P2024" }));
    expect(res.statusCode).toBe(HttpStatus.SERVICE_UNAVAILABLE);
    expect(res.body.message).toMatch(/pool exhausted/i);
    expect(headers["Retry-After"]).toBe("5");
  });

  it("maps an unreachable database (P1001 / init error) to 503", () => {
    expect(run(Object.assign(new Error("Can't reach database server"), { code: "P1001" })).res.statusCode).toBe(503);
    expect(run(Object.assign(new Error("init"), { name: "PrismaClientInitializationError" })).res.statusCode).toBe(503);
  });

  it("does not leak an internal error message in production", () => {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const { res } = run(new Error("secret internal detail"));
      expect(res.statusCode).toBe(500);
      expect(res.body.message).toBe("Internal server error");
    } finally { process.env.NODE_ENV = previous; }
  });

  it("handles a non-Error throw without crashing", () => {
    const { res } = run("boom");
    expect(res.statusCode).toBe(500);
  });
});
