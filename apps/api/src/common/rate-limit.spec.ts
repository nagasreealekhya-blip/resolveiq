import { FixedWindowRateLimiter } from "./rate-limit";

describe("FixedWindowRateLimiter", () => {
  it("allows up to max requests then rejects within the window", () => {
    let now = 1000;
    const rl = new FixedWindowRateLimiter({ windowMs: 60000, max: 3, now: () => now });
    expect(rl.check("ip")).toBe(true);
    expect(rl.check("ip")).toBe(true);
    expect(rl.check("ip")).toBe(true);
    expect(rl.check("ip")).toBe(false);
    now += 60001;
    expect(rl.check("ip")).toBe(true);
  });

  it("tracks keys independently", () => {
    const rl = new FixedWindowRateLimiter({ windowMs: 60000, max: 1, now: () => 0 });
    expect(rl.check("a")).toBe(true);
    expect(rl.check("a")).toBe(false);
    expect(rl.check("b")).toBe(true);
  });

  it("stays bounded under many distinct keys", () => {
    let now = 0;
    const rl = new FixedWindowRateLimiter({ windowMs: 1000, max: 2, maxEntries: 5, now: () => now });
    for (let i = 0; i < 100; i++) { now += 10; rl.check("ip-" + i); }
    expect(rl.size).toBeLessThanOrEqual(5);
  });

  it("prunes expired entries when the window rolls", () => {
    let now = 0;
    const rl = new FixedWindowRateLimiter({ windowMs: 100, max: 1, now: () => now });
    for (let i = 0; i < 20; i++) rl.check("ip-" + i);
    expect(rl.size).toBe(20);
    now = 101;
    rl.check("fresh");
    expect(rl.size).toBe(1);
  });
});
