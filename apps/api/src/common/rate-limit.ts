import { getSharedState, SharedState } from "./shared-state";

/**
 * Fixed-window rate limiter backed by SharedState.
 *
 * State is Redis when REDIS_URL is configured (shared across API instances) and
 * in-memory otherwise (single instance). MemoryState bounds its own size by TTL
 * and an entry cap, so the window map cannot grow without limit.
 */
export interface RateLimitOptions {
  /** Window length in milliseconds. */
  windowMs: number;
  /** Maximum allowed requests per key per window. */
  max: number;
  /** Injectable state for tests. */
  state?: SharedState;
}

export class FixedWindowRateLimiter {
  private readonly state: SharedState;
  private readonly windowMs: number;
  private readonly max: number;

  constructor(opts: RateLimitOptions) {
    this.windowMs = opts.windowMs > 0 ? opts.windowMs : 60000;
    this.max = opts.max > 0 ? opts.max : 300;
    this.state = opts.state || getSharedState();
  }

  /** Returns true when the request is allowed, false when it should be rejected (429). */
  async check(key: string): Promise<boolean> {
    const n = await this.state.incr("rl:" + key, this.windowMs);
    return n <= this.max;
  }
}
