import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { interval, map, merge, Observable, Subject, takeUntil } from "rxjs";

/** One server-sent event. `data` is serialized by Nest's @Sse transport. */
export type StreamEvent = { type: string; data: Record<string, unknown> };

/**
 * In-process fan-out for real-time notifications (SSE).
 *
 * Each connected client is a Subject in a per-user set, so a notification is
 * delivered only to its owner. A 25s keep-alive stops proxies from closing an
 * idle stream. Across multiple API instances this only reaches clients on the
 * same instance - the web client's bounded polling fallback covers the rest
 * (a Redis pub/sub adapter would be the extension point, see DECISIONS).
 *
 * Lives in common/ (not a feature module) because NotificationService publishes
 * from here and the architecture test forbids common/ importing a feature module.
 */
@Injectable()
export class NotificationStream implements OnModuleDestroy {
  private readonly channels = new Map<string, Set<Subject<StreamEvent>>>();
  private readonly shutdown$ = new Subject<void>();

  subscribe(userId: string): Observable<StreamEvent> {
    return new Observable<StreamEvent>(subscriber => {
      const subject = new Subject<StreamEvent>();
      const set = this.channels.get(userId) ?? new Set<Subject<StreamEvent>>();
      set.add(subject);
      this.channels.set(userId, set);
      const heartbeat = interval(25000).pipe(map((): StreamEvent => ({ type: "ping", data: {} })));
      // takeUntil(shutdown) makes shutdown complete the merged stream and release
      // the heartbeat interval; completing `subject` alone would leave both open.
      const subscription = merge(subject, heartbeat).pipe(takeUntil(this.shutdown$)).subscribe(subscriber);
      return () => {
        subscription.unsubscribe();
        set.delete(subject);
        if (!set.size) this.channels.delete(userId);
      };
    });
  }

  publish(userId: string, event: StreamEvent) {
    for (const s of this.channels.get(userId) ?? []) s.next(event);
  }

  connectionCount(userId?: string) {
    if (userId) return this.channels.get(userId)?.size ?? 0;
    let n = 0;
    for (const set of this.channels.values()) n += set.size;
    return n;
  }

  onModuleDestroy() {
    this.shutdown$.next();
    this.shutdown$.complete();
    for (const set of this.channels.values()) for (const s of set) s.complete();
    this.channels.clear();
  }
}
