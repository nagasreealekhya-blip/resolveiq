/**
 * OpenTelemetry tracing (10/10 observability workstream).
 *
 * Opt-in: nothing is registered unless OTEL_ENABLED=1 or an OTLP endpoint is
 * configured, so tests and local runs stay dependency-free in behaviour and
 * fast. When enabled:
 *  - the Node trace provider exports OTLP/HTTP spans (or console spans with
 *    OTEL_CONSOLE=1 for a local demo),
 *  - HTTP/Express instrumentation creates a server span per request and
 *    propagates incoming `traceparent`,
 *  - Prisma queries become child spans (see prisma.service.ts), which is what
 *    correlates an API request to its database work,
 *  - structured logs include the active traceId/spanId (traceIds()).
 *
 * OTEL_TRACES_SAMPLER_ARG (0..1) sets the root sampling ratio (default 1).
 */
import { context, trace } from "@opentelemetry/api";

export function tracingEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.OTEL_ENABLED === "1" || !!env.OTEL_EXPORTER_OTLP_ENDPOINT;
}

/** Active trace/span ids for log correlation; empty when no span is active. */
export function traceIds(): { traceId?: string; spanId?: string } {
  const sc = trace.getSpan(context.active())?.spanContext();
  // All-zero ids mean "no valid span" (the no-op default provider).
  return sc && sc.traceId && !/^0+$/.test(sc.traceId) ? { traceId: sc.traceId, spanId: sc.spanId } : {};
}

let started = false;

export function startTracing(): void {
  if (started || !tracingEnabled()) return;
  started = true;
  // Lazy requires: the SDK is only loaded when tracing is on.
  const { NodeTracerProvider } = require("@opentelemetry/sdk-trace-node");
  const { BatchSpanProcessor, ParentBasedSampler, TraceIdRatioBasedSampler, SimpleSpanProcessor, ConsoleSpanExporter } = require("@opentelemetry/sdk-trace-base");
  const { resourceFromAttributes } = require("@opentelemetry/resources");
  const { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } = require("@opentelemetry/semantic-conventions");
  const { OTLPTraceExporter } = require("@opentelemetry/exporter-trace-otlp-http");
  const { registerInstrumentations } = require("@opentelemetry/instrumentation");
  const { HttpInstrumentation } = require("@opentelemetry/instrumentation-http");
  const { ExpressInstrumentation } = require("@opentelemetry/instrumentation-express");

  const ratio = Math.min(1, Math.max(0, parseFloat(process.env.OTEL_TRACES_SAMPLER_ARG || "1")));
  const spanProcessors: any[] = [];
  // The exporter reads OTEL_EXPORTER_OTLP_ENDPOINT itself (appending /v1/traces).
  if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT) spanProcessors.push(new BatchSpanProcessor(new OTLPTraceExporter()));
  if (process.env.OTEL_CONSOLE === "1") spanProcessors.push(new SimpleSpanProcessor(new ConsoleSpanExporter()));
  const provider = new NodeTracerProvider({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: process.env.OTEL_SERVICE_NAME || "resolveiq-api",
      [ATTR_SERVICE_VERSION]: "1.0.0",
    }),
    sampler: new ParentBasedSampler({ root: new TraceIdRatioBasedSampler(ratio) }),
    spanProcessors,
  });
  provider.register();
  registerInstrumentations({ instrumentations: [new HttpInstrumentation(), new ExpressInstrumentation()] });
}
