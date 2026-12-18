import { CallHandler, ExecutionContext, Injectable, NestInterceptor, SetMetadata } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { Observable, from, of } from "rxjs";
import { catchError, switchMap } from "rxjs/operators";
import * as crypto from "crypto";
import { IdempotencyService, stableStringify } from "./idempotency.service";

/** Mark a handler as idempotency-aware: clients opt in per request with an `Idempotency-Key` header. */
export const Idempotent = () => SetMetadata("idempotent", true);

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(private reflector: Reflector, private idempotency: IdempotencyService) {}

  async intercept(ctx: ExecutionContext, next: CallHandler): Promise<Observable<any>> {
    if (!this.reflector.getAllAndOverride<boolean>("idempotent", [ctx.getHandler(), ctx.getClass()])) return next.handle();
    const req = ctx.switchToHttp().getRequest();
    const key = req.headers?.["idempotency-key"];
    const userId = req.user?.sub;
    if (!key || !userId || typeof key !== "string") return next.handle(); // opt-in: no header -> unchanged behaviour

    const endpoint = `${req.method} ${req.route?.path || req.path}`;
    const hash = crypto.createHash("sha256")
      .update(stableStringify({ params: req.params ?? {}, query: req.query ?? {}, body: req.body ?? {} }))
      .digest("hex");

    const begin = await this.idempotency.begin(userId, endpoint, key, hash);
    if (begin.kind === "replay") return of(begin.response);

    const recordId = begin.recordId;
    return next.handle().pipe(
      switchMap((result) => from(this.idempotency.complete(recordId, result)).pipe(
        catchError(() => of(result)), // storage hiccup must not fail a successful handler
        switchMap(() => of(result)),
      )),
      catchError((err) => {
        // Handler failed: release the key so the client may retry the same operation.
        void this.idempotency.abandon(recordId);
        throw err;
      }),
    );
  }
}
