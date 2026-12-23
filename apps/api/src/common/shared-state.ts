import { Logger } from "@nestjs/common";
import Redis from "ioredis";
import { metrics } from "./metrics";

/**
 * Small key/value abstraction for state that must be shared between API instances
 * (rate-limit windows, permission-claims cache).
 *
 * - When REDIS_URL is set, Redis is used (docker-compose provides a redis service).
 * - Otherwise (or if Redis errors) an in-memory implementation is used, which keeps
 *   single-instance deployments working exactly as before.
 */
export interface SharedState {
  readonly kind: "memory" | "redis";
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlMs: number): Promise<void>;
  /** Atomic increment starting a fresh TTL window on the first hit. */
  incr(key: string, ttlMs: number): Promise<number>;
  del(key: string): Promise<void>;
}

export class MemoryState implements SharedState {
  readonly kind = "memory" as const;
  private readonly map = new Map<string, { v: string; e: number }>();
  constructor(private readonly now: () => number = Date.now, private readonly maxEntries = 10000) {}
  private live(key: string) {
    const e = this.map.get(key);
    if (!e) return null;
    if (e.e <= this.now()) { this.map.delete(key); return null; }
    return e;
  }
  private prune() {
    if (this.map.size <= this.maxEntries) return;
    const now = this.now();
    for (const [k, e] of this.map) if (e.e <= now) this.map.delete(k);
    // Still over the cap (many active keys): Map order is insertion order, so drop the oldest.
    for (const k of [...this.map.keys()].slice(0, this.map.size - this.maxEntries)) this.map.delete(k);
  }
  async get(key: string) { return this.live(key)?.v ?? null; }
  async set(key: string, value: string, ttlMs: number) { this.map.set(key, { v: value, e: this.now() + ttlMs }); this.prune(); }
  async incr(key: string, ttlMs: number) {
    const e = this.live(key);
    if (!e) { this.map.set(key, { v: "1", e: this.now() + ttlMs }); this.prune(); return 1; }
    const n = parseInt(e.v, 10) + 1; e.v = String(n); return n;
  }
  async del(key: string) { this.map.delete(key); }
  get size() { return this.map.size; }
  clear() { this.map.clear(); }
}

/** Redis-backed state that degrades to memory on connection errors instead of failing requests. */
export class RedisState implements SharedState {
  readonly kind = "redis" as const;
  private readonly fallback = new MemoryState();
  constructor(private readonly client: Redis) {
    const c: any = client;
    if (typeof c?.on === "function") {
      c.on("ready", () => this.mark(true));
      c.on("error", () => this.mark(false));
      c.on("end", () => this.mark(false));
    }
  }
  /** 1 = last Redis operation succeeded, 0 = degraded to in-memory fallback. */
  private mark(up: boolean) {
    metrics.gauge("resolveiq_redis_up", "1 when Redis shared-state is reachable, 0 when requests fell back to in-memory state", up ? 1 : 0);
  }
  private async run<T>(op: () => Promise<T>, fb: () => Promise<T>): Promise<T> {
    try { const result = await op(); this.mark(true); return result; }
    catch { this.mark(false); return fb(); }
  }
  get(key: string) { return this.run(() => this.client.get(key).then(v => v), () => this.fallback.get(key)); }
  set(key: string, value: string, ttlMs: number) { return this.run(async () => { await this.client.set(key, value, "PX", ttlMs); }, () => this.fallback.set(key, value, ttlMs)); }
  incr(key: string, ttlMs: number) {
    return this.run(async () => {
      const n = await this.client.incr(key);
      if (n === 1) await this.client.pexpire(key, ttlMs); // window starts on first hit
      return n;
    }, () => this.fallback.incr(key, ttlMs));
  }
  del(key: string) { return this.run(async () => { await this.client.del(key); }, () => this.fallback.del(key)); }
}

let singleton: SharedState | null = null;

/** Process-wide shared state, initialised once from REDIS_URL. */
export function getSharedState(): SharedState {
  if (singleton) return singleton;
  const url = process.env.REDIS_URL;
  if (url) {
    try {
      const client = new Redis(url, { maxRetriesPerRequest: 1, enableOfflineQueue: false, lazyConnect: false });
      client.on("error", (e: Error) => new Logger("SharedState").warn(`Redis unavailable (${e.message}); using in-memory fallback`));
      singleton = new RedisState(client);
      new Logger("SharedState").log("Using Redis for shared rate-limit and claims state");
      return singleton;
    } catch (e: any) {
      new Logger("SharedState").warn(`Redis init failed (${e?.message}); using in-memory state`);
    }
  }
  singleton = new MemoryState();
  return singleton;
}

/** Test hook: replace the singleton (e.g. with a fresh MemoryState). */
export function setSharedState(s: SharedState | null) { singleton = s; }
