import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { SpanKind, SpanStatusCode, trace } from "@opentelemetry/api";
import { metrics } from "./common/metrics";

const tracer = trace.getTracer("resolveiq-api");
/** DB latency buckets (ms): finer at the low end than the HTTP defaults. */
export const DB_DURATION_BUCKETS = [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000];

/**
 * One OTel child span + Prometheus histogram per Prisma operation. This is the
 * API→database correlation: a request's server span has these as children.
 * Only model/action are recorded as attributes — never query values (PII).
 */
export async function prismaTracingMiddleware(params: any, next: (p: any) => Promise<any>): Promise<any> {
  const model = params.model || "raw";
  return tracer.startActiveSpan(
    `prisma.${model}.${params.action}`,
    {
      kind: SpanKind.CLIENT,
      attributes: {
        "db.system": "postgresql",
        "db.operation.name": params.action,
        "db.collection.name": model,
      },
    },
    async span => {
      const start = Date.now();
      try {
        return await next(params);
      } catch (e: any) {
        span.recordException(e);
        span.setStatus({ code: SpanStatusCode.ERROR, message: e?.message });
        throw e;
      } finally {
        const ms = Date.now() - start;
        span.setAttribute("db.duration_ms", ms);
        metrics.observe("db_query_duration_ms", "Prisma query duration in milliseconds", ms, { model, operation: params.action }, DB_DURATION_BUCKETS);
        span.end();
      }
    },
  );
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    super();
    this.$use(prismaTracingMiddleware);
  }
  async onModuleInit() { await this.$connect(); }
  async onModuleDestroy() { await this.$disconnect(); }
}
