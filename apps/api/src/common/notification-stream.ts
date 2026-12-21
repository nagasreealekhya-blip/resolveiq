import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { randomUUID } from "crypto";
import Redis from "ioredis";
import { interval, map, merge, Observable, Subject, takeUntil } from "rxjs";

/** One server-sent event. `data` is serialized by Nest's @Sse transport. */
export type StreamEvent = { type: string; data: Record<string, unknown> };

/** Minimal Redis client surface used by the pub/sub bridge (fakeable in tests). */
export interface PubSubClient {
  publish(channel: string, message: string): Promise<number>;
  subscribe(channel: string): Promise<unknown>;
  on(event: string, listener: (...args: any[]) => void): unknown;
  quit(): Promise<unknown>;
  disconnect?: () => void;
  status?: string;
}

type Envelope = { origin: string; userId: string; event: StreamEvent };

function isStreamEvent(value: any): value is StreamEvent {
  return !!value
    && typeof value.type === "string"
    && !!value.data
    && typeof value.data === "object"
    && !Array.isArray(value.data);
}

/**
 * Cross-instance fan-out for Server-Sent Events over Redis pub/sub.
 *
 * `origin` is the publishing API instance: local delivery already happened in
 * NotificationStream.publish(), so a message echoed back to its own instance is
 * ignored while every other instance delivers it to its local subscribers.
 * Redis being down degrades to local delivery; the web client keeps its polling
 * fallback, so no notification is lost (rows are the source of truth).
 */
export class RedisNotificationPubSub {
  static readonly CHANNEL = "resolveiq:notifications";
  private started = false;
  private onRemote: ((userId: string, event: StreamEvent) => void) | null = null;

  constructor(
    private readonly publisher: PubSubClient,
    private readonly subscriber: PubSubClient,
    private readonly origin: string = randomUUID(),
    private readonly channel: string = RedisNotificationPubSub.CHANNEL,
    private readonly logger: Logger = new Logger("NotificationStream"),
  ) {}

  async start(onRemote: (userId: string, event: StreamEvent) => void): Promise<void> {
    this.onRemote = onRemote;
    if (this.started) return;
    this.started = true;
    this.subscriber.on("message", (channel: string, raw: string) => this.receive(channel, raw));
    await this.subscriber.subscribe(this.channel);
  }

  private receive(channel: string, raw: string): void {
    if (channel !== this.channel) return;
    let message: any;
    try {
      message = JSON.parse(raw);
    } catch {
      this.logger.warn("Ignoring malformed notification pub/sub message");
      return;
    }
    if (
      !message
      || typeof message.origin !== "string"
      || typeof message.userId !== "string"
      || !message.userId
      || !isStreamEvent(message.event)
    ) {
      this.logger.warn("Ignoring invalid notification pub/sub message");
      return;
    }
    if (message.origin === this.origin) return;
    this.onRemote?.(message.userId, message.event);
  }

  async publish(userId: string, event: StreamEvent): Promise<void> {
    const envelope: Envelope = { origin: this.origin, userId, event };
    await this.publisher.publish(this.channel, JSON.stringify(envelope));
  }

  async close(): Promise<void> {
    await Promise.all([this.closeOne(this.publisher), this.closeOne(this.subscriber)]);
  }

  private async closeOne(client: PubSubClient): Promise<void> {
    if (client.status && client.status !== "ready") {
      client.disconnect?.();
      return;
    }
    try {
      await client.quit();
    } catch {
      client.disconnect?.();
    }
  }
}

/**
 * Per-user Server-Sent Events fan-out.
 *
 * Every connected client is a Subject in a per-user set, so an event reaches
 * only its owner. Local delivery is immediate; when REDIS_URL is configured a
 * Redis pub/sub bridge also forwards events to subscribers on other API
 * instances. A 25s keep-alive stops proxies from closing an idle stream. If
 * Redis is unavailable this falls back to process-local delivery and the web
 * client's bounded polling covers the rest.
 *
 * Lives in common/ (not a feature module) because NotificationService publishes
 * from here and the architecture test forbids common/ importing a feature module.
 */
@Injectable()
export class NotificationStream implements OnModuleDestroy {
  private readonly channels = new Map<string, Set<Subject<StreamEvent>>>();
  private readonly shutdown$ = new Subject<void>();
  private readonly logger = new Logger("NotificationStream");
  private bridge: RedisNotificationPubSub | null = null;
  private lastPublishWarning = 0;

  constructor() {
    this.connectRedisFromEnv();
  }

  private connectRedisFromEnv(): void {
    const url = process.env.REDIS_URL;
    if (!url) return;
    try {
      const publisher = new Redis(url, { maxRetriesPerRequest: 1, enableOfflineQueue: false });
      const subscriber = new Redis(url, { maxRetriesPerRequest: null });
      publisher.on("error", (e: Error) =>
        this.logger.warn(`Redis publisher unavailable (${e.message}); local SSE only`));
      subscriber.on("error", (e: Error) =>
        this.logger.warn(`Redis subscriber unavailable (${e.message}); local SSE only`));
      this.bridge = new RedisNotificationPubSub(publisher, subscriber);
      // Do not block module bootstrap while Redis is down: ioredis reconnects in the background.
      void this.bridge.start((userId, event) => this.deliver(userId, event)).catch((e: any) =>
        this.logger.warn(`Redis notification subscription failed (${e?.message || e}); local SSE only`));
      this.logger.log("Using Redis pub/sub for cross-instance notification fan-out");
    } catch (e: any) {
      this.logger.warn(`Redis notification bridge init failed (${e?.message || e}); local SSE only`);
    }
  }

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
    this.deliver(userId, event);
    if (!this.bridge) return;
    void this.bridge.publish(userId, event).catch((e: any) => {
      const now = Date.now();
      if (now - this.lastPublishWarning > 30000) {
        this.lastPublishWarning = now;
        this.logger.warn(`Redis notification publish failed (${e?.message || e}); local SSE only`);
      }
    });
  }

  private deliver(userId: string, event: StreamEvent) {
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
    const bridge = this.bridge;
    this.bridge = null;
    if (bridge) void bridge.close().catch(() => undefined);
  }
}
