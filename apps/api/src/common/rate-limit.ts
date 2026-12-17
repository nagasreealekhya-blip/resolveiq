/**
 * Bounded fixed-window rate limiter (single process).
 *
 * The previous inline limiter in main.ts kept one Map entry per IP forever and
 * ignored RATE_LIMIT_* env vars. This one is configurable and bounded:
 * expired entries are pruned, and if the map still exceeds maxEntries the
 * oldest windows are evicted so memory cannot grow without limit.
 *
 * NOTE: state is per API process. Multi-instance deployments need a shared
 * store (e.g. Redis) or sticky routing; see docs/security.md.
 */
export interface RateLimitOptions {
  /** Window length in milliseconds. */
  windowMs: number;
  /** Maximum allowed requests per key per window. */
  max: number;
  /** Hard cap on tracked keys (default 10000). */
  maxEntries?: number;
  /** Injectable clock for tests. */
  now?: () => number;
}

export class FixedWindowRateLimiter {
  private readonly hits = new Map<string, { n: number; t: number }>();
  private readonly windowMs: number;
  private readonly max: number;
  private readonly maxEntries: number;
  private readonly now: () => number;

  constructor(opts: RateLimitOptions) {
    this.windowMs = opts.windowMs > 0 ? opts.windowMs : 60000;
    this.max = opts.max > 0 ? opts.max : 300;
    this.maxEntries = opts.maxEntries && opts.maxEntries > 0 ? opts.maxEntries : 10000;
    this.now = opts.now || Date.now;
  }

  /** Returns true when the request is allowed, false when it should be rejected (429). */
  check(key: string): boolean {
    const now = this.now();
    const entry = this.hits.get(key);
    if (!entry || now - entry.t >= this.windowMs) {
      this.hits.set(key, { n: 1, t: now });
      this.prune(now);
      return true;
    }
    entry.n += 1;
    return entry.n <= this.max;
  }

  get size() {
    return this.hits.size;
  }

  private prune(now: number) {
    for (const [key, entry] of this.hits) {
      if (now - entry.t >= this.windowMs) this.hits.delete(key);
    }
    if (this.hits.size <= this.maxEntries) return;
    // Still over the cap (many active keys): evict the oldest windows.
    const oldest = [...this.hits.entries()].sort((a, b) => a[1].t - b[1].t);
    for (let i = 0; i < oldest.length - this.maxEntries; i++) this.hits.delete(oldest[i][0]);
  }
}
