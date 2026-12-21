import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from "@nestjs/common";
import { map, Observable } from "rxjs";

/**
 * Safe Prisma `User` projection for relations embedded in API responses.
 * Never expose auth internals (passwordHash, MFA secret columns, token hashes).
 */
export const publicUserSelect = { id: true, firstName: true, lastName: true, email: true } as const;

/** Keys that must never leave the API in a JSON response. */
export const SENSITIVE_RESPONSE_KEYS: ReadonlySet<string> = new Set([
  "passwordHash",
  "secretCipher",
  "secretIv",
  "secretTag",
  "tokenHash",
]);

/**
 * Defense in depth for response serialization: recursively removes sensitive keys from
 * returned objects/arrays without mutating the source. Clean values are returned as-is
 * (same reference) so the common path allocates nothing. Date, Buffer, streams and
 * Observables (SSE) are passed through untouched.
 */
export function stripSensitiveFields<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  if (value instanceof Date || Buffer.isBuffer(value)) return value;
  if (typeof (value as any).pipe === "function") return value;
  if (Array.isArray(value)) {
    let changed = false;
    const out = value.map(item => {
      const clean = stripSensitiveFields(item);
      if (clean !== item) changed = true;
      return clean;
    });
    return (changed ? out : value) as unknown as T;
  }
  if (Object.getPrototypeOf(value) !== Object.prototype) return value;
  let changed = false;
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_RESPONSE_KEYS.has(key)) { changed = true; continue; }
    const clean = stripSensitiveFields(val);
    if (clean !== val) changed = true;
    out[key] = clean;
  }
  return (changed ? out : value) as T;
}

/** Last-line guard so an accidental Prisma include of a sensitive column never reaches a client. */
@Injectable()
export class SanitizeResponseInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(map(data => stripSensitiveFields(data)));
  }
}
