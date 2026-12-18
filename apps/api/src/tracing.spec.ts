import { context, trace } from "@opentelemetry/api";
import { InMemorySpanExporter, SimpleSpanProcessor } from "@opentelemetry/sdk-trace-base";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import { traceIds, tracingEnabled } from "./tracing";
import { prismaTracingMiddleware } from "./prisma.service";
import { metrics } from "./common/metrics";

/**
 * Observability contract:
 * - tracing is opt-in (no SDK/export in normal runs),
 * - logs can be correlated with the active span,
 * - every Prisma operation produces a bounded-cardinality DB child span + latency metric,
 * - failed queries are marked as errors and still rethrown.
 * A real in-memory exporter stands in for the OTLP backend.
 */

describe("tracing configuration", () => {
  it("is opt-in via OTEL_ENABLED or an OTLP endpoint", () => {
    expect(tracingEnabled({} as any)).toBe(false);
    expect(tracingEnabled({ OTEL_ENABLED: "1" } as any)).toBe(true);
    expect(tracingEnabled({ OTEL_EXPORTER_OTLP_ENDPOINT: "http://localhost:4318" } as any)).toBe(true);
  });
});

describe("trace correlation and DB spans", () => {
  const exporter = new InMemorySpanExporter();
  const provider = new NodeTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] });
  // register() also installs the async-context manager, which is what makes
  // context.active() see the current span (the point of the correlation test).
  beforeAll(() => { provider.register(); });
  afterAll(async () => { await provider.shutdown(); trace.disable(); context.disable(); });
  beforeEach(() => { exporter.reset(); metrics.reset(); });

  it("exposes the active trace and span ids, and nothing outside a span", async () => {
    expect(traceIds()).toEqual({});
    await trace.getTracer("test").startActiveSpan("request", async span => {
      const ids = traceIds();
      expect(ids.traceId).toBe(span.spanContext().traceId);
      expect(ids.spanId).toBe(span.spanContext().spanId);
      span.end();
    });
  });

  it("Prisma middleware creates a DB child span with bounded attributes and records latency", async () => {
    const rows = await prismaTracingMiddleware({ model: "Incident", action: "findMany" }, async () => [{ id: "1" }]);
    expect(rows).toEqual([{ id: "1" }]);
    const spans = exporter.getFinishedSpans();
    expect(spans).toHaveLength(1);
    expect(spans[0].name).toBe("prisma.Incident.findMany");
    expect(spans[0].attributes).toMatchObject({ "db.system": "postgresql", "db.operation.name": "findMany", "db.collection.name": "Incident" });
    expect(typeof spans[0].attributes["db.duration_ms"]).toBe("number");
    // No query values/params are exported (potential PII).
    expect(Object.keys(spans[0].attributes).sort()).toEqual(["db.collection.name", "db.duration_ms", "db.operation.name", "db.system"]);
    expect(metrics.value("db_query_duration_ms", { model: "Incident", operation: "findMany" })).toBe(1);
  });

  it("marks a failed query as an error span with an exception event, then rethrows", async () => {
    await expect(prismaTracingMiddleware({ model: "User", action: "update" }, async () => { throw new Error("unique constraint"); })).rejects.toThrow("unique constraint");
    const span = exporter.getFinishedSpans()[0];
    expect(span.status.code).toBe(2); // ERROR
    expect(span.events.some(e => e.name === "exception")).toBe(true);
  });
});
