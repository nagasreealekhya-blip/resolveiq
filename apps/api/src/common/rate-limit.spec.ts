import { FixedWindowRateLimiter } from "./rate-limit";
import { MemoryState, RedisState } from "./shared-state";

describe("FixedWindowRateLimiter", () => {
  it("allows up to max requests then rejects within the window", async () => {
    let now = 1000;
    const state = new MemoryState(() => now);
    const rl = new FixedWindowRateLimiter({ windowMs: 60000, max: 3, state });
    await expect(rl.check("ip")).resolves.toBe(true);
    await expect(rl.check("ip")).resolves.toBe(true);
    await expect(rl.check("ip")).resolves.toBe(true);
    await expect(rl.check("ip")).resolves.toBe(false);
    now += 60001;
    await expect(rl.check("ip")).resolves.toBe(true);
  });

  it("tracks keys independently", async () => {
    const rl = new FixedWindowRateLimiter({ windowMs: 60000, max: 1, state: new MemoryState(() => 0) });
    await expect(rl.check("a")).resolves.toBe(true);
    await expect(rl.check("a")).resolves.toBe(false);
    await expect(rl.check("b")).resolves.toBe(true);
  });
});

describe("MemoryState", () => {
  it("expires entries after their TTL", async () => {
    let now = 0;
    const s = new MemoryState(() => now);
    await s.set("k", "v", 100);
    expect(await s.get("k")).toBe("v");
    now = 100;
    expect(await s.get("k")).toBeNull();
  });
  it("keeps the window TTL across increments", async () => {
    let now = 0;
    const s = new MemoryState(() => now);
    expect(await s.incr("k", 100)).toBe(1);
    now = 90;
    expect(await s.incr("k", 100)).toBe(2); // TTL is not extended by later hits
    now = 110;
    expect(await s.incr("k", 100)).toBe(1); // new window
  });
  it("stays bounded under many distinct keys", async () => {
    const s = new MemoryState(() => 0, 5);
    for (let i = 0; i < 100; i++) await s.set("k-" + i, "v", 1000);
    expect(s.size).toBeLessThanOrEqual(5);
  });
  it("deletes keys", async () => {
    const s = new MemoryState();
    await s.set("k", "v", 1000);
    await s.del("k");
    expect(await s.get("k")).toBeNull();
  });
});

describe("RedisState (fake client)", () => {
  const fake = (over: any = {}) => ({
    get: jest.fn(async () => "v"),
    set: jest.fn(async () => "OK"),
    incr: jest.fn(async () => 1),
    pexpire: jest.fn(async () => 1),
    del: jest.fn(async () => 1),
    ...over,
  });
  it("uses Redis and starts the window TTL on the first hit", async () => {
    let n = 0;
    const client = fake({ incr: jest.fn(async () => ++n) });
    const s = new RedisState(client as any);
    expect(await s.incr("k", 500)).toBe(1);
    expect(client.incr).toHaveBeenCalledWith("k");
    expect(client.pexpire).toHaveBeenCalledWith("k", 500);
    await s.incr("k", 500);
    expect(client.pexpire).toHaveBeenCalledTimes(1); // only on the first hit
  });
  it("falls back to memory when Redis errors instead of failing the request", async () => {
    const client = fake({ get: jest.fn(async () => { throw new Error("down"); }), incr: jest.fn(async () => { throw new Error("down"); }) });
    const s = new RedisState(client as any);
    expect(await s.get("k")).toBeNull();
    expect(await s.incr("k", 1000)).toBe(1); // served by the in-memory fallback
    expect(await s.incr("k", 1000)).toBe(2);
  });
});
