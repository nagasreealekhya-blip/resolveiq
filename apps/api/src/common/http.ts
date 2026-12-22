import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from "@nestjs/common";
import type { ApiError } from "@resolveiq/shared";
import { traceIds } from "../tracing";

/** Consistent error shape + structured server-side logging for 5xx. Response: {statusCode,message,timestamp,requestId,path}. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger("HTTP");
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse();
    const req = ctx.getRequest();
    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = "Internal server error";
    let retryAfter: string | null = null;
    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const r: any = exception.getResponse();
      message = typeof r === "string" ? r : (r?.message ?? exception.message);
    } else if ((exception as any)?.code === "P2024") {
      // Prisma pool timeout: the DB is saturated, not broken. Retryable, so 503 + Retry-After
      // (a 500 would tell clients and load balancers the request can never succeed).
      status = HttpStatus.SERVICE_UNAVAILABLE;
      message = "Database connection pool exhausted - retry shortly";
      retryAfter = "5";
    } else if ((exception as any)?.code === "P1001" || (exception as any)?.name === "PrismaClientInitializationError") {
      // Database unreachable: same contract as /health/ready (503), so a load balancer drains the instance.
      status = HttpStatus.SERVICE_UNAVAILABLE;
      message = "Database unavailable - retry shortly";
      retryAfter = "5";
    } else if (exception instanceof Error) {
      message = process.env.NODE_ENV === "production" ? "Internal server error" : exception.message;
    }
    const requestId = req?.requestId || req?.headers?.["x-request-id"] || null;
    if (status >= 500) this.logger.error(JSON.stringify({
      level: "error", requestId, ...traceIds(), method: req?.method, path: req?.originalUrl || req?.url, status,
      error: (exception as Error)?.name, message: process.env.NODE_ENV === "production" ? undefined : (exception as Error)?.message,
    }), (exception as Error)?.stack);
    if (retryAfter) res.setHeader?.("Retry-After", retryAfter);
    const body: ApiError = {
      statusCode: status,
      message: Array.isArray(message) ? message.join(", ") : message,
      timestamp: new Date().toISOString(),
      requestId,
      path: req?.originalUrl || req?.url,
    };
    res.status(status).json(body);
  }
}
